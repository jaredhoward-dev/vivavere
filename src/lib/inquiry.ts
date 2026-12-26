// Builds a `mailto:` URL holding an inquiry. The booking form sends through
// the site's own API (inquirySubmit.ts); this is the fallback it offers when
// that fails, so a visitor can still send what they typed from their own email
// app. Nothing here sends, stores or logs anything. Pure, so it is unit-tested
// (inquiry.test.ts).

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

/**
 * Trims free text and gives it `\n` line breaks. The builder writes them as
 * CRLF, as RFC 6068 asks of a body.
 */
function multiLine(value: string): string {
	return wellFormed(value)
		.replace(/\r\n?|[\n\u0085\u2028\u2029]/g, '\n')
		.trim();
}

/**
 * Longest the whole encoded URL may be. Some desktop mail handlers (and the
 * OS command line that launches them) cut or silently drop a `mailto:` past
 * roughly 2,000 characters, so the builder stays under that with a margin.
 */
export const MAX_MAILTO_LENGTH = 1900;

/** Appended to a value that was cut to fit. */
export const TRUNCATION_MARKER = ' […]';

/** What buildInquiryMailto returns. */
export interface InquiryMailto {
	url: string;
	/** True when part of what the visitor typed was cut to fit the cap. */
	truncated: boolean;
}

/**
 * Splits text into whole user-perceived characters, so a cut never lands
 * inside a surrogate pair, an emoji sequence or a letter and its accent.
 */
function characters(text: string): string[] {
	if (typeof Intl.Segmenter === 'function') {
		const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
		return Array.from(segmenter.segment(text), (part) => part.segment);
	}
	// Code points: still never half a surrogate pair.
	return Array.from(text);
}

/**
 * The longest leading part of `text`, marker added, that `fits` accepts; ''
 * when not even one character does. The raw text is cut and the caller
 * encodes it again, so a percent-escape is never cut in half.
 */
function longestFitting(text: string, fits: (candidate: string) => boolean): string {
	const parts = characters(text);
	let best = '';
	let low = 1;
	let high = parts.length - 1;
	while (low <= high) {
		const mid = (low + high) >> 1;
		const kept = parts.slice(0, mid).join('').trimEnd();
		const candidate = kept ? kept + TRUNCATION_MARKER : '';
		if (candidate && fits(candidate)) {
			best = candidate;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}
	return best;
}

/**
 * The `mailto:` URL for an inquiry: a prefilled subject and body addressed to
 * `to`. Every value is percent-encoded with encodeURIComponent, so `&`, `?`,
 * `#` and `=` in what the visitor typed cannot add or change a header, and
 * line breaks are stripped from the subject and the single-line fields.
 * Values are trimmed, and optional fields that are empty or only whitespace
 * are left out of the body.
 *
 * The URL never exceeds MAX_MAILTO_LENGTH. When it would, the goals are cut
 * to what fits, then (if they are gone and it still does not fit) the
 * preferred time. A name too long to leave room for either is first left out
 * of the subject (the body still has it) and, failing that, cut. `truncated`
 * is true when any of the visitor's text was cut.
 */
export function buildInquiryMailto(inquiry: Inquiry): InquiryMailto {
	const program = oneLine(inquiry.programLabel);
	const email = oneLine(inquiry.email);
	// The address keeps its `@`; anything else unusual in it is encoded.
	const to = encodeURIComponent(oneLine(inquiry.to)).replace(/%40/g, '@');

	interface Parts {
		name: string;
		nameInSubject: boolean;
		preferred: string;
		/** Line breaks are still `\n` here, so a cut cannot split a CRLF. */
		goals: string;
	}

	const compose = (parts: Parts): string => {
		const subject =
			parts.name && parts.nameInSubject
				? `Booking request: ${program} (${parts.name})`
				: `Booking request: ${program}`;
		const lines = [`Program: ${program}`, `Name: ${parts.name}`, `Email: ${email}`];
		if (parts.preferred) lines.push(`Preferred time: ${parts.preferred}`);
		if (parts.goals) lines.push('', 'Goals:', parts.goals.replace(/\n/g, '\r\n'));
		const body = lines.join('\r\n');
		return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
	};
	const fits = (parts: Parts): boolean => compose(parts).length <= MAX_MAILTO_LENGTH;

	const parts: Parts = {
		name: oneLine(inquiry.name),
		nameInSubject: true,
		preferred: oneLine(inquiry.preferred ?? ''),
		goals: multiLine(inquiry.goals ?? '')
	};
	const typed = { ...parts };
	const required = (): Parts => ({ ...parts, preferred: '', goals: '' });

	// Rare: a name so long that the required lines alone are over the cap.
	if (!fits(required())) parts.nameInSubject = false;
	if (!fits(required())) {
		parts.name = longestFitting(parts.name, (name) => fits({ ...required(), name }));
	}
	if (!fits({ ...parts, goals: '' })) {
		parts.preferred = longestFitting(parts.preferred, (preferred) =>
			fits({ ...required(), preferred })
		);
		parts.goals = '';
	}
	if (!fits(parts)) {
		parts.goals = longestFitting(parts.goals, (goals) => fits({ ...parts, goals }));
	}

	const truncated =
		parts.name !== typed.name || parts.preferred !== typed.preferred || parts.goals !== typed.goals;
	return { url: compose(parts), truncated };
}
