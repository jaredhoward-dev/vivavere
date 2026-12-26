// The booking form's wire contract: what the browser posts to the inquiry API
// and what comes back. Shared by the form (src/lib) and the function (api/),
// so both sides validate against the same names and limits. Pure TypeScript:
// no imports from Svelte, the DOM or Node, so either side can load it.

import type { ProgramId } from './site.ts';

/** Same-origin path the form posts to. CloudFront routes `/api/*` to the function. */
export const INQUIRY_PATH = '/api/inquiry';

/** Longest value accepted for each text field, in UTF-16 code units (`string.length`). */
export const INQUIRY_LIMITS = {
	name: 120,
	/** RFC 5321's limit for an address. */
	email: 254,
	preferred: 200,
	goals: 2000
} as const;

/**
 * The largest request body the function reads, in bytes. Every field at its
 * limit is under 8 KiB of ordinary text but can reach about 15 KiB when the
 * text is characters JSON writes as six-byte escapes, so the cap sits above
 * that: no request within the field limits is refused for its size.
 */
export const INQUIRY_MAX_BODY_BYTES = 16 * 1024;

/**
 * A submission arriving sooner than this after the form opened was not typed
 * by a person. The function treats it like a filled honeypot.
 */
export const INQUIRY_MIN_ELAPSED_MS = 2000;

/** The JSON body of `POST /api/inquiry`. */
export interface InquiryRequest {
	programId: ProgramId;
	name: string;
	email: string;
	/** Optional: preferred start date or session window. One line. */
	preferred?: string;
	/** Optional: free text, may span several lines. */
	goals?: string;
	/**
	 * Honeypot. A field people never see or fill; a bot that fills every input
	 * gives itself away. Must be empty or absent.
	 */
	website?: string;
	/** Milliseconds between the form opening and the submit. */
	elapsedMs: number;
}

/** The text fields a person fills in, and so the ones validation can name. */
export type InquiryField = 'programId' | 'name' | 'email' | 'preferred' | 'goals';

/** Why a field was refused. The form maps each to its own sentence. */
export type InquiryFieldError = 'required' | 'invalid' | 'too_long';

/**
 * 200. The request reached the owner. `confirmation` says whether the copy to
 * the visitor's own address was accepted for sending, so the form only
 * promises an email that is on its way.
 *
 * A request that looks automated (honeypot, too fast) also gets this answer,
 * with `confirmation: 'sent'`, and nothing is sent: a bot learns nothing.
 */
export interface InquiryAccepted {
	ok: true;
	confirmation: 'sent' | 'failed';
}

/**
 * Any other status. The function never answers 403 or 404: CloudFront swaps
 * those for the site's 404 page on every route.
 *
 *   400 `invalid`       a field failed validation; `fields` names each one
 *   400 `bad_request`   not JSON, too large, wrong content type
 *   405 `bad_request`   not a POST
 *   429 `rate_limited`  too many requests from this visitor; try later
 *   502 `unavailable`   the email could not be sent
 *   503 `unavailable`   the form is paused (daily cap) or not configured
 */
export interface InquiryRejected {
	ok: false;
	error: 'invalid' | 'bad_request' | 'rate_limited' | 'unavailable';
	fields?: Partial<Record<InquiryField, InquiryFieldError>>;
}

export type InquiryResponse = InquiryAccepted | InquiryRejected;

/** Collapses a value to one trimmed line. */
export function oneLine(value: string): string {
	return value
		.replace(/[\r\n\u0085\u2028\u2029]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * A deliberately plain address check: one `@`, something either side, a dot
 * in the domain, no spaces or control characters, no angle brackets, commas
 * or semicolons (which could smuggle a second recipient into a header). Real
 * validation is the confirmation email arriving.
 *
 * Two more rules keep the address that is written to the one that was typed:
 *
 *   - no `/`, `?`, `#` or `%` after the `@`. The function turns the domain
 *     into its ASCII form the way a URL's host is read, which stops at the
 *     first three and decodes the fourth, so `jane@one.example#.two.example`
 *     would be written to as `jane@one.example`. No domain contains them.
 *   - no dot first, last or twice together, on either side of the `@`. No
 *     mailbox is named that way, and the mail service refuses such an address.
 */
export function isPlausibleEmail(value: string): boolean {
	if (value.length > INQUIRY_LIMITS.email) return false;
	if (
		!/^[^\s@<>,;:"()[\]\\\u0000-\u001f\u007f]+@[^\s@<>,;:"()[\]\\\u0000-\u001f\u007f]+\.[^\s@<>,;:"()[\]\\\u0000-\u001f\u007f.]{2,}$/.test(
			value
		)
	) {
		return false;
	}
	// Exactly one `@` from here on.
	const [local, domain] = value.split('@');
	if (/[/?#%]/.test(domain)) return false;
	return [local, domain].every((part) => !part.startsWith('.') && !part.endsWith('.') && !part.includes('..'));
}

/**
 * Validates the fields a person fills in. Used by the form before it posts
 * and by the function on what arrives, so both agree. Values are expected
 * trimmed. `programIds` is the list of ids the site offers.
 */
export function validateInquiryFields(
	input: { programId: unknown; name: unknown; email: unknown; preferred?: unknown; goals?: unknown },
	programIds: readonly string[]
): Partial<Record<InquiryField, InquiryFieldError>> {
	const errors: Partial<Record<InquiryField, InquiryFieldError>> = {};

	if (typeof input.programId !== 'string' || input.programId === '') errors.programId = 'required';
	else if (!programIds.includes(input.programId)) errors.programId = 'invalid';

	if (typeof input.name !== 'string' || input.name.trim() === '') errors.name = 'required';
	else if (input.name.length > INQUIRY_LIMITS.name) errors.name = 'too_long';

	if (typeof input.email !== 'string' || input.email.trim() === '') errors.email = 'required';
	else if (input.email.length > INQUIRY_LIMITS.email) errors.email = 'too_long';
	else if (!isPlausibleEmail(input.email)) errors.email = 'invalid';

	for (const key of ['preferred', 'goals'] as const) {
		const value = input[key];
		if (value === undefined || value === null || value === '') continue;
		if (typeof value !== 'string') errors[key] = 'invalid';
		else if (value.length > INQUIRY_LIMITS[key]) errors[key] = 'too_long';
	}

	return errors;
}
