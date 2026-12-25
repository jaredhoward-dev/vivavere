// A minimal zip writer for the function's deployment package, so the build
// needs nothing but Node (no `zip` binary) and gives the same bytes for the
// same input on any machine: entries sorted by name, one fixed timestamp, no
// extra fields, and by default no compression, so the output does not depend
// on the zlib a given Node ships.
//
// Not a general zip library: no zip64 (so under 4 GiB and 65,535 entries),
// no directories, no encryption. Tested in zip.test.ts.

import { crc32, deflateRawSync } from 'node:zlib';

/** 1980-01-01 00:00:00, the earliest a zip can say, as MS-DOS date and time. */
const DOS_DATE = (0 << 9) | (1 << 5) | 1;
const DOS_TIME = 0;

/** Made on Unix, zip spec 2.0: tells an unzipper to read the mode bits below. */
const VERSION_MADE_BY = (3 << 8) | 20;
const VERSION_NEEDED = 20;
/** Bit 11: names are UTF-8. */
const FLAGS = 0x0800;
/** A regular file, readable by everyone: Lambda runs the code as another user. */
const UNIX_MODE = 0o100644;

/**
 * @typedef {object} ZipEntry
 * @property {string} name path inside the archive, `/`-separated, relative
 * @property {Uint8Array} data
 */

/**
 * Builds a zip archive in memory.
 * @param {readonly ZipEntry[]} entries
 * @param {{ compress?: boolean }} [options] `compress` deflates each entry (smaller, but the bytes then depend on the zlib version)
 * @returns {Buffer}
 */
export function createZip(entries, options = {}) {
	const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	const seen = new Set();
	for (const { name } of sorted) {
		if (!name || name.startsWith('/') || name.endsWith('/') || name.includes('\\') || name.split('/').includes('..')) {
			throw new Error(`zip: unusable entry name ${JSON.stringify(name)}`);
		}
		if (seen.has(name)) throw new Error(`zip: duplicate entry name ${JSON.stringify(name)}`);
		seen.add(name);
	}
	if (sorted.length > 0xffff) throw new Error('zip: too many entries');

	/** @type {Buffer[]} */
	const files = [];
	/** @type {Buffer[]} */
	const directory = [];
	let offset = 0;

	for (const entry of sorted) {
		const name = Buffer.from(entry.name, 'utf8');
		const raw = Buffer.from(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength);
		const deflated = options.compress ? deflateRawSync(raw, { level: 9 }) : null;
		// Stored when deflate would not make it smaller, as other zip tools do.
		const stored = deflated === null || deflated.length >= raw.length;
		const data = stored ? raw : deflated;
		const method = stored ? 0 : 8;
		const checksum = crc32(raw);

		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(VERSION_NEEDED, 4);
		local.writeUInt16LE(FLAGS, 6);
		local.writeUInt16LE(method, 8);
		local.writeUInt16LE(DOS_TIME, 10);
		local.writeUInt16LE(DOS_DATE, 12);
		local.writeUInt32LE(checksum, 14);
		local.writeUInt32LE(data.length, 18);
		local.writeUInt32LE(raw.length, 22);
		local.writeUInt16LE(name.length, 26);
		local.writeUInt16LE(0, 28);
		files.push(local, name, data);

		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(VERSION_MADE_BY, 4);
		central.writeUInt16LE(VERSION_NEEDED, 6);
		central.writeUInt16LE(FLAGS, 8);
		central.writeUInt16LE(method, 10);
		central.writeUInt16LE(DOS_TIME, 12);
		central.writeUInt16LE(DOS_DATE, 14);
		central.writeUInt32LE(checksum, 16);
		central.writeUInt32LE(data.length, 20);
		central.writeUInt32LE(raw.length, 24);
		central.writeUInt16LE(name.length, 28);
		// 30 extra length, 32 comment length, 34 disk number, 36 internal attributes: all zero.
		central.writeUInt32LE((UNIX_MODE << 16) >>> 0, 38);
		central.writeUInt32LE(offset, 42);
		directory.push(central, name);

		offset += local.length + name.length + data.length;
	}

	const directorySize = directory.reduce((size, part) => size + part.length, 0);
	if (offset + directorySize > 0xffffffff) throw new Error('zip: archive too large');
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	// 4 this disk, 6 directory's disk: zero.
	end.writeUInt16LE(sorted.length, 8);
	end.writeUInt16LE(sorted.length, 10);
	end.writeUInt32LE(directorySize, 12);
	end.writeUInt32LE(offset, 16);
	// 20 comment length: zero.

	return Buffer.concat([...files, ...directory, end]);
}
