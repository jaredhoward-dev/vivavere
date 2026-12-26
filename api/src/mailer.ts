// What the handler needs from something that sends email, and the two things
// every mailer shares: the header-safety check and the From line. The SES
// mailer is in mailer.ses.ts so that local dev, which uses consoleMailer,
// never loads the AWS SDK.

import { maskAddress } from './log.ts';
import { cleanLine } from './request.ts';

export interface OutgoingMail {
	/** Which of the two emails this is (the dev switches and the console mailer read it). */
	kind: 'owner' | 'confirmation';
	to: string;
	replyTo?: string;
	subject: string;
	text: string;
	html: string;
}

/** Sends one email. Throws when it could not be handed over. */
export type Mailer = (mail: OutgoingMail) => Promise<void>;

/** The error's name when a mail is refused before any send is tried. */
export const UNSAFE_HEADER_ERROR = 'UnsafeHeaderValue';

/**
 * Throws unless every value bound for a header is one line with no control
 * characters, and every address has no whitespace, comma, semicolon or angle
 * bracket (so it is one address and nothing else). The handler only builds
 * mail from cleaned, validated values; this is the last gate, and it holds
 * whatever a caller passes.
 */
export function assertHeaderSafe(mail: OutgoingMail): void {
	const unsafe = (field: string): never => {
		// The field's name only: the value is the visitor's.
		throw Object.assign(new Error(`unsafe ${field} header value`), { name: UNSAFE_HEADER_ERROR });
	};
	for (const [field, address] of [
		['to', mail.to],
		['reply-to', mail.replyTo]
	] as const) {
		if (address === undefined) continue;
		if (!/^[^\s<>,;"\u0000-\u001f\u007f-\u009f]+@[^\s<>,;"\u0000-\u001f\u007f-\u009f]+$/.test(address)) {
			unsafe(field);
		}
	}
	if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(mail.subject)) unsafe('subject');
}

/**
 * The From header: `"Name" <address>`. The name is one line; quotes and
 * backslashes in it are escaped, and a name that is not ASCII is written as
 * RFC 2047 encoded words, which is the only form SES takes there.
 */
export function formatFrom(name: string, address: string): string {
	const display = cleanLine(name);
	if (!display) return address;
	if (/^[\x20-\x7e]*$/.test(display)) {
		return `"${display.replace(/[\\"]/g, '\\$&')}" <${address}>`;
	}
	// An encoded word may be 75 characters: 42 bytes of UTF-8 become 56 of base64, plus 12 of wrapping.
	const words: string[] = [];
	let chunk = '';
	for (const character of display) {
		if (Buffer.byteLength(chunk + character, 'utf8') > 42) {
			words.push(chunk);
			chunk = '';
		}
		chunk += character;
	}
	words.push(chunk);
	const encoded = words.map((word) => `=?UTF-8?B?${Buffer.from(word, 'utf8').toString('base64')}?=`);
	return `${encoded.join(' ')} <${address}>`;
}

/**
 * Local dev and tests: prints where a mail would go (address masked) and
 * sends nothing. The owner notification's subject carries the visitor's name,
 * so only the confirmation's subject, which is fixed text, is printed.
 */
export function consoleMailer(print: (line: string) => void = console.log): Mailer {
	return async (mail) => {
		assertHeaderSafe(mail);
		const replyTo = mail.replyTo ? maskAddress(mail.replyTo) : 'none';
		const subject = mail.kind === 'confirmation' ? ` subject "${mail.subject}"` : '';
		print(
			`inquiry console mailer: ${mail.kind} to ${maskAddress(mail.to)}, reply-to ${replyTo},${subject} ${mail.text.length} characters (not sent)`
		);
	};
}
