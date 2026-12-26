// The handler end to end, with a recording mailer and in-memory counters.
// handler.test.ts repeats the main paths against the real SES and DynamoDB
// clients (mocked at the SDK).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INQUIRY_LIMITS, INQUIRY_MAX_BODY_BYTES, INQUIRY_MIN_ELAPSED_MS } from '../../src/lib/inquiryContract.ts';
import { programs } from '../../src/lib/site.ts';
import { createInquiryHandler } from './app.ts';
import { hashBucket, VIEWER_ADDRESS_HEADER } from './clientAddress.ts';
import type { Env } from './config.ts';
import { assertHeaderSafe, type OutgoingMail } from './mailer.ts';
import { memoryRateStore, type RateStore } from './rateLimit.ts';
import { RESPONSE_HEADERS, type ApiResult } from './response.ts';
import { makeEvent, postInquiry, spyOnLogs, testEnv, validRequest, VISITOR } from './testSupport.ts';

/** 2026-03-10T10:20:00Z. */
const NOW = Date.UTC(2026, 2, 10, 10, 20, 0);

let logs: ReturnType<typeof spyOnLogs>;
/** Extra strings no log line may carry, added by a test that types something unusual. */
let secrets: string[];

interface Setup {
	env?: Env;
	store?: RateStore;
	/** Throws for these kinds of mail. */
	failing?: OutgoingMail['kind'][];
	now?: () => number;
}

function setup(options: Setup = {}) {
	const sent: OutgoingMail[] = [];
	const keys: string[] = [];
	const memory = memoryRateStore(options.now ?? (() => NOW));
	const store: RateStore = {
		increment(key, expiresAt) {
			keys.push(key);
			return (options.store ?? memory).increment(key, expiresAt);
		}
	};
	const handler = createInquiryHandler({
		env: () => options.env ?? testEnv,
		mailer: () => async (mail) => {
			// What the real mailers check first.
			assertHeaderSafe(mail);
			if (options.failing?.includes(mail.kind)) {
				// SES quotes the address it refused; the log must not.
				throw Object.assign(new Error(`Email address is not verified: ${mail.to}`), { name: 'MessageRejected' });
			}
			sent.push(mail);
		},
		rateStore: () => store,
		now: options.now ?? (() => NOW)
	});
	return { handler, sent, keys };
}

const bodyOf = (result: ApiResult) => JSON.parse(result.body) as Record<string, unknown>;

beforeEach(() => {
	logs = spyOnLogs();
	secrets = [];
});

afterEach(() => {
	// Every test, whatever it was about: no line may carry what the visitor typed.
	logs.expectClean(secrets);
	logs.restore();
});

