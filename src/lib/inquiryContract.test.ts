import { describe, expect, it } from 'vitest';
import { INQUIRY_LIMITS, isPlausibleEmail, validateInquiryFields } from './inquiryContract.ts';

describe('isPlausibleEmail', () => {
	it.each([
		'ada@example.org',
		'Ada.Example@Example.ORG',
		'ada+coaching@example.org',
		'a.b.c+d.e@mail.example.co.uk',
		'ada_example-1@sub-domain.example.org',
		"o'brien@example.org",
		// These four are ordinary characters in the part before the @.
		'a/b@example.org',
		'a?b@example.org',
		'a#b@example.org',
		'a%b@example.org',
		// A domain in another script, in either form.
		'ada@bücher.example',
		'ada@xn--bcher-kva.example',
		'ada@例え.jp',
		'zoë@example.org'
	])('accepts %s', (address) => {
		expect(isPlausibleEmail(address)).toBe(true);
	});

	it.each([
		['nothing', ''],
		['no @', 'ada.example.org'],
		['nothing before the @', '@example.org'],
		['nothing after the @', 'ada@'],
		['two @', 'ada@home@example.org'],
		['no dot in the domain', 'ada@localhost'],
		['a one-letter ending', 'ada@example.c'],
		['a space', 'ada @example.org'],
		['a line break', 'ada@example.org\r\nBcc: eve@example.net'],
		['a display name', 'Ada <ada@example.org>'],
		['a second address', 'ada@example.org,eve@example.net'],
		['a port', 'ada@example.org:25']
	])('refuses %s', (_label, address) => {
		expect(isPlausibleEmail(address)).toBe(false);
	});

	// Sending reads the domain the way a URL's host is read: it would stop at
	// the first three and decode the fourth, and write to some other address.
	it.each([
		'jane@evil.example#.gmail.com',
		'jane@evil.example/.gmail.com',
		'jane@evil.example?.gmail.com',
		'jane@evil.example/path',
		'a@ex%61mple.com',
		'a@b%C3%BCcher.example',
		'ada@bücher.example#.example.org'
	])('refuses %s: no slash, question mark, hash or percent sign in a domain', (address) => {
		expect(isPlausibleEmail(address)).toBe(false);
	});

	it.each([
		'a..b@example.com',
		'.a@example.com',
		'a.@example.com',
		'a@example..com',
		'a@.example.com',
		'a@example.com.',
		'a@sub..example.com'
	])('refuses %s: a dot first, last or twice together', (address) => {
		expect(isPlausibleEmail(address)).toBe(false);
	});

	it('refuses an address past the limit', () => {
		const ending = '@example.org';
		expect(isPlausibleEmail(`${'a'.repeat(INQUIRY_LIMITS.email - ending.length)}${ending}`)).toBe(true);
		expect(isPlausibleEmail(`${'a'.repeat(INQUIRY_LIMITS.email - ending.length + 1)}${ending}`)).toBe(false);
	});
});

describe('validateInquiryFields', () => {
	const valid = { programId: 'intro', name: 'Ada Example', email: 'ada+coaching@example.org' };

	it('passes an ordinary request', () => {
		expect(validateInquiryFields(valid, ['intro'])).toEqual({});
	});

	it.each(['jane@evil.example#.gmail.com', 'a@ex%61mple.com', 'a..b@example.com'])('names the email field for %s', (email) => {
		expect(validateInquiryFields({ ...valid, email }, ['intro'])).toEqual({ email: 'invalid' });
	});
});
