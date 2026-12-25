// The two limits on the form, and the counting behind them.
//
//   per address   RATE_IP_MAX requests per RATE_IP_WINDOW_SECONDS, so one
//                 visitor (or one script) cannot flood the owner's inbox
//   everyone      RATE_GLOBAL_DAILY_MAX per UTC day, so a flood from many
//                 addresses cannot run through the account's sending quota or
//                 turn the form into a mail cannon
//
// Both are fixed windows counted in a store every instance of the function
// shares (DynamoDB; rateStore.dynamo.ts). The logic here knows only the
// RateStore interface, so tests and local dev count in memory.

import { hashBucket } from './clientAddress.ts';

/** A counter per key. */
export interface RateStore {
	/**
	 * Adds one to `key` and returns the new count. `expiresAt` (epoch seconds)
	 * is when the store may forget the key; it is set when the key is first
	 * counted and not moved afterwards.
	 */
	increment(key: string, expiresAt: number): Promise<number>;
}

export interface RateSettings {
	rateKeySalt: string;
	rateIpMax: number;
	rateIpWindowSeconds: number;
	rateGlobalDailyMax: number;
}

export type RateDecision =
	| { outcome: 'allowed' }
	/** `retryAfter`: seconds until the window that refused the request ends. */
	| { outcome: 'ip_limited'; retryAfter: number }
	| { outcome: 'global_cap'; retryAfter: number };

const DAY_SECONDS = 86_400;

/** Key for one address bucket in one window. Holds an HMAC, never the address. */
export function ipKey(bucket: string, salt: string, windowStart: number): string {
	return `ip#${hashBucket(bucket, salt)}#${windowStart}`;
}

/** Key for one UTC day, e.g. `global#2026-01-31`. */
export function globalKey(nowSeconds: number): string {
	return `global#${new Date(nowSeconds * 1000).toISOString().slice(0, 10)}`;
}

/**
 * Counts this request and says whether it may go on. The request is counted
 * before anything is sent, so a send that fails still used its turn, and two
 * requests racing each other can never both take the last one.
 *
 * `onStoreError` hears of a store that threw or ran out of time. The limits
 * then FAIL OPEN: the request goes on as if it were under the limit. A booking
 * request is the one thing this site exists to receive, and a table that is
 * throttled or briefly unreachable must not turn every visitor away. The cost
 * is bounded elsewhere while the store is down: the function's reserved
 * concurrency caps how fast it can send at all, the account's SES sending
 * quota caps the day, and an alarm on `inquiry.rate_store_error` tells the
 * owner to look. The alternative, failing closed, hands anyone who can make
 * the table throttle a way to switch the form off.
 */
export async function checkRateLimits(options: {
	store: RateStore;
	settings: RateSettings;
	/** From rateBucket(): the address (or its /64), or the shared bucket. */
	bucket: string;
	/** Epoch milliseconds. */
	now: number;
	onStoreError: (stage: 'ip' | 'global', error: unknown) => void;
}): Promise<RateDecision> {
	const { store, settings, bucket, onStoreError } = options;
	const nowSeconds = Math.floor(options.now / 1000);

	const window = settings.rateIpWindowSeconds;
	const windowStart = Math.floor(nowSeconds / window) * window;
	const windowEnd = windowStart + window;
	try {
		// Kept a minute past the window so a clock a little behind still finds it.
		const count = await store.increment(ipKey(bucket, settings.rateKeySalt, windowStart), windowEnd + 60);
		if (count > settings.rateIpMax) {
			return { outcome: 'ip_limited', retryAfter: Math.max(1, windowEnd - nowSeconds) };
		}
	} catch (error) {
		onStoreError('ip', error);
	}

	const dayEnd = (Math.floor(nowSeconds / DAY_SECONDS) + 1) * DAY_SECONDS;
	try {
		// Kept a day past its own, so yesterday's total can still be read.
		const count = await store.increment(globalKey(nowSeconds), dayEnd + DAY_SECONDS);
		if (count > settings.rateGlobalDailyMax) {
			return { outcome: 'global_cap', retryAfter: Math.max(1, dayEnd - nowSeconds) };
		}
	} catch (error) {
		onStoreError('global', error);
	}
	return { outcome: 'allowed' };
}

/** Counts in this process: local dev and tests. Expired keys go as new ones arrive. */
export function memoryRateStore(now: () => number = Date.now): RateStore & { size(): number } {
	const counts = new Map<string, { count: number; expiresAt: number }>();
	return {
		async increment(key, expiresAt) {
			const seconds = now() / 1000;
			if (!counts.has(key)) {
				for (const [k, v] of counts) if (v.expiresAt <= seconds) counts.delete(k);
			}
			const entry = counts.get(key) ?? { count: 0, expiresAt };
			entry.count++;
			counts.set(key, entry);
			return entry.count;
		},
		size: () => counts.size
	};
}
