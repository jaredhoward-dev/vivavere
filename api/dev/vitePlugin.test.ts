import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INQUIRY_MAX_BODY_BYTES } from '../../src/lib/inquiryContract.ts';
import { RESPONSE_HEADERS } from '../src/response.ts';
import { spyOnLogs, validRequest } from '../src/testSupport.ts';
import { createDevMiddleware, inquiryApiDev, readDevMode, type DevApiOptions } from './vitePlugin.ts';

let server: Server | undefined;
let logs: ReturnType<typeof spyOnLogs>;

/** Serves the middleware the way Vite's connect stack would, and returns its origin. */
async function serve(options: DevApiOptions = {}): Promise<string> {
	const middleware = createDevMiddleware({ print: () => undefined, ...options });
	server = createServer((request, response) => {
		void middleware(request, response, () => {
			response.writeHead(299, { 'content-type': 'text/plain' });
			response.end('passed on');
		});
	});
	await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function post(origin: string, body: unknown, headers: Record<string, string> = {}) {
	return fetch(`${origin}/api/inquiry`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin, ...headers },
		body: typeof body === 'string' ? body : JSON.stringify(body)
	});
}

beforeEach(() => {
	logs = spyOnLogs();
});

afterEach(async () => {
	logs.expectClean(['127.0.0.1']);
	logs.restore();
	await new Promise((done) => (server ? server.close(done) : done(undefined)));
	server = undefined;
});

describe('readDevMode', () => {
	it('reads the four modes and ignores anything else', () => {
		expect(readDevMode('fail')).toBe('fail');
		expect(readDevMode(' SLOW ')).toBe('slow');
		expect(readDevMode('rate')).toBe('rate');
		expect(readDevMode('noconfirm')).toBe('noconfirm');
		expect(readDevMode(undefined)).toBeNull();
		expect(readDevMode('on')).toBeNull();
	});
});

describe('inquiryApiDev', () => {
	it('applies to the dev and preview servers only, never to a build', () => {
		const plugin = inquiryApiDev();
		expect(plugin.apply).toBe('serve');
		expect(typeof plugin.configureServer).toBe('function');
		expect(typeof plugin.configurePreviewServer).toBe('function');
	});
});

describe('dev middleware', () => {
	it('answers the health check with the function’s own headers', async () => {
		const origin = await serve();
		const response = await fetch(`${origin}/api/health`);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
		for (const [name, value] of Object.entries(RESPONSE_HEADERS)) expect(response.headers.get(name)).toBe(value);
	});

	it('passes every other path on', async () => {
		const origin = await serve();
		for (const path of ['/', '/privacy/', '/apiary', '/static/api/x']) {
			expect((await fetch(`${origin}${path}`)).status, path).toBe(299);
		}
	});

	it('runs a request through the real handler and prints both emails', async () => {
		const printed: string[] = [];
		const origin = await serve({ print: (line) => printed.push(line) });
		const response = await post(origin, validRequest);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true, confirmation: 'sent' });
		expect(printed.map((line) => line.split(' ')[3])).toEqual(['owner', 'confirmation']);
		expect(printed.join('\n')).not.toContain(validRequest.email);
		expect(logs.events()).toEqual(['inquiry.accepted']);
	});

	it('gives the real validation answers', async () => {
		const origin = await serve();
		const invalid = await post(origin, { ...validRequest, email: 'nope', name: '' });
		expect(invalid.status).toBe(400);
		expect(await invalid.json()).toEqual({ ok: false, error: 'invalid', fields: { name: 'required', email: 'invalid' } });

		expect((await post(origin, validRequest, { origin: 'https://other.example' })).status).toBe(400);
		expect((await post(origin, 'not json')).status).toBe(400);
		expect((await post(origin, { ...validRequest, goals: 'x'.repeat(INQUIRY_MAX_BODY_BYTES * 8) })).status).toBe(400);
		expect((await fetch(`${origin}/api/inquiry`)).status).toBe(405);
		expect((await fetch(`${origin}/api/nothing`)).status).toBe(400);
		expect(logs.entries().map((entry) => entry.reason)).toEqual(['fields', 'origin', 'json', 'too_large']);
	});

	it('counts requests per visitor in memory', async () => {
		vi.stubEnv('RATE_IP_MAX', '2');
		const origin = await serve();
		expect((await post(origin, validRequest)).status).toBe(200);
		expect((await post(origin, validRequest)).status).toBe(200);
		const limited = await post(origin, validRequest);
		expect(limited.status).toBe(429);
		expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
		vi.unstubAllEnvs();
	});

	it('INQUIRY_DEV_MODE=fail: the owner email fails and nothing else is sent', async () => {
		const printed: string[] = [];
		const origin = await serve({ mode: 'fail', print: (line) => printed.push(line) });
		const response = await post(origin, validRequest);
		expect(response.status).toBe(502);
		expect(await response.json()).toEqual({ ok: false, error: 'unavailable' });
		expect(printed).toEqual([]);
		expect(logs.events()).toEqual(['inquiry.owner_send_failed']);
	});

	it('INQUIRY_DEV_MODE=noconfirm: accepted, confirmation failed', async () => {
		const origin = await serve({ mode: 'noconfirm' });
		const response = await post(origin, validRequest);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true, confirmation: 'failed' });
		expect(logs.events()).toEqual(['inquiry.confirmation_failed', 'inquiry.accepted']);
	});

	it('INQUIRY_DEV_MODE=rate: always over the limit', async () => {
		const origin = await serve({ mode: 'rate' });
		const response = await post(origin, validRequest);
		expect(response.status).toBe(429);
		expect(await response.json()).toEqual({ ok: false, error: 'rate_limited' });
	});

	it('INQUIRY_DEV_MODE=slow: the same answer, later', async () => {
		const origin = await serve({ mode: 'slow', slowMs: 150 });
		const started = Date.now();
		const response = await post(origin, validRequest);
		expect(response.status).toBe(200);
		expect(Date.now() - started).toBeGreaterThanOrEqual(140);
	});
});
