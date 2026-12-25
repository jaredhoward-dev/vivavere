import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createZip } from './zip.mjs';
import { readZip } from './zipTestSupport.ts';

const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const text = (value: string) => new TextEncoder().encode(value);

describe('createZip', () => {
	it('round-trips one stored file, world-readable, dated 1980-01-01', () => {
		const zip = createZip([{ name: 'index.mjs', data: text('export const handler = () => 1;\n') }]);
		const entries = readZip(zip);
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({ name: 'index.mjs', method: 0, mode: 0o100644, dosTime: 0, dosDate: 0x21 });
		expect(entries[0].data.toString('utf8')).toBe('export const handler = () => 1;\n');
	});

	it('gives the same bytes for the same input, whatever the order given', () => {
		const a = { name: 'a.txt', data: text('alpha') };
		const b = { name: 'b/c.txt', data: text('beta') };
		const first = createZip([a, b]);
		expect(sha(createZip([a, b]))).toBe(sha(first));
		expect(sha(createZip([b, a]))).toBe(sha(first));
		expect(readZip(first).map((entry) => entry.name)).toEqual(['a.txt', 'b/c.txt']);
		expect(sha(createZip([a, { ...b, data: text('gamma') }]))).not.toBe(sha(first));
	});

	it('pins the exact bytes of a known archive', () => {
		// Any change to the writer that moves a byte changes every deployed hash; this makes that a choice.
		expect(sha(createZip([{ name: 'index.mjs', data: text('x') }]))).toBe(
			'47f7536cb6c9f2466cfe6da0232569f38bed00fc57ea347e87df13991e2a1cb3'
		);
	});

	it('deflates when asked, and the content still round-trips', () => {
		const data = text('repeat '.repeat(500));
		const stored = createZip([{ name: 'r.txt', data }]);
		const deflated = createZip([{ name: 'r.txt', data }], { compress: true });
		expect(deflated.length).toBeLessThan(stored.length / 4);
		const [entry] = readZip(deflated);
		expect(entry.method).toBe(8);
		expect(Buffer.compare(entry.data, Buffer.from(data))).toBe(0);
		// Something deflate cannot make smaller is stored.
		expect(readZip(createZip([{ name: 'x', data: text('x') }], { compress: true }))[0].method).toBe(0);
	});

	it('handles an empty file, UTF-8 names and a view into a larger buffer', () => {
		const backing = Buffer.from('__payload__');
		const zip = createZip([
			{ name: 'empty', data: new Uint8Array(0) },
			{ name: 'naïve/ü.txt', data: backing.subarray(2, 9) }
		]);
		const entries = readZip(zip);
		expect(entries.map((entry) => [entry.name, entry.data.toString('utf8')])).toEqual([
			['empty', ''],
			['naïve/ü.txt', 'payload']
		]);
	});

	it('refuses names that would escape or collide', () => {
		for (const name of ['', '/abs', '../up', 'a/../b', 'dir/', 'back\\slash']) {
			expect(() => createZip([{ name, data: text('x') }]), name).toThrow(/unusable entry name/);
		}
		expect(() => createZip([{ name: 'a', data: text('1') }, { name: 'a', data: text('2') }])).toThrow(/duplicate/);
	});
});
