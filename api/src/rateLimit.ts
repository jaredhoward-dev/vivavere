// The limits on the form, and the counting behind them.
//
//   per address, hourly  RATE_IP_MAX requests per RATE_IP_WINDOW_SECONDS, so
//                        one visitor (or one script) cannot flood the inbox
//   per address, daily   RATE_IP_DAILY_MAX per UTC day, so one address at the
//                        hourly rate cannot use up the whole daily cap alone
//                        and switch the form off for everyone else
//   everyone             RATE_GLOBAL_DAILY_MAX per UTC day, so a flood from
//                        many addresses cannot run through the account's
//                        sending quota
//   per recipient        RATE_EMAIL_DAILY_MAX confirmations to one inbox per
//                        UTC day, so the form cannot be aimed at a third
//                        party's inbox. Spellings of one inbox (a `+tag`,
//                        Gmail's dots) count together. Past it the owner
//                        still gets the request; only the confirmation is
//                        left out.
//
// All are fixed windows counted in a store every instance of the function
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
	rateIpDailyMax: number;
	rateGlobalDailyMax: number;
	rateEmailDailyMax: number;
}

export type RateDecision =
	/** `confirmation: 'skip'`: this recipient has had its confirmations for today. */
	| { outcome: 'allowed'; confirmation: 'send' | 'skip' }
	/** `retryAfter`: seconds until the window that refused the request ends. */
	| { outcome: 'ip_limited'; window: 'hour' | 'day'; retryAfter: number }
	| { outcome: 'global_cap'; retryAfter: number }
	/** The store is failing and this instance has used its fallback allowance. */
	| { outcome: 'store_blocked' };

/** Which counter a store error came from. */
export type RateStage = 'ip' | 'ip_day' | 'global' | 'recipient';

const DAY_SECONDS = 86_400;

/** `2026-01-31` for the UTC day `nowSeconds` falls in. */
function utcDay(nowSeconds: number): string {
	return new Date(nowSeconds * 1000).toISOString().slice(0, 10);
}

/** Key for one address bucket in one hourly window. Holds an HMAC, never the address. */
export function ipKey(bucket: string, salt: string, windowStart: number): string {
	return `ip#${hashBucket(bucket, salt)}#${windowStart}`;
}

/** Key for one address bucket in one UTC day. */
export function ipDayKey(bucket: string, salt: string, nowSeconds: number): string {
	return `ipday#${hashBucket(bucket, salt)}#${utcDay(nowSeconds)}`;
}

/** Key for one UTC day, e.g. `global#2026-01-31`. */
export function globalKey(nowSeconds: number): string {
	return `global#${utcDay(nowSeconds)}`;
}

/** Domains that deliver to Gmail inboxes, where dots in the name mean nothing. */
const GMAIL_DOMAINS: readonly string[] = ['gmail.com', 'googlemail.com'];

/**
 * The inbox an address reaches, as far as can be told from its spelling, so
 * the cap counts one inbox once however the address is written. Used for the
 * count alone: mail goes to the address as typed.
 *
 *   - trimmed and lower-cased: `Ada@Example.org` is `ada@example.org`
 *   - a `+tag` is dropped, at every domain: `ada+one@` and `ada+two@` reach
 *     `ada@` at the mail services that support tags, which is most of them
 *   - at Gmail, dots in the name are dropped and `googlemail.com` is
 *     `gmail.com`: `a.da@googlemail.com` is `ada@gmail.com`
 *
 * At a service where `+` is an ordinary character, two people whose
 * addresses differ only after it share one count. The cost is a confirmation
 * left out; the owner still gets both requests.
 */
export function recipientMailbox(email: string): string {
	const address = email.trim().toLowerCase();
	const at = address.lastIndexOf('@');
	if (at <= 0) return address;
	let local = address.slice(0, at);
	let domain = address.slice(at + 1);
	const plus = local.indexOf('+');
	if (plus > 0) local = local.slice(0, plus);
	if (GMAIL_DOMAINS.includes(domain)) {
		local = local.replaceAll('.', '');
		domain = GMAIL_DOMAINS[0];
	}
	return `${local}@${domain}`;
}

/**
 * Key for one recipient in one UTC day: an HMAC of the inbox the address
 * reaches (recipientMailbox), so the table never holds an address.
 */
export function recipientKey(email: string, salt: string, nowSeconds: number): string {
	return `to#${hashBucket(recipientMailbox(email), salt)}#${utcDay(nowSeconds)}`;
}

/**
 * How many requests one instance lets through per rolling hour while the
 * shared store is failing. Why 20: a coaching practice's form sees a handful
 * of real requests on a busy day, so 20 in an hour is far more than real
 * visitors need during an outage, while it holds one instance to 40 emails
 * an hour (two per request) instead of as many as it can send.
 */
export const FALLBACK_MAX_PER_HOUR = 20;

const HOUR_MS = 3_600_000;

/** The allowance a request draws on when the store could not count it. */
export interface FallbackFloor {
	/** Takes one from the allowance; false when it is used up. `now` is epoch milliseconds. */
	take(now: number): boolean;
}

