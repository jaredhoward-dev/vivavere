import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { INQUIRY_PATH, type InquiryRequest } from './inquiryContract.ts';
import {
	buildInquiryRequest,
	outcomeOf,
	sha256Hex,
	submitInquiry,
	SUBMIT_TIMEOUT_MS,
	type InquiryValues,
	inquiryBodyBytes
} from './inquirySubmit.ts';

const request: InquiryRequest = {
	programId: 'intro',
	name: 'Ada Example',
	email: 'ada@example.com',
	preferred: 'Tuesday morning',
	goals: 'More energy',
	website: '',
	elapsedMs: 4200
};

const typed: InquiryValues = {
	name: 'Ada Example',
	email: 'ada@example.com',
	preferred: 'Tuesday morning',
	goals: 'More energy',
	website: ''
};

/** The site's 404 page, as the CDN serves it for some failures. */
const HTML_404 = '<!doctype html><html lang="en"><head><title>Not found</title></head></html>';

type FetchArgs = Parameters<typeof fetch>;

/** A fetch that answers every call with `status` and `body`, and records the calls. */
function answering(status: number, body: string, contentType = 'application/json') {
	return vi.fn<typeof fetch>(
		async () => new Response(body, { status, headers: { 'content-type': contentType } })
	);
}

/** A fetch that never answers; it rejects, as fetch does, when its signal aborts. */
function hanging() {
	return vi.fn<typeof fetch>(
		(_input, init) =>
			new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () =>
					reject(new DOMException('The operation was aborted.', 'AbortError'))
				);
			})
	);
}

function send(fetchFake: typeof fetch, extra: Parameters<typeof submitInquiry>[1] = {}) {
	return submitInquiry(request, { fetch: fetchFake, isOnline: () => true, ...extra });
}

describe('buildInquiryRequest', () => {
	it('carries every field, the honeypot and the elapsed time', () => {
		expect(buildInquiryRequest('retreat', typed, 4200)).toEqual({
			programId: 'retreat',
			name: 'Ada Example',
			email: 'ada@example.com',
			preferred: 'Tuesday morning',
			goals: 'More energy',
			website: '',
			elapsedMs: 4200
		});
	});

	it('trims, collapses one-line fields and keeps line breaks inside the goals', () => {
		const built = buildInquiryRequest(
			'intro',
			{
				name: '  Ada \n Example ',
				email: ' ada@example.com\t',
				preferred: ' Tuesday\r\nmorning ',
				goals: '\n More energy\nBetter lunches \n',
				website: ''
			},
			10
		);
		expect(built.name).toBe('Ada Example');
		expect(built.email).toBe('ada@example.com');
		expect(built.preferred).toBe('Tuesday morning');
		expect(built.goals).toBe('More energy\nBetter lunches');
	});

	it('leaves out optional fields that are empty or only whitespace', () => {
		const built = buildInquiryRequest('intro', { ...typed, preferred: '  ', goals: '\n' }, 10);
		expect('preferred' in built).toBe(false);
		expect('goals' in built).toBe(false);
	});

	it('always states the honeypot, empty from a person and as filled from a bot', () => {
		expect(buildInquiryRequest('intro', typed, 10).website).toBe('');
		expect(buildInquiryRequest('intro', { ...typed, website: ' http://spam ' }, 10).website).toBe(
			' http://spam '
		);
	});

	it('reports elapsed time as a whole number of milliseconds, never negative', () => {
		expect(buildInquiryRequest('intro', typed, 2500.6).elapsedMs).toBe(2501);
		expect(buildInquiryRequest('intro', typed, -5).elapsedMs).toBe(0);
	});
});

describe('sha256Hex', () => {
	it('matches the published test vector for "abc"', async () => {
		expect(await sha256Hex('abc', crypto.subtle)).toBe(
			'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
		);
	});

	it('hashes the UTF-8 bytes of the text', async () => {
		const text = '{"goals":"café – 日本語 🌱"}';
		expect(await sha256Hex(text, crypto.subtle)).toBe(
			createHash('sha256').update(text, 'utf8').digest('hex')
		);
	});
});

