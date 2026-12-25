import { describe, expect, it } from 'vitest';
import { hashBucket, parseViewerAddress, rateBucket, SHARED_BUCKET, VIEWER_ADDRESS_HEADER } from './clientAddress.ts';

describe('parseViewerAddress', () => {
	it('names the header the CloudFront Function writes', () => {
		expect(VIEWER_ADDRESS_HEADER).toBe('true-client-ip');
	});

	it('reads a bare IPv4 address', () => {
		expect(parseViewerAddress('198.51.100.7')).toBe('198.51.100.7');
		expect(parseViewerAddress('  198.51.100.7 ')).toBe('198.51.100.7');
	});

	it('reads a bare IPv6 address, in any spelling, lower-cased', () => {
		expect(parseViewerAddress('2001:db8:85a3::8a2e:370:7334')).toBe('2001:db8:85a3::8a2e:370:7334');
		expect(parseViewerAddress('2001:DB8::1')).toBe('2001:db8::1');
		expect(parseViewerAddress('::1')).toBe('::1');
		expect(parseViewerAddress('2001:db8:0:0:0:0:0:1')).toBe('2001:db8:0:0:0:0:0:1');
		expect(parseViewerAddress('::ffff:198.51.100.7')).toBe('::ffff:198.51.100.7');
	});

	it('reads the longest address there is', () => {
		expect(parseViewerAddress('2001:0db8:85a3:0000:0000:8a2e:0370:7334')).toBe('2001:0db8:85a3:0000:0000:8a2e:0370:7334');
		expect(parseViewerAddress('0000:0000:0000:0000:0000:ffff:198.51.100.107')).toBe('0000:0000:0000:0000:0000:ffff:198.51.100.107');
	});

	it('takes an IPv6 address whole: a last group is never read as a port', () => {
		// As an address and a port this would be 2001:db8::1, a different /64 tail.
		expect(parseViewerAddress('2001:db8::1:443')).toBe('2001:db8::1:443');
	});

	it('returns null for anything that is not one bare address', () => {
		for (const value of [
			undefined,
			'',
			'   ',
			'198.51.100.7:46532',
			'198.51.100.7:',
			'999.1.1.1',
			'198.51.100',
			'example.com',
			'[2001:db8::1]',
			'[2001:db8::1]:46532',
			'2001:db8:0:0:0:0:0:1:8080',
			'fe80::1%eth0',
			'198.51.100.7, 203.0.113.1',
			'198.51.100.7,203.0.113.1',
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