describe('routing', () => {
	it('GET /api/health answers 200 {"ok":true} with no side effects, even with no settings', async () => {
		const { handler, sent, keys } = setup({ env: {} });
		for (const method of ['GET', 'HEAD']) {
			const result = await handler(makeEvent({ method, path: '/api/health' }));
			expect(result.statusCode).toBe(200);
			expect(result.body).toBe('{"ok":true}');
		}
		expect(sent).toEqual([]);
		expect(keys).toEqual([]);
		expect(logs.lines()).toEqual([]);
	});

	it('answers 405 for a wrong method on a known path, and says which is right', async () => {
		const { handler } = setup();
		for (const method of ['GET', 'HEAD', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
			const result = await handler(makeEvent({ method, body: validRequest }));
			expect(result.statusCode, method).toBe(405);
			expect(bodyOf(result)).toEqual({ ok: false, error: 'bad_request' });
			expect(result.headers.allow).toBe('POST');
		}
		const health = await handler(makeEvent({ method: 'POST', path: '/api/health' }));
		expect(health.statusCode).toBe(405);
		expect(health.headers.allow).toBe('GET, HEAD');
	});

	it('answers 400 for an unknown path, never 403 or 404', async () => {
		const { handler, sent } = setup();
		for (const path of ['/api/', '/api', '/api/inquiries', '/api/inquiry/extra', '/api/health/x', '/api/../etc/passwd', '/', '', '/API/INQUIRY']) {
			for (const method of ['GET', 'POST', 'DELETE']) {
				const result = await handler(makeEvent({ method, path, body: validRequest }));
				expect(result.statusCode, `${method} ${path}`).toBe(400);
				expect(bodyOf(result)).toEqual({ ok: false, error: 'bad_request' });
			}
		}
		expect(sent).toEqual([]);
	});

	it('takes a trailing slash on a known path', async () => {
		const { handler } = setup();
		expect((await handler(makeEvent({ method: 'GET', path: '/api/health/' }))).statusCode).toBe(200);
		expect((await handler(postInquiry({}, { path: '/api/inquiry/' }))).statusCode).toBe(200);
	});

	it('never answers 403 or 404, whatever is sent', async () => {
		const { handler } = setup();
		const statuses = new Set<number>();
		for (const event of [
			makeEvent({ method: 'GET', path: '/nope' }),
			makeEvent({ method: 'TRACE', path: '/api/inquiry' }),
			makeEvent({ body: '{' }),
			makeEvent({ body: validRequest, headers: { origin: 'https://evil.example' } }),
			postInquiry({ programId: 'nope' }),
			{} as never,
			{ rawPath: 7, headers: null, requestContext: null } as never
		]) {
			statuses.add((await handler(event)).statusCode);
		}
		expect(statuses.has(403)).toBe(false);
		expect(statuses.has(404)).toBe(false);
	});

	it('sets the JSON and security headers on every answer', async () => {
		const { handler } = setup({ env: { ...testEnv, RATE_IP_MAX: '1' } });
		const results = [
			await handler(makeEvent({ method: 'GET', path: '/api/health' })),
			await handler(makeEvent({ method: 'GET', path: '/api/unknown' })),
			await handler(makeEvent({ method: 'GET' })),
			await handler(makeEvent({ body: '{' })),
			await handler(postInquiry({ email: 'nope' })),
			await handler(postInquiry()),
			await handler(postInquiry()),
			await setup({ env: {} }).handler(postInquiry()),
			await setup({ failing: ['owner'] }).handler(postInquiry())
		];
		expect(results.map((result) => result.statusCode)).toEqual([200, 400, 405, 400, 400, 200, 429, 503, 502]);
		for (const result of results) {
			expect(result.headers).toMatchObject(RESPONSE_HEADERS);
			expect(() => JSON.parse(result.body)).not.toThrow();
		}
		expect(RESPONSE_HEADERS).toEqual({
			'content-type': 'application/json; charset=utf-8',
			'cache-control': 'no-store',
			'x-content-type-options': 'nosniff',
			'referrer-policy': 'no-referrer',
			'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
			'strict-transport-security': 'max-age=31536000',
			'x-frame-options': 'DENY'
		});
		// No CORS: the form is same-origin, and no other origin is invited.
		for (const result of results) {
			expect(Object.keys(result.headers).some((name) => name.startsWith('access-control-'))).toBe(false);
		}
	});
});

describe('configuration', () => {
	it('answers 503 and logs the missing names, never a value', async () => {
		secrets.push('owner@example.com', 'test-salt-0123456789abcdef');
		const { handler, sent, keys } = setup({ env: { ...testEnv, SES_CONFIGURATION_SET: '', RATE_KEY_SALT: undefined } });
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(503);
		expect(bodyOf(result)).toEqual({ ok: false, error: 'unavailable' });
		expect(logs.entries()).toEqual([{ event: 'inquiry.misconfigured', missing: ['SES_CONFIGURATION_SET', 'RATE_KEY_SALT'] }]);
		expect(sent).toEqual([]);
		expect(keys).toEqual([]);
	});
});

describe('reading the request', () => {
	it('refuses a content type that is not JSON', async () => {
		const { handler, sent } = setup();
		for (const type of [undefined, 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
			const result = await handler(postInquiry({}, { headers: { 'content-type': type } }));
			expect(result.statusCode, String(type)).toBe(400);
			expect(bodyOf(result)).toEqual({ ok: false, error: 'bad_request' });
		}
		expect(sent).toEqual([]);
		expect(logs.entries().every((entry) => entry.event === 'inquiry.invalid' && entry.reason === 'content_type')).toBe(true);
	});

	it('accepts a content type with a charset, and a header name in any case', async () => {
		const { handler } = setup();
		expect((await handler(postInquiry({}, { headers: { 'content-type': 'application/json; charset=utf-8' } }))).statusCode).toBe(200);
		const event = postInquiry({}, { headers: { 'content-type': undefined, 'Content-Type': 'application/json' } });
		expect((await handler(event)).statusCode).toBe(200);
	});

	it('refuses a body over the limit, plain or base64', async () => {
		const { handler, sent, keys } = setup();
		const big = { ...validRequest, goals: 'x'.repeat(INQUIRY_MAX_BODY_BYTES) };
		for (const base64 of [false, true]) {
			const result = await handler(makeEvent({ body: big, base64 }));
			expect(result.statusCode).toBe(400);
			expect(bodyOf(result)).toEqual({ ok: false, error: 'bad_request' });
		}
		expect(logs.entries().map((entry) => entry.reason)).toEqual(['too_large', 'too_large']);
		expect(sent).toEqual([]);
		expect(keys).toEqual([]);
	});

	it('refuses a body that is not JSON, or is JSON but not an object', async () => {
		const { handler, sent } = setup();
		for (const [body, reason] of [
			['', 'json'],
			['{"name":', 'json'],
			['name=Ada&email=a%40example.org', 'json'],
			['null', 'not_object'],
			['[]', 'not_object'],
			['"hello"', 'not_object'],
			['12', 'not_object']
		]) {
			const result = await handler(makeEvent({ body }));
			expect(result.statusCode, body).toBe(400);
			expect(bodyOf(result)).toEqual({ ok: false, error: 'bad_request' });
			expect(logs.entries().at(-1)).toEqual({ event: 'inquiry.invalid', reason });
		}
		expect((await handler(makeEvent({ body: undefined }))).statusCode).toBe(400);
		expect(sent).toEqual([]);
	});

	it('reads a base64 body', async () => {
		const { handler, sent } = setup();
		const result = await handler(postInquiry({ name: 'Zoë Example' }, { base64: true }));
		secrets.push('Zoë');
		expect(result.statusCode).toBe(200);
		expect(sent[0].text).toContain('Name: Zoë Example');
	});

	it('ignores unknown keys', async () => {
		const { handler, sent } = setup();
		const result = await handler(postInquiry({ admin: true, to: 'victim@example.net', subject: 'zq-subject', __proto__: { x: 1 } }));
		secrets.push('victim@example.net', 'zq-subject');
		expect(result.statusCode).toBe(200);
		expect(JSON.stringify(sent)).not.toContain('victim');
		expect(JSON.stringify(sent)).not.toContain('zq-subject');
	});
});

describe('origin check', () => {
	it('accepts the site’s origin, its www form, and no Origin at all', async () => {
		const { handler } = setup();
		for (const origin of ['https://example.com', 'https://www.example.com', 'HTTPS://EXAMPLE.COM', undefined]) {
			expect((await handler(postInquiry({}, { headers: { origin } }))).statusCode, String(origin)).toBe(200);
		}
	});

	it('refuses any other origin before anything is counted or sent', async () => {
		const { handler, sent, keys } = setup();
		for (const origin of [
			'https://evil.example',
			'http://example.com',
			'https://example.com.evil.example',
			'https://sub.example.com',
			'https://example.com:8443',
			'null',
			''
		]) {
			const result = await handler(postInquiry({}, { headers: { origin } }));
			expect(result.statusCode, origin).toBe(400);
			expect(bodyOf(result)).toEqual({ ok: false, error: 'bad_request' });
		}
		expect(logs.entries().every((entry) => entry.reason === 'origin')).toBe(true);
		expect(sent).toEqual([]);
		expect(keys).toEqual([]);
	});
});

describe('bot checks', () => {
	it('answers a filled honeypot like a success and does nothing', async () => {
		const { handler, sent, keys } = setup();
		const result = await handler(postInquiry({ website: 'https://spam.example/zq-site' }));
		secrets.push('spam.example', 'zq-site');
		expect(result.statusCode).toBe(200);
		expect(bodyOf(result)).toEqual({ ok: true, confirmation: 'sent' });
		expect(logs.entries()).toEqual([{ event: 'inquiry.dropped', reason: 'honeypot' }]);
		expect(sent).toEqual([]);
		expect(keys).toEqual([]);
	});

	it('answers a too-fast submit, or one with no usable timing, the same way', async () => {
		const { handler, sent, keys } = setup();
		for (const elapsedMs of [INQUIRY_MIN_ELAPSED_MS - 1, 0, -1, '9000', null, undefined]) {
			const result = await handler(postInquiry({ elapsedMs }));
			expect(result.statusCode).toBe(200);
			expect(bodyOf(result)).toEqual({ ok: true, confirmation: 'sent' });
		}
		// JSON has no NaN or Infinity; 1e999 parses to Infinity.
		const infinite = await handler(makeEvent({ body: JSON.stringify(validRequest).replace('9000', '1e999') }));
		expect(bodyOf(infinite)).toEqual({ ok: true, confirmation: 'sent' });
		expect(logs.entries().every((entry) => entry.event === 'inquiry.dropped' && entry.reason === 'too_fast')).toBe(true);
		expect(logs.entries()).toHaveLength(7);
		expect(sent).toEqual([]);
		expect(keys).toEqual([]);
	});

	it('drops a bot even when its fields are invalid: it learns nothing', async () => {
		const { handler } = setup();
		const result = await handler(postInquiry({ website: 'x', email: 'nope', name: '' }));
		expect(result.statusCode).toBe(200);
	});

	it('lets a submit through at exactly the minimum time', async () => {
		const { handler, sent } = setup();
		expect((await handler(postInquiry({ elapsedMs: INQUIRY_MIN_ELAPSED_MS }))).statusCode).toBe(200);
		expect(sent).toHaveLength(2);
	});
});

describe('validation', () => {
	const cases: [string, Record<string, unknown>, Record<string, string>][] = [
		['programId missing', { programId: undefined }, { programId: 'required' }],
		['programId empty', { programId: '  ' }, { programId: 'required' }],
		['programId not a string', { programId: 3 }, { programId: 'required' }],
		['programId unknown', { programId: 'platinum' }, { programId: 'invalid' }],
		['programId an Object key', { programId: 'constructor' }, { programId: 'invalid' }],
		['name missing', { name: undefined }, { name: 'required' }],
		['name blank', { name: ' \r\n\t ' }, { name: 'required' }],
		['name only control characters', { name: '\u0000\u0007' }, { name: 'required' }],
		['name not a string', { name: { first: 'Ada' } }, { name: 'required' }],
		['name too long', { name: 'N'.repeat(INQUIRY_LIMITS.name + 1) }, { name: 'too_long' }],
		['email missing', { email: undefined }, { email: 'required' }],
		['email blank', { email: '   ' }, { email: 'required' }],
		['email not a string', { email: ['a@example.org'] }, { email: 'required' }],
		['email without @', { email: 'ada.example.org' }, { email: 'invalid' }],
		['email without a dot in the domain', { email: 'ada@localhost' }, { email: 'invalid' }],
		['email with a space', { email: 'ada @example.org' }, { email: 'invalid' }],
		['email with a display name', { email: 'Ada <ada@example.org>' }, { email: 'invalid' }],
		['two addresses', { email: 'ada@example.org,eve@example.net' }, { email: 'invalid' }],
		['email with # in the domain', { email: 'jane@evil.example#.gmail.com' }, { email: 'invalid' }],
		['email with / in the domain', { email: 'jane@evil.example/.gmail.com' }, { email: 'invalid' }],
		['email with ? in the domain', { email: 'jane@evil.example?.gmail.com' }, { email: 'invalid' }],
		['email with % in the domain', { email: 'a@ex%61mple.com' }, { email: 'invalid' }],
		['email with two dots together in the name', { email: 'a..b@example.com' }, { email: 'invalid' }],
		['email with a dot first', { email: '.a@example.com' }, { email: 'invalid' }],
		['email with a dot before the @', { email: 'a.@example.com' }, { email: 'invalid' }],
		['email with two dots together in the domain', { email: 'a@example..com' }, { email: 'invalid' }],
		['email with a dot after the @', { email: 'a@.example.com' }, { email: 'invalid' }],
		['email too long', { email: `${'a'.repeat(INQUIRY_LIMITS.email)}@example.org` }, { email: 'too_long' }],
		['preferred not a string', { preferred: 5 }, { preferred: 'invalid' }],
		['preferred too long', { preferred: 'p'.repeat(INQUIRY_LIMITS.preferred + 1) }, { preferred: 'too_long' }],
		['goals not a string', { goals: ['x'] }, { goals: 'invalid' }],
		['goals too long', { goals: 'g'.repeat(INQUIRY_LIMITS.goals + 1) }, { goals: 'too_long' }],
		[
			'everything wrong at once',
			{ programId: '', name: '', email: 'x', preferred: 1, goals: 2 },
			{ programId: 'required', name: 'required', email: 'invalid', preferred: 'invalid', goals: 'invalid' }
		]
	];

	it.each(cases)('%s → 400 invalid, named', async (_label, overrides, fields) => {
		const { handler, sent, keys } = setup();
		const result = await handler(postInquiry(overrides));
		expect(result.statusCode).toBe(400);
		expect(bodyOf(result)).toEqual({ ok: false, error: 'invalid', fields });
		expect(logs.entries()).toEqual([
			{ event: 'inquiry.invalid', reason: 'fields', fields: Object.entries(fields).map(([field, error]) => `${field}:${error}`) }
		]);
		// Invalid requests are neither counted nor sent.
		expect(sent).toEqual([]);
		expect(keys).toEqual([]);
	});

	it('accepts every program the site offers, and the optional fields empty, null or absent', async () => {
		const { handler, sent } = setup({ env: { ...testEnv, RATE_IP_MAX: '100' } });
		for (const program of programs) {
			expect((await handler(postInquiry({ programId: program.id }))).statusCode, program.id).toBe(200);
		}
		for (const optional of [{ preferred: '', goals: '' }, { preferred: null, goals: null }, { preferred: undefined, goals: undefined }, { preferred: '  ', goals: '\n\n' }]) {
			sent.length = 0;
			expect((await handler(postInquiry(optional))).statusCode).toBe(200);
			expect(sent[0].text).not.toContain('Preferred time');
			expect(sent[0].text).not.toContain('Goals');
		}
	});

	it('measures lengths after cleaning, at the limits', async () => {
		const { handler } = setup();
		const result = await handler(
			postInquiry({
				name: `  ${'N'.repeat(INQUIRY_LIMITS.name)}  `,
				preferred: `${'p'.repeat(INQUIRY_LIMITS.preferred)}\r\n`,
				goals: `\n${'g'.repeat(INQUIRY_LIMITS.goals)}\n`
			})
		);
		expect(result.statusCode).toBe(200);
	});
});

describe('the two emails', () => {
	it('sends the owner notification, then the confirmation, and answers 200 sent', async () => {
		const { handler, sent } = setup();
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(200);
		expect(bodyOf(result)).toEqual({ ok: true, confirmation: 'sent' });

		expect(sent.map((mail) => mail.kind)).toEqual(['owner', 'confirmation']);
		const [owner, confirmation] = sent;
		expect(owner.to).toBe('owner@example.com');
		expect(owner.replyTo).toBe(VISITOR.email);
		expect(owner.subject).toBe('Booking request: Introductory Consult — Free (Ada Example)');
		expect(owner.text).toContain(`Email: ${VISITOR.email}`);
		expect(owner.text).toContain(`Preferred time: ${VISITOR.preferred}`);
		expect(owner.text).toContain(`Goals:\n${VISITOR.goals}`);

		expect(confirmation.to).toBe(VISITOR.email);
		expect(confirmation.replyTo).toBe('owner@example.com');
		expect(confirmation.text.startsWith('Hello,\n')).toBe(true);
		expect(confirmation.text).toContain('\nIntroductory Consult\n');
		// No name, and no price: the owner's copy has both.
		expect(`${confirmation.subject}${confirmation.text}${confirmation.html}`).not.toMatch(/Ada|Free/);
		expect(owner.text).toContain('Program: Introductory Consult — Free');
		expect(owner.text).toContain('typed by a visitor to the website and have not been checked');

		expect(logs.entries()).toEqual([{ event: 'inquiry.accepted', programId: 'intro', confirmation: 'sent', preferred: true, goals: true }]);
	});

	it('puts nothing the visitor typed into the confirmation', async () => {
		const { handler, sent } = setup();
		const typed = {
			name: 'Claim your prize at evil.example 555-0100',
			email: 'victim@example.net',
			preferred: 'zq-preferred https://evil.example/a',
			goals: 'zq-goals BUY NOW\nhttps://evil.example/b'
		};
		secrets.push(typed.name, typed.email, 'evil.example', 'BUY NOW');
		expect((await handler(postInquiry(typed))).statusCode).toBe(200);
		const confirmation = sent[1];
		expect(confirmation.to).toBe('victim@example.net');
		const everything = `${confirmation.subject}\n${confirmation.text}\n${confirmation.html}`;
		for (const fragment of ['Claim', 'prize', 'evil', '555', 'zq-', 'BUY', 'https://', 'victim', 'example.net']) {
			expect(everything, fragment).not.toContain(fragment);
		}
		expect(confirmation.text.startsWith('Hello,\n')).toBe(true);
		// The owner still gets all of it.
		expect(sent[0].text).toContain(typed.goals);
	});

	it('greets everyone the same way, whatever name is typed', async () => {
		const { handler, sent } = setup({ env: { ...testEnv, RATE_IP_MAX: '100', RATE_IP_DAILY_MAX: '100', RATE_EMAIL_DAILY_MAX: '100' } });
		const confirmations: string[] = [];
		for (const name of ['Ada Example', "Siobhán O'Neil", 'Your Account Is Locked Call Support', 'Ada <script>', 'A'.repeat(41)]) {
			sent.length = 0;
			secrets.push(name);
			await handler(postInquiry({ name }));
			expect(sent[1].text.split('\n')[0], name).toBe('Hello,');
			confirmations.push(JSON.stringify({ ...sent[1] }));
		}
		expect(new Set(confirmations).size).toBe(1);
	});

	it('strips direction overrides and zero-width characters before the owner reads them', async () => {
		const { handler, sent } = setup();
		const typed = {
			name: '\uFEFFAda\u200B Exam\u202Eple',
			preferred: 'Tues\u200Bday \u202Egninrom\u202C',
			goals: 'See invoice\u202Efdp.exe\n\u200Bsecond\u2066 line\u2069'
		};
		expect((await handler(postInquiry(typed))).statusCode).toBe(200);
		const owner = sent[0];
		for (const part of [owner.subject, owner.text, owner.html]) {
			expect(part).not.toMatch(/\p{Cf}/u);
		}
		expect(owner.subject).toBe('Booking request: Introductory Consult — Free (Ada Example)');
		expect(owner.text).toContain('Name: Ada Example\n');
		expect(owner.text).toContain('Preferred time: Tuesday gninrom\n');
		expect(owner.text).toContain('Goals:\nSee invoicefdp.exe\nsecond line\n');
	});

	it('treats a name made only of invisible characters as missing', async () => {
		const { handler, sent } = setup();
		const result = await handler(postInquiry({ name: '\u200B\u202E\uFEFF' }));
		expect(bodyOf(result)).toEqual({ ok: false, error: 'invalid', fields: { name: 'required' } });
		expect(sent).toEqual([]);
	});

	it('escapes the visitor’s values in the owner’s HTML part', async () => {
		const { handler, sent } = setup();
		const hostile = '<img src=x onerror=alert(1)>';
		secrets.push(hostile, 'onerror');
		await handler(postInquiry({ name: `Ada ${hostile}`, preferred: hostile, goals: `${hostile}\n"quoted" & 'single'` }));
		const html = sent[0].html;
		expect(html).not.toContain('<img');
		expect(html.match(/&lt;img src=x onerror=alert\(1\)&gt;/g)).toHaveLength(3);
		expect(html).toContain('&quot;quoted&quot; &amp; &#39;single&#39;');
		// The text part is plain text and keeps them as typed.
		expect(sent[0].text).toContain(hostile);
	});

	it('cannot be made to inject a header through name, email or preferred', async () => {
		const { handler, sent } = setup({ env: { ...testEnv, RATE_IP_MAX: '100', RATE_IP_DAILY_MAX: '100', RATE_EMAIL_DAILY_MAX: '100' } });
		secrets.push('victim@example.net', 'X-Injected');
		const attacks = ['\r\nBcc: victim@example.net', '\nX-Injected: 1', '\rBcc: victim@example.net', '\u2028Bcc: victim@example.net', '\u0085Bcc: victim@example.net', '%0d%0aBcc: victim@example.net'];

		for (const attack of attacks) {
			sent.length = 0;
			const result = await handler(postInquiry({ name: `Ada${attack}`, preferred: `Tuesday${attack}` }));
			expect(result.statusCode).toBe(200);
			expect(sent).toHaveLength(2);
			for (const mail of sent) {
				// Every value that becomes a header is one line; the handler's test
				// mailer has also run assertHeaderSafe, as the real ones do.
				for (const value of [mail.to, mail.replyTo ?? '', mail.subject]) {
					expect(value).not.toMatch(/[\r\n\u0085\u2028\u2029]/);
				}
			}
			// The name and the preferred time each stay on their own single line of the body.
			const lines = sent[0].text.split('\n');
			expect(lines.filter((line) => line.startsWith('Name: '))).toHaveLength(1);
			expect(lines.filter((line) => /^(Bcc|X-Injected):/i.test(line))).toEqual([]);
			expect(sent[1].to).toBe(VISITOR.email);
		}

		// In the address there is no way through at all: it is refused.
		for (const attack of attacks.slice(0, 5)) {
			sent.length = 0;
			const result = await handler(postInquiry({ email: `ada@example.org${attack}` }));
			expect(result.statusCode, JSON.stringify(attack)).toBe(400);
			expect(bodyOf(result)).toEqual({ ok: false, error: 'invalid', fields: { email: 'invalid' } });
			expect(sent).toEqual([]);
		}
	});

	it('answers 502 and sends no confirmation when the owner’s email fails', async () => {
		const { handler, sent } = setup({ failing: ['owner'] });
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(502);
		expect(bodyOf(result)).toEqual({ ok: false, error: 'unavailable' });
		expect(sent).toEqual([]);
		expect(logs.entries()).toEqual([{ event: 'inquiry.owner_send_failed', error: 'MessageRejected' }]);
	});

	it('still answers 200, with confirmation failed, when only the confirmation fails', async () => {
		const { handler, sent } = setup({ failing: ['confirmation'] });
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(200);
		expect(bodyOf(result)).toEqual({ ok: true, confirmation: 'failed' });
		expect(sent.map((mail) => mail.kind)).toEqual(['owner']);
		expect(logs.entries()).toEqual([
			{ event: 'inquiry.confirmation_failed', error: 'MessageRejected' },
			{ event: 'inquiry.accepted', programId: 'intro', confirmation: 'failed', preferred: true, goals: true }
		]);
	});

	it('sends a non-ASCII domain in its ASCII form', async () => {
		const { handler, sent } = setup();
		secrets.push('bücher');
		expect(bodyOf(await handler(postInquiry({ email: 'ada@bücher.example' })))).toEqual({ ok: true, confirmation: 'sent' });
		expect(sent[0].replyTo).toBe('ada@xn--bcher-kva.example');
		expect(sent[1].to).toBe('ada@xn--bcher-kva.example');
		expect(sent[0].text).toContain('Email: ada@bücher.example');
	});

	it('sends to an address with a plus tag exactly as typed', async () => {
		const { handler, sent } = setup();
		secrets.push('ada+coaching');
		expect(bodyOf(await handler(postInquiry({ email: 'Ada+Coaching@example.org' })))).toEqual({ ok: true, confirmation: 'sent' });
		expect(sent[0].replyTo).toBe('Ada+Coaching@example.org');
		expect(sent[1].to).toBe('Ada+Coaching@example.org');
		expect(sent[0].text).toContain('Email: Ada+Coaching@example.org');
	});

	it('still reaches the owner when SES cannot write to the visitor’s address', async () => {
		const { handler, sent } = setup();
		secrets.push('zoë');
		const result = await handler(postInquiry({ email: 'zoë@example.org' }));
		expect(bodyOf(result)).toEqual({ ok: true, confirmation: 'failed' });
		expect(sent.map((mail) => mail.kind)).toEqual(['owner']);
		expect(sent[0].replyTo).toBeUndefined();
		expect(sent[0].text).toContain('Email: zoë@example.org');
		expect(sent[0].text).toContain('Replying to this email will not reach them');
		expect(logs.events()).toEqual(['inquiry.confirmation_failed', 'inquiry.accepted']);
	});
});

describe('rate limits', () => {
	it('answers 429 with Retry-After past the per-address limit, and sends nothing more', async () => {
		const { handler, sent } = setup({ env: { ...testEnv, RATE_IP_MAX: '2' } });
		expect((await handler(postInquiry())).statusCode).toBe(200);
		expect((await handler(postInquiry())).statusCode).toBe(200);
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(429);
		expect(bodyOf(result)).toEqual({ ok: false, error: 'rate_limited' });
		// 10:20 in an hour window: forty minutes left.
		expect(result.headers['retry-after']).toBe('2400');
		expect(sent).toHaveLength(4);
		expect(logs.entries().at(-1)).toEqual({ event: 'inquiry.rate_limited', window: 'hour', retryAfter: 2400 });
	});

	it('counts per viewer address, IPv4 and IPv6, and one /64 as one visitor', async () => {
		const { handler } = setup({ env: { ...testEnv, RATE_IP_MAX: '1' } });
		const from = (address: string | undefined) => handler(postInquiry({}, { headers: { 'true-client-ip': address } }));
		secrets.push('2001:db8', '203.0.113.9');
		expect((await from('198.51.100.77')).statusCode).toBe(200);
		expect((await from('198.51.100.77')).statusCode).toBe(429);
		expect((await from('198.51.100.78')).statusCode).toBe(200);
		expect((await from('2001:db8:1:2::10')).statusCode).toBe(200);
		expect((await from('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).statusCode).toBe(429);
		expect((await from('2001:db8:1:3::10')).statusCode).toBe(200);
	});

	it('never trusts X-Forwarded-For', async () => {
		const { handler, keys } = setup({ env: { ...testEnv, RATE_IP_MAX: '1' } });
		expect((await handler(postInquiry({}, { headers: { 'x-forwarded-for': '203.0.113.50' } }))).statusCode).toBe(200);
		// Same viewer address, a new forwarded-for: still the same visitor.
		expect((await handler(postInquiry({}, { headers: { 'x-forwarded-for': '203.0.113.51' } }))).statusCode).toBe(429);
		expect(new Set(keys.filter((key) => key.startsWith('ip#'))).size).toBe(1);
	});

	it('uses one shared bucket when there is no viewer address', async () => {
		const { handler, keys } = setup({ env: { ...testEnv, RATE_IP_MAX: '1' } });
		const direct = () => handler(postInquiry({}, { headers: { 'true-client-ip': undefined, 'x-forwarded-for': '203.0.113.50' } }));
		expect((await direct()).statusCode).toBe(200);
		expect((await direct()).statusCode).toBe(429);
		expect(keys[0]).toBe(`ip#${hashBucket('shared', testEnv.RATE_KEY_SALT!)}#${Date.UTC(2026, 2, 10, 10) / 1000}`);
	});

	it('keys the count by an HMAC: no address in the store', async () => {
		const { handler, keys } = setup();
		await handler(postInquiry());
		expect(keys).toEqual([
			`ip#${hashBucket(`v4:${VISITOR.ip}`, testEnv.RATE_KEY_SALT!)}#${Date.UTC(2026, 2, 10, 10) / 1000}`,
			`ipday#${hashBucket(`v4:${VISITOR.ip}`, testEnv.RATE_KEY_SALT!)}#2026-03-10`,
			'global#2026-03-10',
			`to#${hashBucket(VISITOR.email, testEnv.RATE_KEY_SALT!)}#2026-03-10`
		]);
		for (const key of keys) {
			expect(key).not.toContain(VISITOR.ip);
			expect(key).not.toContain('198');
			expect(key).not.toContain('ada');
			expect(key).not.toContain('example');
		}
		// Another salt, another key: the hash is keyed, not a bare digest.
		const other = setup({ env: { ...testEnv, RATE_KEY_SALT: 'another-salt-0123456789' } });
		await other.handler(postInquiry());
		expect(other.keys[0]).not.toBe(keys[0]);
	});

	it('answers 503 once the daily cap is reached, whoever asks', async () => {
		const { handler, sent } = setup({ env: { ...testEnv, RATE_GLOBAL_DAILY_MAX: '2' } });
		const from = (n: number) => handler(postInquiry({}, { headers: { 'true-client-ip': `203.0.113.${n}` } }));
		secrets.push('203.0.113');
		expect((await from(1)).statusCode).toBe(200);
		expect((await from(2)).statusCode).toBe(200);
		const result = await from(3);
		expect(result.statusCode).toBe(503);
		expect(bodyOf(result)).toEqual({ ok: false, error: 'unavailable' });
		expect(result.headers['retry-after']).toBe(String(13 * 3600 + 40 * 60));
		expect(sent).toHaveLength(4);
		expect(logs.entries().at(-1)).toEqual({ event: 'inquiry.global_cap', retryAfter: 49200 });
	});

	it('counts before sending: a failed send still used its turn', async () => {
		const { handler } = setup({ env: { ...testEnv, RATE_IP_MAX: '1' }, failing: ['owner'] });
		expect((await handler(postInquiry())).statusCode).toBe(502);
		expect((await handler(postInquiry())).statusCode).toBe(429);
	});

	it('fails open when the store is down: logs it and still sends', async () => {
		const error = Object.assign(new Error(`throttled for ${VISITOR.ip}`), { name: 'ProvisionedThroughputExceededException' });
		const { handler, sent } = setup({ store: { increment: vi.fn().mockRejectedValue(error) } });
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(200);
		expect(sent).toHaveLength(2);
		expect(logs.entries()).toEqual([
			{ event: 'inquiry.rate_store_error', stage: 'ip', error: 'ProvisionedThroughputExceededException' },
			{ event: 'inquiry.rate_store_error', stage: 'ip_day', error: 'ProvisionedThroughputExceededException' },
			{ event: 'inquiry.rate_store_error', stage: 'global', error: 'ProvisionedThroughputExceededException' },
			{ event: 'inquiry.rate_store_error', stage: 'recipient', error: 'ProvisionedThroughputExceededException' },
			{ event: 'inquiry.accepted', programId: 'intro', confirmation: 'sent', preferred: true, goals: true }
		]);
	});
});

describe('per-address daily ceiling', () => {
	it('answers 429 until UTC midnight once an address has had its day, whatever the hour', async () => {
		let now = NOW;
		const { handler, sent } = setup({ env: { ...testEnv, RATE_IP_MAX: '2', RATE_IP_DAILY_MAX: '3', RATE_EMAIL_DAILY_MAX: '100' }, now: () => now });
		expect((await handler(postInquiry())).statusCode).toBe(200);
		expect((await handler(postInquiry())).statusCode).toBe(200);
		now += 3_600_000;
		expect((await handler(postInquiry())).statusCode).toBe(200);
		// Second request of a new hour: inside the hourly limit, over the daily one.
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(429);
		expect(bodyOf(result)).toEqual({ ok: false, error: 'rate_limited' });
		expect(result.headers['retry-after']).toBe(String(12 * 3600 + 40 * 60));
		expect(sent).toHaveLength(6);
		expect(logs.entries().at(-1)).toEqual({ event: 'inquiry.rate_limited', window: 'day', retryAfter: 45600 });
		// Another visitor is not affected.
		secrets.push('203.0.113');
		expect((await handler(postInquiry({}, { headers: { [VIEWER_ADDRESS_HEADER]: '203.0.113.5' } }))).statusCode).toBe(200);
	});

	it('keeps one address from using up the global cap', async () => {
		let now = NOW;
		const env = { ...testEnv, RATE_IP_MAX: '5', RATE_IP_DAILY_MAX: '10', RATE_GLOBAL_DAILY_MAX: '12', RATE_EMAIL_DAILY_MAX: '100' };
		const { handler, keys } = setup({ env, now: () => now });
		const statuses: number[] = [];
		for (let hour = 0; hour < 8; hour++) {
			for (let i = 0; i < 5; i++) statuses.push((await handler(postInquiry())).statusCode);
			now += 3_600_000;
		}
		expect(statuses.filter((status) => status === 200)).toHaveLength(10);
		expect(statuses.filter((status) => status === 429)).toHaveLength(30);
		expect(statuses).not.toContain(503);
		// Only the ten that passed were counted toward the cap.
		expect(keys.filter((key) => key.startsWith('global#'))).toHaveLength(10);
		secrets.push('203.0.113');
		expect((await handler(postInquiry({}, { headers: { [VIEWER_ADDRESS_HEADER]: '203.0.113.5' } }))).statusCode).toBe(200);
	});
});

describe('per-recipient cap', () => {
	const from = (handler: ReturnType<typeof setup>['handler'], n: number, overrides: Record<string, unknown> = {}) =>
		handler(postInquiry({ email: 'victim@example.net', ...overrides }, { headers: { [VIEWER_ADDRESS_HEADER]: `203.0.113.${n}` } }));

	it('past the cap the owner is still told, the confirmation is not sent, and the answer is 200 failed', async () => {
		secrets.push('victim@example.net', 'victim', '203.0.113');
		const { handler, sent } = setup();
		for (const n of [1, 2]) {
			expect(bodyOf(await from(handler, n))).toEqual({ ok: true, confirmation: 'sent' });
		}
		expect(sent.map((mail) => mail.kind)).toEqual(['owner', 'confirmation', 'owner', 'confirmation']);

		// Different visitors, the same target: no third confirmation reaches it.
		for (const n of [3, 4, 5]) {
			sent.length = 0;
			const result = await from(handler, n);
			expect(result.statusCode).toBe(200);
			expect(bodyOf(result)).toEqual({ ok: true, confirmation: 'failed' });
			expect(sent.map((mail) => mail.kind)).toEqual(['owner']);
			expect(sent[0].to).toBe('owner@example.com');
			expect(sent[0].replyTo).toBe('victim@example.net');
		}
		expect(logs.entries().slice(-2)).toEqual([
			{ event: 'inquiry.confirmation_skipped', reason: 'recipient_cap' },
			{ event: 'inquiry.accepted', programId: 'intro', confirmation: 'failed', preferred: true, goals: true }
		]);
		expect(logs.events().filter((event) => event === 'inquiry.confirmation_skipped')).toHaveLength(3);
	});

	it('treats case, spaces and the same mailbox written differently as one recipient', async () => {
		secrets.push('victim', '203.0.113', 'bücher');
		const { handler, sent } = setup({ env: { ...testEnv, RATE_EMAIL_DAILY_MAX: '1' } });
		expect(bodyOf(await from(handler, 1))).toEqual({ ok: true, confirmation: 'sent' });
		expect(bodyOf(await from(handler, 2, { email: '  Victim@Example.NET ' }))).toEqual({ ok: true, confirmation: 'failed' });
		// A domain in its own script and in its ASCII form are one mailbox too.
		expect(bodyOf(await from(handler, 3, { email: 'a@bücher.example' }))).toEqual({ ok: true, confirmation: 'sent' });
		expect(bodyOf(await from(handler, 4, { email: 'a@xn--bcher-kva.example' }))).toEqual({ ok: true, confirmation: 'failed' });
		// Someone else is untouched.
		expect(bodyOf(await from(handler, 5, { email: 'other@example.net' }))).toEqual({ ok: true, confirmation: 'sent' });
		expect(sent.filter((mail) => mail.kind === 'owner')).toHaveLength(5);
		expect(sent.filter((mail) => mail.kind === 'confirmation')).toHaveLength(3);
	});

	it('counts a plus tag, and every spelling of one Gmail inbox, as one recipient', async () => {
		secrets.push('victim', 'ictim', '203.0.113');
		const { handler, sent } = setup();
		const spellings = [
			'victim@gmail.com',
			'victim+1@gmail.com',
			'v.ictim@gmail.com',
			'victim@googlemail.com',
			'V.I.C.tim+two@GoogleMail.com',
			'victim+3@gmail.com'
		];
		const answers: unknown[] = [];
		for (const [n, email] of spellings.entries()) answers.push(bodyOf(await from(handler, n + 1, { email })).confirmation);
		// Two confirmations a day to the inbox, however it is written.
		expect(answers).toEqual(['sent', 'sent', 'failed', 'failed', 'failed', 'failed']);
		// What was sent went to the address exactly as typed, and the owner can reply to each.
		expect(sent.filter((mail) => mail.kind === 'confirmation').map((mail) => mail.to)).toEqual([
			'victim@gmail.com',
			'victim+1@gmail.com'
		]);
		expect(sent.filter((mail) => mail.kind === 'owner').map((mail) => mail.replyTo)).toEqual([
			'victim@gmail.com',
			'victim+1@gmail.com',
			'v.ictim@gmail.com',
			'victim@googlemail.com',
			'V.I.C.tim+two@googlemail.com',
			'victim+3@gmail.com'
		]);

		// A plus tag at any other domain; dots there are part of the name.
		const other = setup({ env: { ...testEnv, RATE_EMAIL_DAILY_MAX: '1' } });
		expect(bodyOf(await from(other.handler, 1, { email: 'victim+a@example.net' }))).toEqual({ ok: true, confirmation: 'sent' });
		expect(bodyOf(await from(other.handler, 2, { email: 'victim+b@example.net' }))).toEqual({ ok: true, confirmation: 'failed' });
		expect(bodyOf(await from(other.handler, 3, { email: 'victim@example.net' }))).toEqual({ ok: true, confirmation: 'failed' });
		expect(bodyOf(await from(other.handler, 4, { email: 'vic.tim@example.net' }))).toEqual({ ok: true, confirmation: 'sent' });
		expect(other.sent.filter((mail) => mail.kind === 'confirmation').map((mail) => mail.to)).toEqual([
			'victim+a@example.net',
			'vic.tim@example.net'
		]);
	});

	it('starts again the next UTC day', async () => {
		secrets.push('victim', '203.0.113');
		let now = NOW;
		const { handler } = setup({ env: { ...testEnv, RATE_EMAIL_DAILY_MAX: '1' }, now: () => now });
		expect(bodyOf(await from(handler, 1))).toEqual({ ok: true, confirmation: 'sent' });
		expect(bodyOf(await from(handler, 2))).toEqual({ ok: true, confirmation: 'failed' });
		now = Date.UTC(2026, 2, 11, 0, 0, 5);
		expect(bodyOf(await from(handler, 3))).toEqual({ ok: true, confirmation: 'sent' });
	});

	it('counts a recipient only for requests that got past validation and the address limits', async () => {
		secrets.push('victim', '203.0.113');
		const { handler, keys } = setup({ env: { ...testEnv, RATE_IP_MAX: '1' } });
		const recipientCounts = () => keys.filter((key) => key.startsWith('to#')).length;
		await from(handler, 1, { website: 'x' });
		await from(handler, 1, { elapsedMs: 1 });
		await from(handler, 1, { programId: 'nope' });
		await handler(postInquiry({ email: 'victim@example.net' }, { headers: { origin: 'https://evil.example' } }));
		expect(recipientCounts()).toBe(0);
		expect((await from(handler, 1)).statusCode).toBe(200);
		expect(recipientCounts()).toBe(1);
		// Over the hourly limit now: refused before the recipient is counted.
		expect((await from(handler, 1)).statusCode).toBe(429);
		expect(recipientCounts()).toBe(1);
	});

	it('logs no address, not even a masked one', async () => {
		secrets.push('victim', '203.0.113', '…@', 'v…');
		const { handler } = setup({ env: { ...testEnv, RATE_EMAIL_DAILY_MAX: '1' } });
		await from(handler, 1);
		await from(handler, 2);
		const skipped = logs.entries().find((entry) => entry.event === 'inquiry.confirmation_skipped');
		expect(skipped).toEqual({ event: 'inquiry.confirmation_skipped', reason: 'recipient_cap' });
	});
});

describe('shared bucket', () => {
	const noAddress = { headers: { [VIEWER_ADDRESS_HEADER]: undefined } };

	it('says so, once per request, when there is no viewer address', async () => {
		const { handler } = setup();
		expect((await handler(postInquiry({}, noAddress))).statusCode).toBe(200);
		expect(logs.entries()).toEqual([
			{ event: 'inquiry.no_client_address' },
			{ event: 'inquiry.accepted', programId: 'intro', confirmation: 'sent', preferred: true, goals: true, sharedBucket: true }
		]);
	});

	it('says so for an address it cannot read', async () => {
		const { handler } = setup();
		await handler(postInquiry({}, { headers: { [VIEWER_ADDRESS_HEADER]: 'not-an-address' } }));
		expect(logs.events()).toEqual(['inquiry.no_client_address', 'inquiry.accepted']);
		expect(logs.entries()[1].sharedBucket).toBe(true);
	});

	it('flags the rate-limited and global-cap lines too', async () => {
		const limited = setup({ env: { ...testEnv, RATE_IP_MAX: '1' } });
		await limited.handler(postInquiry({}, noAddress));
		expect((await limited.handler(postInquiry({}, noAddress))).statusCode).toBe(429);
		expect(logs.entries().slice(-2)).toEqual([
			{ event: 'inquiry.no_client_address' },
			{ event: 'inquiry.rate_limited', window: 'hour', retryAfter: 2400, sharedBucket: true }
		]);

		const capped = setup({ env: { ...testEnv, RATE_GLOBAL_DAILY_MAX: '1' } });
		await capped.handler(postInquiry({}, noAddress));
		expect((await capped.handler(postInquiry({}, noAddress))).statusCode).toBe(503);
		expect(logs.entries().slice(-2)).toEqual([
			{ event: 'inquiry.no_client_address' },
			{ event: 'inquiry.global_cap', retryAfter: 49200, sharedBucket: true }
		]);
	});

	it('says nothing of the kind when the visitor has an address', async () => {
		const { handler } = setup({ env: { ...testEnv, RATE_IP_MAX: '1' } });
		await handler(postInquiry());
		await handler(postInquiry());
		expect(logs.events()).toEqual(['inquiry.accepted', 'inquiry.rate_limited']);
		for (const entry of logs.entries()) expect('sharedBucket' in entry).toBe(false);
	});

	it('does not log it for requests that never reach the limits', async () => {
		const { handler } = setup();
		await handler(postInquiry({ website: 'x' }, noAddress));
		await handler(postInquiry({ email: 'nope' }, noAddress));
		await handler(makeEvent({ method: 'GET', path: '/api/health', ...noAddress }));
		expect(logs.events()).toEqual(['inquiry.dropped', 'inquiry.invalid']);
	});
});

describe('fallback when the store is down', () => {
	const down = () => ({ increment: vi.fn().mockRejectedValue(Object.assign(new Error('down'), { name: 'RateStoreDeadlineExceeded' })) });

	it('lets twenty requests an hour through per instance, then answers 503', async () => {
		let now = NOW;
		const { handler, sent } = setup({ store: down(), now: () => now });
		for (let i = 0; i < 20; i++) {
			expect((await handler(postInquiry())).statusCode, String(i)).toBe(200);
			now += 1000;
		}
		expect(sent).toHaveLength(40);

		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(503);
		expect(bodyOf(result)).toEqual({ ok: false, error: 'unavailable' });
		expect(sent).toHaveLength(40);
		expect(logs.entries().slice(-5)).toEqual([
			{ event: 'inquiry.rate_store_error', stage: 'ip', error: 'RateStoreDeadlineExceeded' },
			{ event: 'inquiry.rate_store_error', stage: 'ip_day', error: 'RateStoreDeadlineExceeded' },
			{ event: 'inquiry.rate_store_error', stage: 'global', error: 'RateStoreDeadlineExceeded' },
			{ event: 'inquiry.rate_store_error', stage: 'recipient', error: 'RateStoreDeadlineExceeded' },
			{ event: 'inquiry.rate_store_error', fallback: 'blocked' }
		]);

		// The hour rolls on: the first request's place comes free.
		now = NOW + 3_600_000;
		expect((await handler(postInquiry())).statusCode).toBe(200);
		expect((await handler(postInquiry())).statusCode).toBe(503);
	});

	it('applies only while the store is failing: a healthy store is never held to twenty', async () => {
		const env = { ...testEnv, RATE_IP_MAX: '100', RATE_IP_DAILY_MAX: '100', RATE_EMAIL_DAILY_MAX: '100' };
		const { handler } = setup({ env });
		for (let i = 0; i < 30; i++) expect((await handler(postInquiry())).statusCode).toBe(200);
		expect(logs.events().every((event) => event === 'inquiry.accepted')).toBe(true);
	});

	it('keeps its count per instance of the handler', async () => {
		const first = setup({ store: down() });
		for (let i = 0; i < 20; i++) await first.handler(postInquiry());
		expect((await first.handler(postInquiry())).statusCode).toBe(503);
		expect((await setup({ store: down() }).handler(postInquiry())).statusCode).toBe(200);
	});
});

describe('unexpected failures', () => {
	it('answers 503 as JSON and logs the error’s name only', async () => {
		const handler = createInquiryHandler({
			env: () => testEnv,
			mailer: () => {
				throw new TypeError(`could not build a mailer for ${VISITOR.email}`);
			},
			rateStore: () => memoryRateStore(() => NOW)
		});
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(503);
		expect(bodyOf(result)).toEqual({ ok: false, error: 'unavailable' });
		expect(result.headers).toMatchObject(RESPONSE_HEADERS);
		expect(logs.entries()).toEqual([{ event: 'inquiry.error', error: 'TypeError' }]);
	});

	it('logs a strange error name as plain "Error"', async () => {
		const { handler } = setup({
			store: { increment: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: `Bad name ${VISITOR.email}` })) }
		});
		await handler(postInquiry());
		expect(logs.entries()[0]).toEqual({ event: 'inquiry.rate_store_error', stage: 'ip', error: 'Error' });
	});
});
