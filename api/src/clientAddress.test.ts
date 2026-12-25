import { describe, expect, it } from 'vitest';
import { hashBucket, parseViewerAddress, rateBucket, SHARED_BUCKET } from './clientAddress.ts';

describe('parseViewerAddress', () => {
	it('reads an IPv4 address and drops the port', () => {
		expect(parseViewerAddress('198.51.100.7:46532')).toBe('198.51.100.7');
		expect(parseViewerAddress('  198.51.100.7:1 ')).toBe('198.51.100.7');
	});

	it('reads a bare IPv6 address: the text after the last colon is the port', () => {
		expect(parseViewerAddress('2001:db8:85a3::8a2e:370:7334:46532')).toBe('2001:db8:85a3::8a2e:370:7334');
		expect(parseViewerAddress('2001:DB8::1:443')).toBe('2001:db8::1');
		expect(parseViewerAddress('::1:52044')).toBe('::1');
		expect(parseViewerAddress('2001:db8:0:0:0:0:0:1:8080')).toBe('2001:db8:0:0:0:0:0:1');
	});

	it('reads a bracketed IPv6 address, with or without a port', () => {
		expect(parseViewerAddress('[2001:db8::1]:46532')).toBe('2001:db8::1');
		expect(parseViewerAddress('[2001:db8::1]')).toBe('2001:db8::1');
	});

	it('returns null for anything that is not an address and a port', () => {
		for (const value of [
			undefined,
			'',
			'   ',
			'198.51.100.7',
			'198.51.100.7:',
			'198.51.100.7:port',
			'999.1.1.1:80',
			'example.com:443',
			'[198.51.100.7]:80',
			'[2001:db8::1',
			'fe80::1%eth0:80',
			'198.51.100.7:80, 203.0.113.1:80',
			'x'.repeat(200)
		]) {
			expect(parseViewerAddress(value), String(value)).toBeNull();
		}
	});
});

describe('rateBucket', () => {
	it('counts an IPv4 address as itself', () => {
		expect(rateBucket('198.51.100.7')).toBe('v4:198.51.100.7');
	});

	it('counts an IPv6 address as its /64', () => {
		expect(rateBucket('2001:db8:85a3:1::8a2e:370:7334')).toBe('v6:2001:db8:85a3:1');
		expect(rateBucket('2001:db8:85a3:1:ffff:ffff:ffff:ffff')).toBe('v6:2001:db8:85a3:1');
		expect(rateBucket('2001:db8:85a3:2::1')).toBe('v6:2001:db8:85a3:2');
		expect(rateBucket('::1')).toBe('v6:0:0:0:0');
		expect(rateBucket('2001:db8::')).toBe('v6:2001:db8:0:0');
	});

	it('counts an IPv4-mapped IPv6 address as the IPv4 address', () => {
		expect(rateBucket('::ffff:198.51.100.7')).toBe('v4:198.51.100.7');
		expect(rateBucket('::ffff:c633:6407')).toBe('v4:198.51.100.7');
	});

	it('puts a missing or unreadable address in the one shared bucket', () => {
		expect(rateBucket(null)).toBe(SHARED_BUCKET);
		expect(rateBucket('not an address')).toBe(SHARED_BUCKET);
	});
});

describe('hashBucket', () => {
	it('is stable for one salt, different for another, and never contains the address', () => {
		const a = hashBucket('v4:198.51.100.7', 'salt-one');
		expect(a).toBe(hashBucket('v4:198.51.100.7', 'salt-one'));
		expect(a).not.toBe(hashBucket('v4:198.51.100.7', 'salt-two'));
		expect(a).not.toBe(hashBucket('v4:198.51.100.8', 'salt-one'));
		expect(a).toMatch(/^[0-9a-f]{32}$/);
		expect(a).not.toContain('198');
	});
});
