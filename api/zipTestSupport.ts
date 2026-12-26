// Reads back what zip.mjs writes, for the tests (zip.test.ts, build.test.ts).

import { inflateRawSync } from 'node:zlib';
import { expect } from 'vitest';

export interface Entry {
	name: string;
	method: number;
	data: Buffer;
	mode: number;
	dosTime: number;
	dosDate: number;
}

/** Reads an archive back by walking its central directory, as an unzipper does. */
export function readZip(zip: Buffer): Entry[] {
	const end = zip.length - 22;
	expect(zip.readUInt32LE(end)).toBe(0x06054b50);
	const count = zip.readUInt16LE(end + 10);
	const directorySize = zip.readUInt32LE(end + 12);
	let at = zip.readUInt32LE(end + 16);
	expect(at + directorySize).toBe(end);
	const entries: Entry[] = [];
	for (let i = 0; i < count; i++) {
		expect(zip.readUInt32LE(at)).toBe(0x02014b50);
		const method = zip.readUInt16LE(at + 10);
		const compressedSize = zip.readUInt32LE(at + 20);
		const size = zip.readUInt32LE(at + 24);
		const nameLength = zip.readUInt16LE(at + 28);
		const local = zip.readUInt32LE(at + 42);
		const name = zip.subarray(at + 46, at + 46 + nameLength).toString('utf8');
		expect(zip.readUInt32LE(local)).toBe(0x04034b50);
		const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
		const raw = zip.subarray(start, start + compressedSize);
		const data = method === 8 ? inflateRawSync(raw) : Buffer.from(raw);
		expect(data.length).toBe(size);
		entries.push({ name, method, data, mode: zip.readUInt32LE(at + 38) >>> 16, dosTime: zip.readUInt16LE(at + 12), dosDate: zip.readUInt16LE(at + 14) });
		at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
	}
	expect(at).toBe(end);
	return entries;
}