/**
 * A rolling-hour allowance kept in this instance's memory. It is consulted
 * ONLY for a request the store failed to count, so it costs a healthy system
 * nothing and bounds a broken one.
 */
export function fallbackFloor(max: number = FALLBACK_MAX_PER_HOUR, windowMs: number = HOUR_MS): FallbackFloor {
	let taken: number[] = [];
	return {
		take(now) {
			taken = taken.filter((at) => now - at < windowMs);
			if (taken.length >= max) return false;
			taken.push(now);
			return true;
		}
	};
}

/**
 * Counts this request and says whether it may go on. The request is counted
 * before anything is sent, so a send that fails still used its turn, and two
 * requests racing each other can never both take the last one.
 *
 * The counting is two round trips, each a pair of counters updated at once
 * (the time budget is in mailer.ses.ts):
 *
 *   1. the address's hourly and daily counts. Over either: `ip_limited`.
 *   2. the global count and the recipient's count. Only a request that passed
 *      step 1 reaches these, so a refused address never uses up the cap.
 *
 * Counting a pair at once means a counter can be raised for a request its
 * partner then refuses. Both cases are harmless and accepted, not avoided:
 * a request refused by the hourly limit still counts toward the same
 * address's daily ceiling (as refused requests already count toward the
 * hourly one: hammering the form only extends the wait), and on a day the
 * global cap refuses a request the recipient's count for that same day goes
 * up although nothing was sent to it (both reset at the same UTC midnight,
 * and until then the form sends to nobody).
 *
 * `onStoreError` hears of each count that threw or ran out of time. That
 * count then FAILS OPEN: it is treated as under its limit. A booking request
 * is the one thing this site exists to receive, and a table that is throttled
 * or briefly unreachable must not turn every visitor away; failing closed
 * would also hand anyone who can make the table throttle a way to switch the
 * form off. What bounds a request the store could not count is `fallback`,
 * this instance's own allowance of FALLBACK_MAX_PER_HOUR an hour; past it the
 * answer is `store_blocked`. That bound is per instance: Lambda may run
 * several, and nothing here caps how many unless the function is given
 * reserved concurrency (infra/). The account's SES sending quota is the last
 * line, and an alarm on `inquiry.rate_store_error` tells the owner to look.
 */
export async function checkRateLimits(options: {
	store: RateStore;
	settings: RateSettings;
	/** From rateBucket(): the address (or its /64), or the shared bucket. */
	bucket: string;
	/** Where the confirmation would go, or null when none can be sent. */
	recipient: string | null;
	/** Epoch milliseconds. */
	now: number;
	fallback: FallbackFloor;
	onStoreError: (stage: RateStage, error: unknown) => void;
}): Promise<RateDecision> {
	const { store, settings, bucket, recipient, fallback, onStoreError } = options;
	const nowSeconds = Math.floor(options.now / 1000);
	let storeFailed = false;

	/** The count, or null when the store could not give one. Never rejects. */
	const count = async (stage: RateStage, key: string, expiresAt: number): Promise<number | null> => {
		try {
			return await store.increment(key, expiresAt);
		} catch (error) {
			storeFailed = true;
			onStoreError(stage, error);
			return null;
		}
	};

	const window = settings.rateIpWindowSeconds;
	const windowStart = Math.floor(nowSeconds / window) * window;
	const windowEnd = windowStart + window;
	const dayEnd = (Math.floor(nowSeconds / DAY_SECONDS) + 1) * DAY_SECONDS;
	// Daily keys are kept a day past their own, so yesterday's totals can still be read.
	const dayExpiry = dayEnd + DAY_SECONDS;
	const untilMidnight = Math.max(1, dayEnd - nowSeconds);

	const [hourly, daily] = await Promise.all([
		// Kept a minute past the window so a clock a little behind still finds it.
		count('ip', ipKey(bucket, settings.rateKeySalt, windowStart), windowEnd + 60),
		count('ip_day', ipDayKey(bucket, settings.rateKeySalt, nowSeconds), dayExpiry)
	]);
	if (hourly !== null && hourly > settings.rateIpMax) {
		return { outcome: 'ip_limited', window: 'hour', retryAfter: Math.max(1, windowEnd - nowSeconds) };
	}
	if (daily !== null && daily > settings.rateIpDailyMax) {
		return { outcome: 'ip_limited', window: 'day', retryAfter: untilMidnight };
	}

	const [global, toRecipient] = await Promise.all([
		count('global', globalKey(nowSeconds), dayExpiry),
		recipient === null
			? null
			: count('recipient', recipientKey(recipient, settings.rateKeySalt, nowSeconds), dayExpiry)
	]);
	if (global !== null && global > settings.rateGlobalDailyMax) {
		return { outcome: 'global_cap', retryAfter: untilMidnight };
	}

	// One draw on the allowance per request, however many of its counts failed.
	if (storeFailed && !fallback.take(options.now)) return { outcome: 'store_blocked' };

	const overRecipientCap = toRecipient !== null && toRecipient > settings.rateEmailDailyMax;
	return { outcome: 'allowed', confirmation: overRecipientCap ? 'skip' : 'send' };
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
