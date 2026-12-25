// The two emails a booking request produces, as pure functions of the request.
//
//   owner notification   to the owner, carrying everything the visitor typed
//   client confirmation  to the address the visitor typed, carrying NOTHING
//                        the visitor typed
//
// The second rule is what keeps the form from being a way to send chosen text
// to a stranger: anyone can type someone else's address, so that address only
// ever receives words written here, the program's label from site.ts, and (in
// the greeting) a name that passes greetingName below.

import { domainToASCII } from 'node:url';
import { INQUIRY_LIMITS } from '../../src/lib/inquiryContract.ts';
import { getProgram, site, type ProgramId } from '../../src/lib/site.ts';
import { cleanLine } from './request.ts';

/** A validated, cleaned request. */
export interface Inquiry {
	programId: ProgramId;
	name: string;
	email: string;
	/** '' when the visitor left it empty. */
	preferred: string;
	/** '' when the visitor left it empty. Line breaks are `\n`. */
	goals: string;
}

/** A subject and both bodies, ready for a mailer. */
export interface MessageContent {
	subject: string;
	text: string;
	html: string;
}

/** Longest subject either email carries, in UTF-16 code units. */
export const MAX_SUBJECT_LENGTH = 150;

const HTML_ESCAPES: Readonly<Record<string, string>> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};

/** Escapes text for an HTML element or a quoted attribute. */
export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

/** Cuts to `max` code units on a code point boundary, marking the cut with an ellipsis. */
function truncate(value: string, max: number): string {
	if (value.length <= max) return value;
	let kept = '';
	for (const character of value) {
		if (kept.length + character.length > max - 1) break;
		kept += character;
	}
	return `${kept.trimEnd()}…`;
}

/**
 * The address in the form SES accepts in a header, or null when there is none.
 * SES does not speak SMTPUTF8: a domain in another script is sent in its ASCII
 * (punycode) form, and an address whose local part is not ASCII cannot be sent
 * to at all.
 */
export function sesAddress(address: string): string | null {
	const at = address.lastIndexOf('@');
	if (at <= 0) return null;
	const local = address.slice(0, at);
	if (!/^[\x21-\x7e]+$/.test(local)) return null;
	const domain = domainToASCII(address.slice(at + 1));
	if (!domain || !/^[a-z0-9.-]+$/i.test(domain)) return null;
	const ascii = `${local}@${domain}`;
	return ascii.length <= INQUIRY_LIMITS.email ? ascii : null;
}

/**
 * The name as the confirmation may greet it, or null for a plain greeting.
 * Only something that reads as a person's name is echoed: letters of any
 * script, spaces, apostrophes, hyphens and periods, 40 characters at most. No
 * digits (no phone number), and a period must end a word (`Dr. Ada`), so
 * nothing shaped like a domain gets through.
 */