describe('submitInquiry: the request', () => {
	it('posts the exact JSON body to the inquiry path with the fixed options', async () => {
		const fetchFake = answering(200, '{"ok":true,"confirmation":"sent"}');
		await send(fetchFake);
		expect(fetchFake).toHaveBeenCalledTimes(1);
		const [url, init] = fetchFake.mock.calls[0] as FetchArgs;
		expect(url).toBe(INQUIRY_PATH);
		expect(url).toBe('/api/inquiry');
		expect(init?.method).toBe('POST');
		expect(init?.body).toBe(
			'{"programId":"intro","name":"Ada Example","email":"ada@example.com","preferred":"Tuesday morning","goals":"More energy","website":"","elapsedMs":4200}'
		);
		expect(init?.credentials).toBe('omit');
		expect(init?.cache).toBe('no-store');
		expect(init?.redirect).toBe('error');
		expect(init?.signal).toBeInstanceOf(AbortSignal);
	});

	it('states the content types and the SHA-256 of the body it sends', async () => {
		const fetchFake = answering(200, '{"ok":true,"confirmation":"sent"}');
		await send(fetchFake);
		const init = (fetchFake.mock.calls[0] as FetchArgs)[1];
		const body = init?.body as string;
		expect(init?.headers).toEqual({
			'content-type': 'application/json',
			accept: 'application/json',
			'x-amz-content-sha256': createHash('sha256').update(body, 'utf8').digest('hex')
		});
		// Pinned too (from `sha256sum` of the body above), so a change to the
		// body's shape or order is noticed.
		expect((init?.headers as Record<string, string>)['x-amz-content-sha256']).toBe(
			'51073bceb05e7f9dbcf41487b7c14ed9a2d03b72c47c08e77e5a146982111256'
		);
	});

	it('leaves the hash header off where Web Crypto is missing, and still sends', async () => {
		const fetchFake = answering(200, '{"ok":true,"confirmation":"sent"}');
		const outcome = await send(fetchFake, { subtle: null });
		expect(outcome).toEqual({ kind: 'sent', confirmation: 'sent' });
		expect((fetchFake.mock.calls[0] as FetchArgs)[1]?.headers).toEqual({
			'content-type': 'application/json',
			accept: 'application/json'
		});
	});

	it('gives up after fifteen seconds by default', () => {
		expect(SUBMIT_TIMEOUT_MS).toBe(15_000);
	});
});

