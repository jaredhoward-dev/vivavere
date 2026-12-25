import { describe, expect, it } from 'vitest';
import { buildInquiryMailto, type Inquiry } from './inquiry.ts';

const base: Inquiry = {
	to: 'hello@example.com',
	programLabel: 'Introductory Consult — $80',
	name: 'Ada Example',
	email: 'ada@example.com',
	preferred: 'Tuesday morning',
	goals: 'More energy'
};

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
		const { to, headers } = parse(buildInquiryMailto(base));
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
		const url = buildInquiryMailto({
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
		const url = buildInquiryMailto({ ...base, goals: '1 + 1' });
		expect(url).not.toContain('+');
		expect(url).toContain('1%20%2B%201');
	});

	it('encodes non-ASCII text as UTF-8', () => {
		const url = buildInquiryMailto({ ...base, name: 'Zoë Nuñez', goals: 'café 🌿' });
		expect(url).toMatch(/^[\x21-\x7e]+$/);
		expect(url).toContain('Zo%C3%AB%20Nu%C3%B1ez');
		expect(url).toContain('caf%C3%A9%20%F0%9F%8C%BF');
		// The em dash in the program label.
		expect(url).toContain('%E2%80%94');
		expect(parse(url).headers.body).toContain('café 🌿');
	});

	it('writes line breaks in goals as CRLF', () => {
		const url = buildInquiryMailto({ ...base, goals: 'one\ntwo\r\nthree\rfour\n\nfive\n' });
		const { headers } = parse(url);
		expect(headers.body.endsWith('Goals:\r\none\r\ntwo\r\nthree\r\nfour\r\n\r\nfive')).toBe(true);
		// No bare LF or CR anywhere in the body.
		expect(headers.body.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
		expect(url).toContain('one%0D%0Atwo');
	});

	it('strips line breaks from the subject and the single-line fields', () => {
		const url = buildInquiryMailto({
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
		expect(parse(buildInquiryMailto(required)).headers.body).toBe(expected);
		expect(parse(buildInquiryMailto({ ...base, preferred: '', goals: '' })).headers.body).toBe(
			expected
		);
		expect(
			parse(buildInquiryMailto({ ...base, preferred: '   ', goals: ' \n \n' })).headers.body
		).toBe(expected);
	});

	it('keeps one optional field when only the other is empty', () => {
		const onlyGoals = parse(buildInquiryMailto({ ...base, preferred: '' })).headers.body;
		expect(onlyGoals).not.toContain('Preferred time');
		expect(onlyGoals).toContain('\r\n\r\nGoals:\r\nMore energy');
		const onlyPreferred = parse(buildInquiryMailto({ ...base, goals: '' })).headers.body;
		expect(onlyPreferred.endsWith('Preferred time: Tuesday morning')).toBe(true);
		expect(onlyPreferred).not.toContain('Goals');
	});

	it('cannot be redirected by an odd address', () => {
		const { to, headers } = parse(buildInquiryMailto({ ...base, to: 'a@example.com?cc=b@example.com' }));
		expect(to).toBe('a@example.com%3Fcc%3Db@example.com');
		expect(Object.keys(headers)).toEqual(['subject', 'body']);
	});

	it('does not throw on a lone surrogate', () => {
		expect(() => buildInquiryMailto({ ...base, goals: 'bad \ud800 char' })).not.toThrow();
	});
});