export function greetingName(name: string): string | null {
	const value = name.normalize('NFC');
	if (value.length === 0 || value.length > 40) return null;
	if (!/^[\p{L}\p{M}][\p{L}\p{M} '’.-]*$/u.test(value)) return null;
	if (/\.[^ ]/.test(value)) return null;
	return value;
}

/**
 * What the owner receives. Every value comes from the visitor, so the subject
 * is one capped line and the HTML part escapes each value.
 *
 * `replyable` says whether the mailer could set Reply-To to the visitor's
 * address; when it could not, the email says to copy the address instead.
 */
export function ownerNotification(inquiry: Inquiry, replyable: boolean): MessageContent {
	const label = getProgram(inquiry.programId).bookingLabel;
	const name = cleanLine(inquiry.name);
	const base = `Booking request: ${label}`;
	const room = MAX_SUBJECT_LENGTH - base.length - 3;
	const subject = room >= 2 ? `${base} (${truncate(name, room)})` : truncate(base, MAX_SUBJECT_LENGTH);

	const rows: [string, string][] = [
		['Program', label],
		['Name', name],
		['Email', inquiry.email]
	];
	if (inquiry.preferred) rows.push(['Preferred time', inquiry.preferred]);
	const footer = replyable
		? 'Reply to this email to answer: your reply goes to the address above.'
		: 'Replying to this email will not reach them: copy the address above into a new email.';

	const text = [
		'A new booking request came in through the website.',
		'',
		...rows.map(([key, value]) => `${key}: ${value}`),
		...(inquiry.goals ? ['', 'Goals:', inquiry.goals] : []),
		'',
		footer,
		''
	].join('\n');

	const cell = 'padding:4px 16px 4px 0;text-align:left;vertical-align:top';
	const html = [
		'<!doctype html>',
		'<html lang="en">',
		'<head><meta charset="utf-8"><title>Booking request</title></head>',
		'<body style="margin:0;padding:24px;background:#ffffff;color:#1f2933;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5">',
		'<p style="margin:0 0 16px">A new booking request came in through the website.</p>',
		'<table style="border-collapse:collapse;margin:0 0 16px">',
		...rows.map(
			([key, value]) =>
				`<tr><th scope="row" style="${cell};font-weight:bold">${escapeHtml(key)}</th><td style="${cell}">${escapeHtml(value)}</td></tr>`
		),
		'</table>',
		...(inquiry.goals
			? [
					'<p style="margin:0 0 4px;font-weight:bold">Goals</p>',
					// <br> as well as pre-wrap: some mail apps drop the style and would run the lines together.
					`<p style="margin:0 0 16px;white-space:pre-wrap">${escapeHtml(inquiry.goals).replace(/\n/g, '<br>\n')}</p>`
				]
			: []),
		`<p style="margin:0;color:#52606d">${escapeHtml(footer)}</p>`,
		'</body>',
		'</html>',
		''
	].join('\n');

	return { subject, text, html };
}

/**
 * What the visitor receives. Written here in full; of the request it uses the
 * program id (to look the label up) and the name (only through greetingName).
 * It promises nothing about timing, availability or results.
 */
export function clientConfirmation(inquiry: Pick<Inquiry, 'programId' | 'name'>): MessageContent {
	const label = getProgram(inquiry.programId).bookingLabel;
	const safeName = greetingName(inquiry.name);
	const greeting = safeName ? `Hi ${safeName},` : 'Hi there,';
	const paragraphs = {
		received: 'Thank you for getting in touch. I received your booking request for:',
		next: 'I will reply by email to talk through the next step with you. If there is anything you would like to add before then, just reply to this email and it will reach me.',
		notYou:
			'If you did not make this request, someone may have typed your address by mistake, and you can ignore this email.',
		signOff: 'Warmly,'
	};

	const subject = `Your booking request to ${site.name}`;
	const text = [
		greeting,
		'',
		paragraphs.received,
		'',
		label,
		'',
		paragraphs.next,
		'',
		paragraphs.notYou,
		'',
		paragraphs.signOff,
		site.name,
		site.descriptor,
		''
	].join('\n');

	const p = 'margin:0 0 16px';
	const html = [
		'<!doctype html>',
		'<html lang="en">',
		`<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>`,
		'<body style="margin:0;padding:24px;background:#ffffff;color:#1f2933;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5">',
		'<div style="max-width:560px">',
		`<p style="${p}">${escapeHtml(greeting)}</p>`,
		`<p style="${p}">${escapeHtml(paragraphs.received)}</p>`,
		`<p style="${p};font-weight:bold">${escapeHtml(label)}</p>`,
		`<p style="${p}">${escapeHtml(paragraphs.next)}</p>`,
		`<p style="${p};color:#52606d">${escapeHtml(paragraphs.notYou)}</p>`,
		`<p style="margin:0">${escapeHtml(paragraphs.signOff)}<br>${escapeHtml(site.name)}<br>${escapeHtml(site.descriptor)}</p>`,
		'</div>',
		'</body>',
		'</html>',
		''
	].join('\n');

	return { subject, text, html };
}
