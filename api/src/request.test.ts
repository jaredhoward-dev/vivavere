import { describe, expect, it } from 'vitest';
import { INQUIRY_MAX_BODY_BYTES, INQUIRY_MIN_ELAPSED_MS } from '../../src/lib/inquiryContract.ts';
import { botSignal, cleanLine, cleanText, isJsonContentType, normaliseFields, parseBody } from './request.ts';

const base64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

describe('isJsonContentType', () => {
	it('accepts application/json, any case, with parameters', () => {
		expect(isJsonContentType('application/json')).toBe(true);
		expect(isJsonContentType('Application/JSON; charset=utf-8')).toBe(true);
	});

	it('refuses everything else', () => {
		for (const value of [undefined, '', 'text/plain', 'application/x-www-form-urlencoded', 'application/jsonp', 'text/json']) {
			expect(isJsonContentType(value), String(value)).toBe(false);
		}
	});
});

describe('parseBody', () => {
	it('reads a JSON object', () => {
		expect(parseBody('{"a":1}', false)).toEqual({ ok: true, data: { a: 1 } });
	});

	it('reads a base64 body', () => {
		expect(parseBody(base64('{"name":"Zoë"}'), true)).toEqual({ ok: true, data: { name: 'Zoë' } });
	});

	it('refuses a missing, empty or malformed body as bad JSON', () => {
		for (const body of [undefined, '', '{', 'name=x', "{'a':1}"]) {
			expect(parseBody(body, false), String(body)).toEqual({ ok: false, problem: 'json' });
		}
	});

	it('refuses JSON that is not a plain object', () => {
		for (const body of ['null', '[]', '[{"a":1}]', '"text"', '42', 'true']) {
			expect(parseBody(body, false), body).toEqual({ ok: false, problem: 'not_object' });
		}
	});

	it('measures the limit in bytes, at the boundary', () => {
		const wrap = (fill: string) => `{"goals":"${fill}"}`;
		const overhead = wrap('').length;
		const atLimit = wrap('a'.repeat(INQUIRY_MAX_BODY_BYTES - overhead));
		expect(parseBody(atLimit, false).ok).toBe(true);
		expect(parseBody(wrap('a'.repeat(INQUIRY_MAX_BODY_BYTES - overhead + 1)), false)).toEqual({ ok: false, problem: 'too_large' });
		// Under the limit in characters, over it in bytes (é is two).
		const accented = wrap('é'.repeat(INQUIRY_MAX_BODY_BYTES / 2));
		expect(accented.length).toBeLessThan(INQUIRY_MAX_BODY_BYTES);
		expect(parseBody(accented, false)).toEqual({ ok: false, problem: 'too_large' });
	});

	it('measures a base64 body after decoding', () => {
		const wrap = (fill: string) => `{"goals":"${fill}"}`;
		const overhead = wrap('').length;
		expect(parseBody(base64(wrap('a'.repeat(INQUIRY_MAX_BODY_BYTES - overhead))), true).ok).toBe(true);
		expect(parseBody(base64(wrap('a'.repeat(INQUIRY_MAX_BODY_BYTES - overhead + 1))), true)).toEqual({ ok: false, problem: 'too_large' });
		expect(parseBody(base64('a'.repeat(1_000_000)), true)).toEqual({ ok: false, problem: 'too_large' });
	});

	it('refuses bytes that are not UTF-8', () => {
		const bytes = Buffer.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0xfe, 0x22, 0x7d]);
		expect(parseBody(bytes.toString('base64'), true)).toEqual({ ok: false, problem: 'encoding' });
	});
});

