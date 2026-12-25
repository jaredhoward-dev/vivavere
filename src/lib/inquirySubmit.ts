// Sends the booking form to the site's own inquiry API and reduces whatever
// comes back (an answer, an error page, silence) to one small outcome the form
// can show. No Svelte and no DOM beyond `fetch` and Web Crypto, both of which
// can be passed in, so every outcome is unit-tested (inquirySubmit.test.ts).

import {
	INQUIRY_PATH,
	oneLine,
	type InquiryField,
	type InquiryFieldError,
	type InquiryRequest
} from '#lib/inquiryContract.ts';
import type { ProgramId } from '#lib/site.ts';

/** What the visitor typed, as the form holds it (untrimmed). */
export interface InquiryValues {
	name: string;
	email: string;
	preferred: string;
	goals: string;
	/** The honeypot's value: empty unless something automated filled it. */
	website: string;
}

/** Field errors by field, as the contract's validator and the API report them. */
export type InquiryFieldErrors = Partial<Record<InquiryField, InquiryFieldError>>;

/**
 * How a submit ended.
 *
 *   sent          the API accepted it; `confirmation` says whether the copy to
 *                 the visitor was accepted for sending too
 *   invalid       the API refused one or more fields
 *   rate_limited  too many requests; trying again later may work
 *   offline       the browser reports no connection; nothing was sent
 *   failed        anything else: the request did not get through, or the
 *                 answer was not one the contract describes
 */
export type SubmitOutcome =
	| { kind: 'sent'; confirmation: 'sent' | 'failed' }
	| { kind: 'invalid'; fields: InquiryFieldErrors }
	| { kind: 'rate_limited' }
	| { kind: 'offline' }
	| { kind: 'failed' };

/** How long a submit may take before it is given up on. */
export const SUBMIT_TIMEOUT_MS = 15_000;

/** Everything `submitInquiry` takes from its surroundings; tests replace them. */
export interface SubmitDeps {
	fetch?: typeof fetch;
	/**
	 * Web Crypto. `null` stands for a page where it is missing (plain http off
	 * localhost): the hash header is then left off.
	 */
	subtle?: Pick<SubtleCrypto, 'digest'> | null;
	/** False only when the browser is sure there is no connection. */
	isOnline?: () => boolean;
	timeoutMs?: number;
}

/**
 * The request body for what the visitor typed. Single-line fields are
 * collapsed to one trimmed line and the goals trimmed, the form the contract's
 * validator expects; optional fields left empty are left out.
 */
export function buildInquiryRequest(
	programId: ProgramId,
	values: InquiryValues,
	elapsedMs: number
): InquiryRequest {
	const preferred = oneLine(values.preferred);
	const goals = values.goals.trim();
	return {
		programId,
		name: oneLine(values.name),
		email: oneLine(values.email),
		...(preferred ? { preferred } : {}),
		...(goals ? { goals } : {}),
		// Sent as typed, never cleaned up: the API decides what a filled one means.
		website: values.website,
		elapsedMs: Math.max(0, Math.round(elapsedMs))
	};
}

/**
 * The size, in bytes, of the body `submitInquiry` would post for `request`:
 * its JSON as UTF-8. The elapsed time is counted at its longest, so the
 * answer does not depend on when the request is sent.
 */
export function inquiryBodyBytes(request: InquiryRequest): number {
	const body = JSON.stringify({ ...request, elapsedMs: Number.MAX_SAFE_INTEGER });
	return new TextEncoder().encode(body).length;
}

/** Lower-case hex SHA-256 of `text` as UTF-8, the bytes `fetch` sends for a string body. */
export async function sha256Hex(text: string, subtle: Pick<SubtleCrypto, 'digest'>): Promise<string> {
	const digest = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(text)));
	return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const FIELDS: readonly InquiryField[] = ['programId', 'name', 'email', 'preferred', 'goals'];
const FIELD_ERRORS: readonly InquiryFieldError[] = ['required', 'invalid', 'too_long'];

/** The field errors in an API answer that the form knows how to show. */
function knownFieldErrors(value: unknown): InquiryFieldErrors {
	const errors: InquiryFieldErrors = {};
	if (value === null || typeof value !== 'object') return errors;
	for (const field of FIELDS) {
		const reason: unknown = (value as Record<string, unknown>)[field];
		if (FIELD_ERRORS.includes(reason as InquiryFieldError)) {
			errors[field] = reason as InquiryFieldError;
		}
	}
	return errors;
}

/** The parsed JSON object of a response body, or null when it is anything else. */
function parseObject(text: string): Record<string, unknown> | null {
	try {
		const parsed: unknown = JSON.parse(text);
		return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: null;
	} catch {
		// The CDN answers some failures with the site's HTML 404 page.
		return null;
	}
}

/** Maps a status and body to an outcome. The body is never assumed to be JSON. */
export function outcomeOf(status: number, bodyText: string): SubmitOutcome {
	// A 429 may come from the CDN with a page of its own, so the status is enough.
	if (status === 429) return { kind: 'rate_limited' };
	const body = parseObject(bodyText);
	if (body === null) return { kind: 'failed' };
	if (status === 200 && body.ok === true) {
		// Only a stated 'sent' lets the form promise the visitor an email.
		return { kind: 'sent', confirmation: body.confirmation === 'sent' ? 'sent' : 'failed' };
	}
	if (status === 400 && body.ok === false && body.error === 'invalid') {
		const fields = knownFieldErrors(body.fields);
		// "Invalid" with no field the form can point at is no help to the visitor.
		if (Object.keys(fields).length > 0) return { kind: 'invalid', fields };
	}
	return { kind: 'failed' };
}

/**
 * Posts the request and reports how it ended. Never throws: a network error,
 * a timeout and an unreadable answer are all outcomes.
 *
 * The request is same-origin, carries no cookies, is never cached and refuses
 * redirects. `x-amz-content-sha256` states the SHA-256 of the exact body: the
 * CDN signs each API request on the way to the function and cannot hash a
 * body itself, so the function refuses a POST that does not state it.
 */
export async function submitInquiry(
	request: InquiryRequest,
	deps: SubmitDeps = {}
): Promise<SubmitOutcome> {
	const doFetch = deps.fetch ?? globalThis.fetch;
	const subtle = deps.subtle === undefined ? globalThis.crypto?.subtle : deps.subtle;
	const isOnline =
		deps.isOnline ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);
	const timeoutMs = deps.timeoutMs ?? SUBMIT_TIMEOUT_MS;

	// `onLine === false` is reliable (true is not): say so without trying.
	if (!isOnline()) return { kind: 'offline' };

	const body = JSON.stringify(request);
	const headers: Record<string, string> = {
		'content-type': 'application/json',
		accept: 'application/json'
	};
	const controller = new AbortController();
	// One timer for the whole exchange, the body included: a response whose
	// headers arrive and whose body never does is still a timeout.
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		// Web Crypto exists only in a secure context. Where it is missing the
		// header is left off: production, the one place that checks it, is https.
		if (subtle) headers['x-amz-content-sha256'] = await sha256Hex(body, subtle);
		const response = await doFetch(INQUIRY_PATH, {
			method: 'POST',
			headers,
			body,
			credentials: 'omit',
			cache: 'no-store',
			redirect: 'error',
			signal: controller.signal
		});
		return outcomeOf(response.status, await response.text());
	} catch {
		// The connection may have dropped mid-request; the browser knows by now.
		return isOnline() ? { kind: 'failed' } : { kind: 'offline' };
	} finally {
		clearTimeout(timer);
	}
}
