// Who is asking, for the per-address rate limit.
//
// The only source is `CloudFront-Viewer-Address`, which CloudFront sets from
// the connection itself and overwrites if a viewer sends its own. It is never
// `X-Forwarded-For`: a viewer writes the left of that header and so could
// pick a fresh key for every request.

import { createHmac } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';

/** The key every request shares when there is no usable viewer address (a direct invoke). */
export const SHARED_BUCKET = 'shared';

/**
 * The address in a `CloudFront-Viewer-Address` value, without its port, or
 * null when the value is not one. CloudFront writes `198.51.100.7:46532` for
 * IPv4 and, for IPv6, the bare `2001:db8::1:46532`; the bracketed
 * `[2001:db8::1]:46532` is accepted too. The port is always present, so the
 * text after the last colon is the port and never part of the address.
 */
export function parseViewerAddress(header: string | undefined): string | null {
	const value = (header ?? '').trim();
	if (!value || value.length > 100) return null;

	const bracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(value);
	if (bracketed) return isIPv6(bracketed[1]) ? bracketed[1].toLowerCase() : null;

	const colon = value.lastIndexOf(':');
	if (colon <= 0 || !/^\d{1,5}$/.test(value.slice(colon + 1))) return null;
	const address = value.slice(0, colon);
	if (isIPv4(address)) return address;
	// `%` would start a zone id, which only means something on the host itself.
	if (isIPv6(address) && !address.includes('%')) return address.toLowerCase();
	return null;
}

/** The eight groups of an IPv6 address as numbers, `::` expanded; null if it is not one. */
function ipv6Groups(address: string): number[] | null {
	if (!isIPv6(address)) return null;
	let text = address;
	// A dotted tail (`::ffff:192.0.2.1`) is two groups written as IPv4.
	const dotted = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
	if (dotted) {
		const [a, b, c, d] = dotted.slice(2).map(Number);
		text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
	}
	const [head, tail, ...rest] = text.split('::');
	if (rest.length) return null;
	const left = head ? head.split(':') : [];
	const right = tail ? tail.split(':') : [];
	const missing = 8 - left.length - right.length;
	if (tail === undefined ? missing !== 0 : missing < 1) return null;
	const groups = [...left, ...Array<string>(missing).fill('0'), ...right].map((g) => parseInt(g, 16));
	return groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

/**
 * What the limit counts against. An IPv4 address counts as itself. An IPv6
 * address counts as its /64: one home or phone is handed a whole /64 and can
 * use a new address from it for every request, so a per-address count would
 * limit nobody. An IPv4-mapped IPv6 address counts as the IPv4 address.
 */
export function rateBucket(address: string | null): string {
	if (!address) return SHARED_BUCKET;
	if (isIPv4(address)) return `v4:${address}`;
	const groups = ipv6Groups(address);
	if (!groups) return SHARED_BUCKET;
	const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
	if (mapped) {
		return `v4:${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
	}
	return `v6:${groups
		.slice(0, 4)
		.map((g) => g.toString(16))
		.join(':')}`;
}

/**
 * The bucket as it is stored: an HMAC under the function's own salt, so the
 * table never holds an address and a copy of the table cannot be turned back
 * into one by hashing every address there is. 128 bits is plenty to keep two
 * visitors apart.
 */
export function hashBucket(bucket: string, salt: string): string {
	return createHmac('sha256', salt).update(bucket).digest('hex').slice(0, 32);
}
