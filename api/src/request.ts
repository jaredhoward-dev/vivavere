// Reading a request: the raw body into a plain object, and the object into
// clean field values. Pure, so every refusal is unit-tested (request.test.ts).

import {
	INQUIRY_MAX_BODY_BYTES,
	INQUIRY_MIN_ELAPSED_MS,
	oneLine
} from '../../src/lib/inquiryContract.ts';

/** Why a body was refused before any field was looked at. */
export type BodyProblem = 'content_type' | 'too_large' | 'encoding' | 'json' | 'not_object';

export type BodyResult =
	| { ok: true; data: Record<string, unknown> }
	| { ok: false; problem: BodyProblem };

/** True for `application/json`, with or without parameters (`; charset=utf-8`). */
export function isJsonContentType(header: string | undefined): boolean {
	return (header ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
}

/**
 * The body as a plain JSON object. A function URL hands over a body either as
 * text or, when it took it for binary, as base64; both are measured in bytes
 * after decoding, and the bytes must be UTF-8.
 */
export function parseBody(body: string | undefined, isBase64Encoded: boolean): BodyResult {
	const raw = body ?? '';
	let bytes: Buffer;
	if (isBase64Encoded) {
		// Four characters carry three bytes: refuse an oversized body before decoding it.
		if (raw.length > Math.ceil(INQUIRY_MAX_BODY_BYTES / 3) * 4 + 4) {
			return { ok: false, problem: 'too_large' };
		}
		bytes = Buffer.from(raw, 'base64');
	} else {
		// A string is at most three UTF-8 bytes per UTF-16 unit, so a long one is over without encoding it.
		if (raw.length > INQUIRY_MAX_BODY_BYTES) return { ok: false, problem: 'too_large' };
		bytes = Buffer.from(raw, 'utf8');
	}
	if (bytes.byteLength > INQUIRY_MAX_BODY_BYTES) return { ok: false, problem: 'too_large' };

	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		return { ok: false, problem: 'encoding' };
	}
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return { ok: false, problem: 'json' };
	}
	if (typeof data !== 'object' || data === null || Array.isArray(data)) {
		return { ok: false, problem: 'not_object' };
	}
	return { ok: true, data: data as Record<string, unknown> };
}

/** Why a request is taken for a bot's, or null when it looks like a person's. */
export function botSignal(data: Record<string, unknown>): 'honeypot' | 'too_fast' | null {
	// Own properties only: `constructor` or `__proto__` in the JSON must not find Object's.
	const own = (key: string): unknown => (Object.hasOwn(data, key) ? data[key] : undefined);
	const website = own('website');
	// Anything at all in the field counts, whatever its type: people never see it.
	if (website !== undefined && website !== null && website !== '') return 'honeypot';
	const elapsed = own('elapsedMs');
	if (typeof elapsed !== 'number' || !Number.isFinite(elapsed) || elapsed < INQUIRY_MIN_ELAPSED_MS) {
		return 'too_fast';
	}
	return null;
}

/** A lone surrogate is not text: SES and JSON.stringify both choke or mangle it. */
function wellFormed(value: string): string {
	return value.replace(/\p{Surrogate}/gu, '\uFFFD');
}

/**
 * What is taken out of every value: C0 and C1 control characters (DEL
 * included, tab and line feed kept), and Unicode format characters (`Cf`):
 * the right-to-left overrides and isolates, zero-width spaces and joiners,
 * the byte order mark, the soft hyphen. Those are invisible and can make text
 * read as something other than what was typed (a reversed file name, a link
 * that looks like another), and the owner reads these values in an email.
 *
 * The trade-off: a zero-width joiner also holds some emoji sequences together
 * (a family, a profession) and shapes letters in a few scripts, so those fall
 * apart into their parts or lose a ligature. For a booking note that is an
 * acceptable price; the letters themselves are all kept.
 */
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]|\p{Cf}/gu;

/** One trimmed line with no control or format characters: nothing here can break a mail header. */
export function cleanLine(value: string): string {
	// oneLine first: it turns every kind of line break (and tab) into a space,
	// so what the strip removes afterwards never glues two words together.
	return oneLine(oneLine(wellFormed(value)).replace(CONTROL_CHARACTERS, ''));
}

/** Trimmed free text: line breaks become `\n`, other control characters and format characters go. */
export function cleanText(value: string): string {
	return wellFormed(value)
		.replace(/\r\n?|[\u0085\u2028\u2029]/g, '\n')
		.replace(CONTROL_CHARACTERS, '')
		.trim();
}

/** The fields validation looks at, cleaned where they are strings and untouched where they are not. */
export interface NormalisedFields {
	programId: unknown;
	name: unknown;
	email: unknown;
	preferred: unknown;
	goals: unknown;
}

/**
 * Cleans what arrived. Only the contract's own keys are read; anything else in
 * the object is ignored. A value of the wrong type is passed through as it is,
 * for validation to refuse by name.
 */
export function normaliseFields(data: Record<string, unknown>): NormalisedFields {
	const own = (key: string): unknown => (Object.hasOwn(data, key) ? data[key] : undefined);
	const line = (key: string): unknown => {
		const value = own(key);
		return typeof value === 'string' ? cleanLine(value) : value;
	};
	const goals = own('goals');
	return {
		programId: line('programId'),
		name: line('name'),
		email: line('email'),
		preferred: line('preferred'),
		goals: typeof goals === 'string' ? cleanText(goals) : goals
	};
}
