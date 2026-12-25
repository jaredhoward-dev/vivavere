// Builds the `mailto:` URL the inquiry form opens. The site has no backend, so
// the visitor's own email app carries the request: nothing here sends, stores
// or logs anything. Pure, so it is unit-tested (inquiry.test.ts).

export interface Inquiry {
	/** Address the email goes to. */
	to: string;
	/** The chosen program, as shown in the form's select. */
	programLabel: string;
	name: string;
	email: string;
	/** Optional: preferred start date or session window. */
	preferred?: string;
	/** Optional: free text, may span several lines. */
	goals?: string;
}

/** A lone surrogate makes encodeURIComponent throw; swap it for U+FFFD. */
function wellFormed(value: string): string {
	return value.replace(/\p{Surrogate}/gu, '\uFFFD');
}

/** Collapses a value to one trimmed line (no CR, LF or Unicode line breaks). */
function oneLine(value: string): string {
	return wellFormed(value)
		.replace(/[\r\n\u0085\u2028\u2029]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** Trims free text and gives it CRLF line breaks, as RFC 6068 asks of a body. */
function multiLine(value: string): string {
	return wellFormed(value)
		.replace(/\r\n?|[\n\u0085\u2028\u2029]/g, '\n')
		.trim()
		.replace(/\n/g, '\r\n');
}

/**
 * The `mailto:` URL for an inquiry: a prefilled subject and body addressed to
 * `to`. Every value is percent-encoded with encodeURIComponent, so `&`, `?`,
 * `#` and `=` in what the visitor typed cannot add or change a header, and
 * line breaks are stripped from the subject and the single-line fields.
 * Empty optional fields are left out of the body.
 */
export function buildInquiryMailto(inquiry: Inquiry): string {
	const program = oneLine(inquiry.programLabel);
	const name = oneLine(inquiry.name);
	const email = oneLine(inquiry.email);
	const preferred = oneLine(inquiry.preferred ?? '');
	const goals = multiLine(inquiry.goals ?? '');

	const subject = name ? `Booking request: ${program} (${name})` : `Booking request: ${program}`;

	const lines = [`Program: ${program}`, `Name: ${name}`, `Email: ${email}`];
	if (preferred) lines.push(`Preferred time: ${preferred}`);
	if (goals) lines.push('', 'Goals:', goals);
	const body = lines.join('\r\n');

	// The address keeps its `@`; anything else unusual in it is encoded.
	const to = encodeURIComponent(oneLine(inquiry.to)).replace(/%40/g, '@');

	return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