describe('submitInquiry: outcomes', () => {
	it.each([
		['sent', { kind: 'sent', confirmation: 'sent' }],
		['failed', { kind: 'sent', confirmation: 'failed' }]
	] as const)('200 with confirmation "%s"', async (confirmation, expected) => {
		const outcome = await send(answering(200, JSON.stringify({ ok: true, confirmation })));
		expect(outcome).toEqual(expected);
	});

	it('200 without a stated confirmation promises no email', async () => {
		expect(await send(answering(200, '{"ok":true}'))).toEqual({
			kind: 'sent',
			confirmation: 'failed'
		});
	});

	it('400 invalid reports the fields the API named', async () => {
		const body = { ok: false, error: 'invalid', fields: { email: 'invalid', goals: 'too_long' } };
		expect(await send(answering(400, JSON.stringify(body)))).toEqual({
			kind: 'invalid',
			fields: { email: 'invalid', goals: 'too_long' }
		});
	});

	it('400 invalid keeps only fields and reasons the form knows', async () => {
		const body = {
			ok: false,
			error: 'invalid',
			fields: { name: 'required', website: 'invalid', email: 'rude', elapsedMs: 'invalid' }
		};
		expect(await send(answering(400, JSON.stringify(body)))).toEqual({
			kind: 'invalid',
			fields: { name: 'required' }
		});
	});

	it.each([
		['no fields', { ok: false, error: 'invalid' }],
		['empty fields', { ok: false, error: 'invalid', fields: {} }],
		['fields that are not an object', { ok: false, error: 'invalid', fields: 'email' }],
		['only unknown fields', { ok: false, error: 'invalid', fields: { website: 'invalid' } }]
	])('400 invalid with %s is a plain failure', async (_label, body) => {
		expect(await send(answering(400, JSON.stringify(body)))).toEqual({ kind: 'failed' });
	});

	it.each([
		[400, 'bad_request'],
		[405, 'bad_request'],
		[502, 'unavailable'],
		[503, 'unavailable']
	])('%i %s is a failure', async (status, error) => {
		expect(await send(answering(status, JSON.stringify({ ok: false, error })))).toEqual({
			kind: 'failed'
		});
	});

	it('429 is rate limited, whatever the body', async () => {
		expect(await send(answering(429, '{"ok":false,"error":"rate_limited"}'))).toEqual({
			kind: 'rate_limited'
		});
		expect(await send(answering(429, '<html>Too many requests</html>', 'text/html'))).toEqual({
			kind: 'rate_limited'
		});
	});

	it.each([
		[404, HTML_404],
		[403, HTML_404],
		// A page served with 200 must never read as "sent".
		[200, HTML_404],
		[200, ''],
		[200, 'null'],
		[200, '[]'],
		[200, '"ok"'],
		[200, '{"ok":false,"error":"unavailable"}'],
		[200, '{"confirmation":"sent"}'],
		[201, '{"ok":true,"confirmation":"sent"}'],
		[500, '{"message":"Internal Server Error"}'],
		[504, '']
	])('%i with an unexpected body %j is a failure', async (status, body) => {
		expect(await send(answering(status, body, 'text/html'))).toEqual({ kind: 'failed' });
	});

	it('a network error is a failure', async () => {
		const fetchFake = vi.fn<typeof fetch>(async () => {
			throw new TypeError('Failed to fetch');
		});
		expect(await send(fetchFake)).toEqual({ kind: 'failed' });
	});

	it('a network error with the connection gone is offline', async () => {
		let online = true;
		const fetchFake = vi.fn<typeof fetch>(async () => {
			online = false;
			throw new TypeError('Failed to fetch');
		});
		expect(await send(fetchFake, { isOnline: () => online })).toEqual({ kind: 'offline' });
	});

	it('offline: says so without sending anything', async () => {
		const fetchFake = answering(200, '{"ok":true,"confirmation":"sent"}');
		expect(await send(fetchFake, { isOnline: () => false })).toEqual({ kind: 'offline' });
		expect(fetchFake).not.toHaveBeenCalled();
	});

	it('a request that never answers is aborted at the timeout and is a failure', async () => {
		const fetchFake = hanging();
		const outcome = await send(fetchFake, { timeoutMs: 20 });
		expect(outcome).toEqual({ kind: 'failed' });
		expect((fetchFake.mock.calls[0] as FetchArgs)[1]?.signal?.aborted).toBe(true);
	});

	it('a body that never finishes is covered by the same timeout', async () => {
		const fetchFake = vi.fn<typeof fetch>(async (_input, init) => {
			const stalled = new ReadableStream<Uint8Array>({
				start(controller) {
					init?.signal?.addEventListener('abort', () =>
						controller.error(new DOMException('The operation was aborted.', 'AbortError'))
					);
				}
			});
			return new Response(stalled, { status: 200 });
		});
		expect(await send(fetchFake, { timeoutMs: 20 })).toEqual({ kind: 'failed' });
	});

	it('does not abort a request that answered in time', async () => {
		const fetchFake = answering(200, '{"ok":true,"confirmation":"sent"}');
		await send(fetchFake, { timeoutMs: 20 });
		await new Promise((resolve) => setTimeout(resolve, 40));
		expect((fetchFake.mock.calls[0] as FetchArgs)[1]?.signal?.aborted).toBe(false);
	});

	it('a failing hash is a failure, not an exception', async () => {
		const subtle = {
			digest: async () => {
				throw new Error('no digest');
			}
		} as unknown as Pick<SubtleCrypto, 'digest'>;
		const fetchFake = answering(200, '{"ok":true,"confirmation":"sent"}');
		expect(await send(fetchFake, { subtle })).toEqual({ kind: 'failed' });
		expect(fetchFake).not.toHaveBeenCalled();
	});
});

describe('outcomeOf', () => {
	it('never throws on a body that is not JSON', () => {
		expect(outcomeOf(404, HTML_404)).toEqual({ kind: 'failed' });
		expect(outcomeOf(200, '{"ok":true,"confirmation":"sent"')).toEqual({ kind: 'failed' });
	});
});

describe('inquiryBodyBytes', () => {
	const request: InquiryRequest = {
		programId: 'intro',
		name: 'Ada',
		email: 'ada@example.com',
		website: '',
		elapsedMs: 5
	};

	it('counts the posted JSON in UTF-8 bytes, with the elapsed time at its longest', () => {
		const longest = JSON.stringify({ ...request, elapsedMs: Number.MAX_SAFE_INTEGER });
		expect(inquiryBodyBytes(request)).toBe(longest.length);
		expect(inquiryBodyBytes({ ...request, elapsedMs: 123_456 })).toBe(longest.length);
	});

	it('counts three bytes for a character that takes three, and six for a control character', () => {
		const base = inquiryBodyBytes({ ...request, goals: '' });
		expect(inquiryBodyBytes({ ...request, goals: '漢' })).toBe(base + 3);
		expect(inquiryBodyBytes({ ...request, goals: '\u0001' })).toBe(base + 6);
		// An emoji is two code units and four bytes.
		expect(inquiryBodyBytes({ ...request, goals: '😀' })).toBe(base + 4);
	});
});
