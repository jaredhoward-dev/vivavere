// Runs the real build (`node api/build.mjs`, what `pnpm build:api` runs) and
// holds its output to what infra/ and the deploy expect of it.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { RESPONSE_HEADERS } from './src/response.ts';
import { makeEvent, VISITOR } from './src/testSupport.ts';
import { readZip } from './zipTestSupport.ts';

const script = fileURLToPath(new URL('./build.mjs', import.meta.url));
const dist = fileURLToPath(new URL('./dist/', import.meta.url));
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');

function build(): { bundle: Buffer; zip: Buffer; output: string } {
	const output = execFileSync(process.execPath, [script], { encoding: 'utf8' });
	return { bundle: readFileSync(`${dist}index.mjs`), zip: readFileSync(`${dist}inquiry.zip`), output };
}

describe('pnpm build:api', () => {
	let first: ReturnType<typeof build>;
	beforeAll(() => {
		first = build();
	}, 120_000);

	it('writes index.mjs and inquiry.zip and nothing else', () => {
		expect(readdirSync(dist).sort()).toEqual(['index.mjs', 'inquiry.zip']);
	});

	it('zips exactly index.mjs, at the root, byte for byte the bundle', () => {
		const entries = readZip(first.zip);
		expect(entries.map((entry) => entry.name)).toEqual(['index.mjs']);
		expect(Buffer.compare(entries[0].data, first.bundle)).toBe(0);
		expect(entries[0].mode).toBe(0o100644);
	});

	it('prints the zip’s hash', () => {
		expect(first.output).toContain(`sha256 ${sha(first.zip)}`);
	});

	it('is reproducible: a second build gives the same bytes', () => {
		const second = build();
		expect(sha(second.bundle)).toBe(sha(first.bundle));
		expect(sha(second.zip)).toBe(sha(first.zip));
	}, 120_000);

	it('holds no path from the machine that built it and no test code', () => {
		const text = first.bundle.toString('utf8');
		expect(text).not.toContain(fileURLToPath(new URL('../', import.meta.url)));
		expect(text).not.toContain(VISITOR.email);
		expect(text).not.toContain('console mailer');
	});

	it('stays far below Lambda’s 50 MB zip limit', () => {
		expect(first.zip.length).toBeLessThan(5 * 1024 * 1024);
	});

	it('loads as an ES module, exports `handler`, and answers the health check', async () => {
		const module = (await import(/* @vite-ignore */ `${pathToFileURL(`${dist}index.mjs`).href}?built=${sha(first.bundle)}`)) as {
			handler: (event: unknown) => Promise<{ statusCode: number; headers: Record<string, string>; body: string }>;
		};
		expect(Object.keys(module)).toEqual(['handler']);
		expect(typeof module.handler).toBe('function');

		const health = await module.handler(makeEvent({ method: 'GET', path: '/api/health' }));
		expect(health.statusCode).toBe(200);
		expect(health.body).toBe('{"ok":true}');
		expect(health.headers).toEqual(RESPONSE_HEADERS);

		// With no settings in the environment the built function refuses, and makes no AWS call.
		const saved: Record<string, string | undefined> = {};
		for (const name of Object.keys(process.env)) {
			if (!/^(INQUIRY_|RATE_|SES_|SITE_ORIGIN)/.test(name)) continue;
			saved[name] = process.env[name];
			delete process.env[name];
		}
		const lines: unknown[] = [];
		const log = console.log;
		console.log = (line: unknown) => void lines.push(line);
		try {
			const refused = await module.handler(makeEvent({ body: { elapsedMs: 9000 } }));
			expect(refused.statusCode).toBe(503);
			expect(JSON.parse(refused.body)).toEqual({ ok: false, error: 'unavailable' });
		} finally {
			console.log = log;
			Object.assign(process.env, saved);
		}
		expect(lines.map((line) => (JSON.parse(String(line)) as { event: string }).event)).toEqual(['inquiry.misconfigured']);
	});
});