describe('botSignal', () => {
	const person = { website: '', elapsedMs: INQUIRY_MIN_ELAPSED_MS };

	it('lets a person through, with the honeypot empty or absent', () => {
		expect(botSignal(person)).toBeNull();
		expect(botSignal({ elapsedMs: 60_000 })).toBeNull();
		expect(botSignal({ website: null, elapsedMs: 60_000 })).toBeNull();
	});

	it('catches a filled honeypot, whatever its type', () => {
		for (const website of ['https://spam.example', ' ', 0, false, {}, []]) {
			expect(botSignal({ ...person, website }), JSON.stringify(website)).toBe('honeypot');
		}
	});

	it('catches a submit that was too fast, or whose timing is missing or not a finite number', () => {
		for (const elapsedMs of [undefined, null, '9000', INQUIRY_MIN_ELAPSED_MS - 1, 0, -5, Number.NaN, Number.POSITIVE_INFINITY, {}]) {
			expect(botSignal({ website: '', elapsedMs }), String(elapsedMs)).toBe('too_fast');
		}
	});

	it('reads own properties only', () => {
		expect(botSignal(JSON.parse('{"__proto__":{"elapsedMs":9000}}') as Record<string, unknown>)).toBe('too_fast');
	});
});

describe('cleanLine and cleanText', () => {
	it('cleanLine gives one trimmed line with no control characters', () => {
		expect(cleanLine('  Ada \r\n Example\t\u2028Jr\u0000\u0007\u001b\u007f\u0085  ')).toBe('Ada Example Jr');
		expect(cleanLine('a\u0000b')).toBe('ab');
	});

	it('cleanText keeps line breaks as \\n and tabs, and drops other control characters', () => {
		expect(cleanText('  one\r\ntwo\rthree\u2028four\u2029five\u0085six\n\tseven\u0000\u0008\u001f\u009f  ')).toBe(
			'one\ntwo\nthree\nfour\nfive\nsix\n\tseven'
		);
	});

	it('removes format characters: direction overrides, zero-width characters, the byte order mark', () => {
		// Right-to-left override: "exe.fdp" would display as "pdf.exe" reversed.
		expect(cleanLine('invoice\u202Efdp.exe')).toBe('invoicefdp.exe');
		expect(cleanLine('\uFEFFAda\u200B Exam\u200Cple\u200D\u200E\u200F\u00AD')).toBe('Ada Example');
		expect(cleanLine('a\u202Ab\u202Bc\u202Cd\u202De\u2066f\u2067g\u2068h\u2069i\u2060j')).toBe('abcdefghij');
		expect(cleanText('\uFEFFone\u200B\ntwo\u202E three\u2069')).toBe('one\ntwo three');
		// Only format characters: nothing is left, and validation calls it empty.
		expect(cleanLine('\u200B\u202E\uFEFF')).toBe('');
		expect(cleanText(' \u200B\n\u2066 ')).toBe('');
	});

	it('keeps letters and marks of every script; a joined emoji falls into its parts', () => {
		expect(cleanLine('Zoë Müller 山田 太郎 أحمد नमस्ते')).toBe('Zoë Müller 山田 太郎 أحمد नमस्ते');
		expect(cleanLine('👩\u200D💻')).toBe('👩💻');
	});

	it('replaces lone surrogates and keeps real pairs', () => {
		expect(cleanLine('a\ud800b')).toBe('a\ufffdb');
		expect(cleanText('\udc00x')).toBe('\ufffdx');
		expect(cleanLine('ok 🌱')).toBe('ok 🌱');
	});
});

describe('normaliseFields', () => {
	it('cleans the contract fields and ignores every other key', () => {
		const fields = normaliseFields({
			programId: ' intro ',
			name: ' Ada\r\nExample ',
			email: ' ada@example.org\n',
			preferred: 'Tue\tam\u202E',
			goals: ' a\r\nb\u200B ',
			website: '',
			elapsedMs: 9000,
			admin: true
		});
		expect(fields).toEqual({ programId: 'intro', name: 'Ada Example', email: 'ada@example.org', preferred: 'Tue am', goals: 'a\nb' });
	});

	it('passes a value of the wrong type through for validation to refuse', () => {
		const fields = normaliseFields({ programId: 3, name: ['x'], email: null, preferred: { a: 1 }, goals: 7 });
		expect(fields).toEqual({ programId: 3, name: ['x'], email: null, preferred: { a: 1 }, goals: 7 });
	});

	it('does not read inherited properties', () => {
		expect(normaliseFields({}).name).toBeUndefined();
		expect(normaliseFields(JSON.parse('{"__proto__":{"name":"x"}}') as Record<string, unknown>).name).toBeUndefined();
	});
});
