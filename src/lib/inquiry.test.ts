import { describe, expect, it } from 'vitest';
import {
	buildInquiryMailto,
	MAX_MAILTO_LENGTH,
	TRUNCATION_MARKER,
	type Inquiry
} from './inquiry.ts';

const base: Inquiry = {
	to: 'hello@example.com',
	programLabel: 'Introductory Consult — $80',
	name: 'Ada Example',
	email: 'ada@example.com',
	preferred: 'Tuesday morning',
	goals: 'More energy'
};

/** The URL alone, for the tests that only read the URL. */
function urlOf(inquiry: Inquiry): string {
	return buildInquiryMailto(inquiry).url;
}

/** Splits a mailto URL into its address and decoded headers. */
function parse(url: string): { to: string; raw: string; headers: Record<string, string> } {
	expect(url.startsWith('mailto:')).toBe(true);
	const rest = url.slice('mailto:'.length);
	const q = rest.indexOf('?');
	const raw = rest.slice(q + 1);
	const headers: Record<string, string> = {};
	for (const pair of raw.split('&')) {
		const eq = pair.indexOf('=');
		headers[pair.slice(0, eq)] = decodeURIComponent(pair.slice(eq + 1));
	}
	return { to: rest.slice(0, q), raw, headers };
}

describe('buildInquiryMailto', () => {
	it('addresses the email and prefills subject and body', () => {
		const { to, headers } = parse(urlOf(base));
		expect(to).toBe('hello@example.com');
		expect(Object.keys(headers)).toEqual(['subject', 'body']);
		expect(headers.subject).toBe('Booking request: Introductory Consult — $80 (Ada Example)');
		expect(headers.body).toBe(
			[
				'Program: Introductory Consult — $80',
				'Name: Ada Example',
				'Email: ada@example.com',
				'Preferred time: Tuesday morning',
				'',
				'Goals:',
				'More energy'
			].join('\r\n')
		);
	});

	it('percent-encodes &, ?, # and = so they cannot add or cut a header', () => {
		const url = urlOf({
			...base,
			name: 'A & B?',
			preferred: 'slot #2',
			goals: 'x&cc=other@example.com&body=replaced? #tag a=b'
		});
		const { raw, headers } = parse(url);
		// Exactly the two headers the builder wrote, and no fragment.
		expect(raw.split('&')).toHaveLength(2);
		expect(Object.keys(headers)).toEqual(['subject', 'body']);
		expect(url).not.toContain('#');
		expect(url.split('?')).toHaveLength(2);
		expect(url).toContain('A%20%26%20B%3F');
		expect(url).toContain('slot%20%232');
		expect(url).toContain('a%3Db');
		expect(headers.subject).toContain('(A & B?)');
		expect(headers.body).toContain('Preferred time: slot #2');
		expect(headers.body).toContain('x&cc=other@example.com&body=replaced? #tag a=b');
	});

	it('encodes spaces as %20, never +', () => {
		const url = urlOf({ ...base, goals: '1 + 1' });
		expect(url).not.toContain('+');
		expect(url).toContain('1%20%2B%201');
	});

	it('encodes non-ASCII text as UTF-8', () => {
		const url = urlOf({ ...base, name: 'Zoë Nuñez', goals: 'café 🌿' });
		expect(url).toMatch(/^[\x21-\x7e]+$/);
		expect(url).toContain('Zo%C3%AB%20Nu%C3%B1ez');
		expect(url).toContain('caf%C3%A9%20%F0%9F%8C%BF');
		// The em dash in the program label.
		expect(url).toContain('%E2%80%94');
		expect(parse(url).headers.body).toContain('café 🌿');
	});

	it('writes line breaks in goals as CRLF', () => {
		const url = urlOf({ ...base, goals: 'one\ntwo\r\nthree\rfour\n\nfive\n' });
		const { headers } = parse(url);
		expect(headers.body.endsWith('Goals:\r\none\r\ntwo\r\nthree\r\nfour\r\n\r\nfive')).toBe(true);
		// No bare LF or CR anywhere in the body.
		expect(headers.body.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
		expect(url).toContain('one%0D%0Atwo');
	});

	it('strips line breaks from the subject and the single-line fields', () => {
		const url = urlOf({
			...base,
			programLabel: 'Consult\r\nBcc: other@example.com',
			name: 'Ada\nCc: other@example.com',
			email: 'ada@example.com\r\nX: y',
			preferred: 'soon\u2028later'
		});
		const { headers } = parse(url);
		expect(headers.subject).not.toMatch(/[\r\n\u2028\u2029]/);
		expect(headers.subject).toBe(
			'Booking request: Consult Bcc: other@example.com (Ada Cc: other@example.com)'
		);
		// Each field still sits on its own single line.
		expect(headers.body.split('\r\n').slice(0, 4)).toEqual([
			'Program: Consult Bcc: other@example.com',
			'Name: Ada Cc: other@example.com',
			'Email: ada@example.com X: y',
			'Preferred time: soon later'
		]);
	});

	it('leaves out empty optional fields', () => {
		const expected = 'Program: Introductory Consult — $80\r\nName: Ada Example\r\nEmail: ada@example.com';
		const { preferred: _p, goals: _g, ...required } = base;
		expect(parse(urlOf(required)).headers.body).toBe(expected);
		expect(parse(urlOf({ ...base, preferred: '', goals: '' })).headers.body).toBe(
			expected
		);
		expect(
			parse(urlOf({ ...base, preferred: '   ', goals: ' \n \n' })).headers.body
		).toBe(expected);
	});

	it('keeps one optional field when only the other is empty', () => {
		const onlyGoals = parse(urlOf({ ...base, preferred: '' })).headers.body;
		expect(onlyGoals).not.toContain('Preferred time');
		expect(onlyGoals).toContain('\r\n\r\nGoals:\r\nMore energy');
		const onlyPreferred = parse(urlOf({ ...base, goals: '' })).headers.body;
		expect(onlyPreferred.endsWith('Preferred time: Tuesday morning')).toBe(true);
		expect(onlyPreferred).not.toContain('Goals');
	});

	it('cannot be redirected by an odd address', () => {
		const { to, headers } = parse(urlOf({ ...base, to: 'a@example.com?cc=b@example.com' }));
		expect(to).toBe('a@example.com%3Fcc%3Db@example.com');
		expect(Object.keys(headers)).toEqual(['subject', 'body']);
	});

	it('does not throw on a lone surrogate', () => {
		expect(() => urlOf({ ...base, goals: 'bad \ud800 char' })).not.toThrow();
		expect(() => decodeURIComponent(urlOf({ ...base, goals: 'bad \ud800 char' }))).not.toThrow();
	});

	it('trims every value and treats whitespace-only text as empty', () => {
		const { headers } = parse(
			urlOf({
				...base,
				name: '  Ada   Example \t',
				email: ' ada@example.com ',
				preferred: '  Tuesday morning  ',
				goals: '\n\n  More energy  \n\n'
			})
		);
		expect(headers.subject).toBe('Booking request: Introductory Consult — $80 (Ada Example)');
		expect(headers.body).toBe(
			[
				'Program: Introductory Consult — $80',
				'Name: Ada Example',
				'Email: ada@example.com',
				'Preferred time: Tuesday morning',
				'',
				'Goals:',
				'More energy'
			].join('\r\n')
		);

		const blank = parse(urlOf({ ...base, name: ' \t ', preferred: ' \u00a0 ', goals: ' \r\n\t ' }));
		// No empty "()" in the subject, and no optional lines in the body.
		expect(blank.headers.subject).toBe('Booking request: Introductory Consult — $80');
		expect(blank.headers.body).toBe(
			'Program: Introductory Consult — $80\r\nName: \r\nEmail: ada@example.com'
		);
	});

	it('reports a typical message as untouched', () => {
		const result = buildInquiryMailto(base);
		expect(result.truncated).toBe(false);
		expect(result.url.length).toBeLessThan(MAX_MAILTO_LENGTH);
		expect(result.url).not.toContain(encodeURIComponent(TRUNCATION_MARKER.trim()));
	});
});

describe('buildInquiryMailto length cap', () => {
	// The form's maxlength values (BookingModal.svelte), counted in UTF-16
	// units as the browser counts them.
	const MAX = { name: 100, email: 254, preferred: 200, goals: 1200 };
	const fill = (unit: string, length: number): string =>
		unit.repeat(Math.floor(length / unit.length));
	const email = `${fill('a', 64)}@${fill('b', MAX.email - 69)}.com`;

	/** An inquiry with every field at its maximum, made of `unit`. */
	const atMax = (unit: string): Inquiry => ({
		...base,
		name: fill(unit, MAX.name),
		email,
		preferred: fill(unit, MAX.preferred),
		goals: fill(unit, MAX.goals)
	});

	const cases: [string, string][] = [
		['ASCII', 'word '],
		['ASCII without spaces', 'x'],
		['emoji', '🌿'],
		['emoji sequences', '👩‍👩‍👧‍👦'],
		['CJK', '語'],
		['accented letters', 'e\u0301'],
		['line breaks', 'ab\n']
	];

	it.each(cases)('keeps %s at the field maximums under the cap', (_label, unit) => {
		expect(email).toHaveLength(MAX.email);
		const { url, truncated } = buildInquiryMailto(atMax(unit));
		expect(truncated).toBe(true);
		expect(url.length).toBeLessThanOrEqual(MAX_MAILTO_LENGTH);
		// Only URL-safe ASCII, and every percent-escape is whole.
		expect(url).toMatch(/^[\x21-\x7e]+$/);
		expect(url.replace(/%[0-9A-F]{2}/g, '')).not.toContain('%');
		expect(() => decodeURIComponent(url)).not.toThrow();
		const { headers } = parse(url);
		expect(Object.keys(headers)).toEqual(['subject', 'body']);
		// No replacement character: no surrogate pair was split.
		expect(headers.subject + headers.body).not.toContain('\uFFFD');
		expect(headers.body.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
		// The address and the reply address always survive whole.
		expect(headers.body).toContain(`Email: ${email}`);
	});

	it('cuts only the goals when that is enough, and marks the cut', () => {
		const goals = fill('word ', MAX.goals * 2);
		const { url, truncated } = buildInquiryMailto({ ...base, goals });
		expect(truncated).toBe(true);
		const { headers } = parse(url);
		expect(headers.subject).toBe('Booking request: Introductory Consult — $80 (Ada Example)');
		expect(headers.body).toContain('Preferred time: Tuesday morning\r\n\r\nGoals:\r\nword word');
		// The cut is by character, so it may fall inside a word.
		expect(headers.body).toMatch(/word( w| wo| wor)? \[…\]$/);
		expect(headers.body.endsWith(TRUNCATION_MARKER)).toBe(true);
		// It keeps as much as fits: at most a trimmed space (%20) short of the cap.
		expect(url.length).toBeGreaterThan(MAX_MAILTO_LENGTH - 4);
	});

	it('never cuts inside an emoji', () => {
		const { url } = buildInquiryMailto({ ...base, goals: fill('👩‍👩‍👧‍👦', 1200) });
		const goalsText = parse(url).headers.body.split('Goals:\r\n')[1];
		expect(goalsText.endsWith(TRUNCATION_MARKER)).toBe(true);
		const kept = goalsText.slice(0, -TRUNCATION_MARKER.length);
		expect(kept.length).toBeGreaterThan(0);
		expect(kept.replaceAll('👩‍👩‍👧‍👦', '')).toBe('');
	});

	it('cuts the preferred time next, then gives up the name in the subject', () => {
		// 200 CJK characters alone encode to 1,800: goals go, then this is cut.
		const long = buildInquiryMailto({ ...base, preferred: fill('語', MAX.preferred), goals: 'x' });
		expect(long.truncated).toBe(true);
		expect(long.url.length).toBeLessThanOrEqual(MAX_MAILTO_LENGTH);
		const body = parse(long.url).headers.body;
		expect(body).not.toContain('Goals:');
		expect(body).toMatch(/Preferred time: 語+ \[…\]$/);
		expect(parse(long.url).headers.subject).toContain('(Ada Example)');

		// A 100-character CJK name is 900 encoded, in the subject and the body.
		const name = fill('語', MAX.name);
		const named = buildInquiryMailto({ ...atMax('語'), name });
		expect(named.url.length).toBeLessThanOrEqual(MAX_MAILTO_LENGTH);
		const { headers } = parse(named.url);
		expect(headers.subject).toBe('Booking request: Introductory Consult — $80');
		expect(headers.body).toContain(`Name: ${name}\r\n`);
	});

	it('leaves a message that just fits alone', () => {
		const room = MAX_MAILTO_LENGTH - urlOf({ ...base, goals: '' }).length;
		// "\r\n\r\nGoals:\r\n" then the text.
		const overhead = encodeURIComponent('\r\n\r\nGoals:\r\n').length;
		const exact = buildInquiryMailto({ ...base, goals: 'x'.repeat(room - overhead) });
		expect(exact.url).toHaveLength(MAX_MAILTO_LENGTH);
		expect(exact.truncated).toBe(false);
		const over = buildInquiryMailto({ ...base, goals: 'x'.repeat(room - overhead + 1) });
		expect(over.truncated).toBe(true);
		expect(over.url.length).toBeLessThanOrEqual(MAX_MAILTO_LENGTH);
	});
});
