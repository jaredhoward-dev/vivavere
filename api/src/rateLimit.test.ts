import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { describe, expect, it, vi } from 'vitest';
import { hashBucket } from './clientAddress.ts';
import {
	checkRateLimits,
	FALLBACK_MAX_PER_HOUR,
	fallbackFloor,
	globalKey,
	ipDayKey,
	ipKey,
	memoryRateStore,
	recipientKey,
	recipientMailbox,
	type FallbackFloor,
	type RateStage,
	type RateSettings,
	type RateStore
} from './rateLimit.ts';
import { dynamoRateStore, RATE_STORE_DEADLINE_ERROR } from './rateStore.dynamo.ts';

const settings: RateSettings = {
	rateKeySalt: 'test-salt-0123456789abcdef',
	rateIpMax: 3,
	rateIpWindowSeconds: 3600,
	rateIpDailyMax: 6,
	rateGlobalDailyMax: 8,
	rateEmailDailyMax: 2
};

/** 2026-03-10T10:20:00Z: twenty minutes into an hour window. */
const NOW = Date.UTC(2026, 2, 10, 10, 20, 0);
const HOUR = 3_600_000;
/** Seconds from NOW to the next UTC midnight. */
const TO_MIDNIGHT = 13 * 3600 + 40 * 60;

const ALLOWED = { outcome: 'allowed', confirmation: 'send' };

interface CheckOptions {
	bucket?: string;
	recipient?: string | null;
	now?: number;
	onStoreError?: (stage: RateStage, error: unknown) => void;
	fallback?: FallbackFloor;
	settings?: RateSettings;
}

/** Each call is a different recipient unless one is named, so only the limit under test is in play. */
let recipients = 0;
function check(store: RateStore, options: CheckOptions = {}) {
	return checkRateLimits({
		store,
		settings: options.settings ?? settings,
		bucket: options.bucket ?? 'v4:198.51.100.7',
		recipient: options.recipient === undefined ? `visitor${recipients++}@example.org` : options.recipient,
		now: options.now ?? NOW,
		fallback: options.fallback ?? fallbackFloor(),
		onStoreError: options.onStoreError ?? vi.fn()
	});
}

/** A store whose counts are chosen per key prefix; a missing prefix counts 1, an Error is thrown. */
function scripted(counts: Partial<Record<'ip' | 'ipday' | 'global' | 'to', number | Error>>) {
	const calls: [string, number][] = [];
	const store: RateStore = {
		async increment(key, expiresAt) {
			calls.push([key, expiresAt]);
			const value = counts[key.split('#')[0] as keyof typeof counts] ?? 1;
			if (value instanceof Error) throw value;
			return value;
		}
	};
	return { store, calls, prefixes: () => calls.map(([key]) => key.split('#')[0]) };
}

describe('keys', () => {
	it('the address keys hold an HMAC and the window, never the address', () => {
		const hourly = ipKey('v4:198.51.100.7', settings.rateKeySalt, 1_773_136_800);
		expect(hourly).toMatch(/^ip#[0-9a-f]{32}#1773136800$/);
		expect(hourly).not.toContain('198.51');
		expect(hourly).not.toBe(ipKey('v4:198.51.100.7', 'another-salt-0123456789', 1_773_136_800));

		const daily = ipDayKey('v4:198.51.100.7', settings.rateKeySalt, NOW / 1000);
		expect(daily).toBe(`ipday#${hashBucket('v4:198.51.100.7', settings.rateKeySalt)}#2026-03-10`);
		expect(daily).not.toContain('198.51');
	});

	it('the global key is the UTC day', () => {
		expect(globalKey(Date.UTC(2026, 2, 10, 23, 59, 59) / 1000)).toBe('global#2026-03-10');
		expect(globalKey(Date.UTC(2026, 2, 11, 0, 0, 0) / 1000)).toBe('global#2026-03-11');
	});

	it('the recipient key is an HMAC of the trimmed, lower-cased address and the UTC day', () => {
		expect(recipientMailbox('  Ada+One@Example.ORG ')).toBe('ada@example.org');
		expect(recipientMailbox('V.Ictim+x@GoogleMail.com')).toBe('victim@gmail.com');
		const key = recipientKey('ada@example.org', settings.rateKeySalt, NOW / 1000);
		expect(key).toBe(`to#${hashBucket('ada@example.org', settings.rateKeySalt)}#2026-03-10`);
		expect(key).toMatch(/^to#[0-9a-f]{32}#2026-03-10$/);
		expect(key).not.toContain('ada');
		expect(key).not.toContain('example');
		expect(recipientKey('  Ada@Example.ORG ', settings.rateKeySalt, NOW / 1000)).toBe(key);
		expect(recipientKey('eve@example.org', settings.rateKeySalt, NOW / 1000)).not.toBe(key);
		expect(recipientKey('ada@example.org', 'another-salt-0123456789', NOW / 1000)).not.toBe(key);
		expect(recipientKey('ada@example.org', settings.rateKeySalt, NOW / 1000 + 86_400)).not.toBe(key);
	});

	const keyOf = (email: string) => recipientKey(email, settings.rateKeySalt, NOW / 1000);

	it('the recipient key ignores a plus tag, at any domain', () => {
		expect(keyOf('ada+one@example.org')).toBe(keyOf('ada@example.org'));
		expect(keyOf('Ada+two+three@Example.org')).toBe(keyOf('ada@example.org'));
		expect(keyOf('victim+1@gmail.com')).toBe(keyOf('victim@gmail.com'));
		// Only a tag is dropped: another name is another mailbox.
		expect(keyOf('adam@example.org')).not.toBe(keyOf('ada@example.org'));
		expect(keyOf('ada@example.net')).not.toBe(keyOf('ada@example.org'));
		// A local part that is nothing but a tag is left as typed.
		expect(keyOf('+tag@example.org')).not.toBe(keyOf('+other@example.org'));
	});

	it('the recipient key counts every spelling of one Gmail inbox together', () => {
		const key = keyOf('victim@gmail.com');
		for (const spelling of [
			'v.ictim@gmail.com',
			'v.i.c.t.i.m@gmail.com',
			'victim@googlemail.com',
			'V.Ictim+news@GoogleMail.com',
			' vic.tim+a.b@gmail.com '
		]) {
			expect(keyOf(spelling), spelling).toBe(key);
		}
		expect(keyOf('victims@gmail.com')).not.toBe(key);
	});

	it('the recipient key keeps dots that are part of the name everywhere but Gmail', () => {
		expect(keyOf('a.da@example.org')).not.toBe(keyOf('ada@example.org'));
		expect(keyOf('victim@gmail.com.example')).not.toBe(keyOf('victim@gmail.com'));
		expect(keyOf('v.ictim@gmail.com.example')).not.toBe(keyOf('victim@gmail.com.example'));
	});
});

describe('checkRateLimits: per address', () => {
	it('allows up to the hourly limit, then refuses with the time left in the window', async () => {
		const store = memoryRateStore(() => NOW);
		for (let i = 0; i < settings.rateIpMax; i++) expect(await check(store)).toEqual(ALLOWED);
		expect(await check(store)).toEqual({ outcome: 'ip_limited', window: 'hour', retryAfter: 40 * 60 });
	});

	it('counts each address on its own and starts again in the next window', async () => {
		const store = memoryRateStore(() => NOW);
		for (let i = 0; i < settings.rateIpMax; i++) await check(store);
		expect((await check(store)).outcome).toBe('ip_limited');
		expect((await check(store, { bucket: 'v4:203.0.113.5' })).outcome).toBe('allowed');
		expect((await check(store, { now: NOW + 40 * 60 * 1000 })).outcome).toBe('allowed');
	});

	it('refuses past the daily ceiling, until UTC midnight, even at a polite hourly rate', async () => {
		const store = memoryRateStore(() => NOW);
		// Three an hour, two hours running: six, the day's allowance.
		for (const hour of [0, 1]) {
			for (let i = 0; i < 3; i++) expect((await check(store, { now: NOW + hour * HOUR })).outcome).toBe('allowed');
		}
		const later = NOW + 2 * HOUR;
		expect(await check(store, { now: later })).toEqual({ outcome: 'ip_limited', window: 'day', retryAfter: TO_MIDNIGHT - 2 * 3600 });
		// Another address is untouched, and so is this one tomorrow.
		expect((await check(store, { now: later, bucket: 'v4:203.0.113.5' })).outcome).toBe('allowed');
		expect((await check(store, { now: Date.UTC(2026, 2, 11, 0, 0, 1) })).outcome).toBe('allowed');
	});

	it('one address cannot use up the global cap: its daily ceiling stops it first', async () => {
		const store = memoryRateStore(() => NOW);
		let allowed = 0;
		for (let hour = 0; hour < 10; hour++) {
			for (let i = 0; i < 5; i++) {
				if ((await check(store, { now: NOW + hour * HOUR })).outcome === 'allowed') allowed++;
			}
		}
		// Fewer than the ceiling, in fact: the hourly and daily counts go up
		// together, so the tries the hourly limit refused used up the day too.
		expect(allowed).toBe(4);
		expect(allowed).toBeLessThanOrEqual(settings.rateIpDailyMax);
		expect(allowed).toBeLessThan(settings.rateGlobalDailyMax);
		// Everyone else still gets through.
		expect((await check(store, { now: NOW + 9 * HOUR, bucket: 'v4:203.0.113.5' })).outcome).toBe('allowed');
	});

	it('counts a request the hourly limit refused toward the day as well (accepted, see rateLimit.ts)', async () => {
		const { store, prefixes } = scripted({ ip: 99 });
		expect((await check(store)).outcome).toBe('ip_limited');
		expect(prefixes()).toContain('ipday');
	});

	it('reports the hourly limit when both are passed (the shorter wait)', async () => {
		const { store } = scripted({ ip: 99, ipday: 99 });
		expect(await check(store)).toMatchObject({ outcome: 'ip_limited', window: 'hour' });
	});

	it('does not count a refused address against the global cap or the recipient', async () => {
		for (const counts of [{ ip: 99 }, { ipday: 99 }]) {
			const { store, prefixes } = scripted(counts);
			expect((await check(store)).outcome).toBe('ip_limited');
			expect(prefixes()).toEqual(['ip', 'ipday']);
		}
	});
});

describe('checkRateLimits: everyone', () => {
	it('refuses everyone once the daily cap is reached, until the next UTC day', async () => {
		const store = memoryRateStore(() => NOW);
		for (let i = 0; i < settings.rateGlobalDailyMax; i++) {
			expect((await check(store, { bucket: `v4:203.0.113.${i}` })).outcome).toBe('allowed');
		}
		expect(await check(store, { bucket: 'v4:203.0.113.200' })).toEqual({ outcome: 'global_cap', retryAfter: TO_MIDNIGHT });
		expect((await check(store, { bucket: 'v4:203.0.113.200', now: Date.UTC(2026, 2, 11, 0, 0, 1) })).outcome).toBe('allowed');
	});

	it('refuses at the cap whatever the recipient count says', async () => {
		const { store } = scripted({ global: 99, to: 99 });
		expect((await check(store)).outcome).toBe('global_cap');
	});
});

describe('checkRateLimits: per recipient', () => {
	it('lets the daily number of confirmations go to one address, then says to skip', async () => {
		const store = memoryRateStore(() => NOW);
		const to = (bucket: string, now = NOW) => check(store, { recipient: 'victim@example.net', bucket, now });
		expect(await to('v4:203.0.113.1')).toEqual({ outcome: 'allowed', confirmation: 'send' });
		expect(await to('v4:203.0.113.2')).toEqual({ outcome: 'allowed', confirmation: 'send' });
		// Still allowed (the owner is told), from any address; only the confirmation is held back.
		expect(await to('v4:203.0.113.3')).toEqual({ outcome: 'allowed', confirmation: 'skip' });
		expect(await to('v4:203.0.113.1')).toEqual({ outcome: 'allowed', confirmation: 'skip' });
		// Case and spaces do not make a new recipient.
		expect(await check(store, { recipient: ' VICTIM@example.NET ', bucket: 'v4:203.0.113.4' })).toEqual({ outcome: 'allowed', confirmation: 'skip' });
		// Another recipient is untouched, and so is this one tomorrow.
		expect(await check(store, { recipient: 'other@example.net', bucket: 'v4:203.0.113.5' })).toEqual(ALLOWED);
		expect(await to('v4:203.0.113.1', Date.UTC(2026, 2, 11, 0, 0, 1))).toEqual(ALLOWED);
	});

	it('keeps no count when there is nowhere to send a confirmation', async () => {
		const { store, prefixes } = scripted({});
		expect(await check(store, { recipient: null })).toEqual(ALLOWED);
		expect(prefixes()).toEqual(['ip', 'ipday', 'global']);
	});
});

describe('checkRateLimits: the counting itself', () => {
	it('makes two round trips of two counts each, with the right keys and expiries', async () => {
		const order: string[] = [];
		const store: RateStore = {
			async increment(key) {
				order.push(`start ${key.split('#')[0]}`);
				await new Promise((done) => setTimeout(done, 5));
				order.push(`end ${key.split('#')[0]}`);
				return 1;
			}
		};
		await check(store);
		// Each pair starts together; the second pair waits for the first.
		expect(order).toEqual(['start ip', 'start ipday', 'end ip', 'end ipday', 'start global', 'start to', 'end global', 'end to']);

		const { store: recording, calls } = scripted({});
		await check(recording, { recipient: 'ada@example.org' });
		const windowStart = Date.UTC(2026, 2, 10, 10, 0, 0) / 1000;
		const dayExpiry = Date.UTC(2026, 2, 12) / 1000;
		expect(calls).toEqual([
			[ipKey('v4:198.51.100.7', settings.rateKeySalt, windowStart), windowStart + 3600 + 60],
			[ipDayKey('v4:198.51.100.7', settings.rateKeySalt, NOW / 1000), dayExpiry],
			['global#2026-03-10', dayExpiry],
			[recipientKey('ada@example.org', settings.rateKeySalt, NOW / 1000), dayExpiry]
		]);
	});
});

describe('checkRateLimits: when the store fails', () => {
	const error = Object.assign(new Error('boom'), { name: 'ProvisionedThroughputExceededException' });

	it('fails open, reports each failed count, and draws once on the fallback allowance', async () => {
		const onStoreError = vi.fn();
		const fallback = { take: vi.fn(() => true) };
		const { store } = scripted({ ip: error, ipday: error, global: error, to: error });
		expect(await check(store, { onStoreError, fallback })).toEqual(ALLOWED);
		expect(onStoreError.mock.calls).toEqual([
			['ip', error],
			['ip_day', error],
			['global', error],
			['recipient', error]
		]);
		expect(fallback.take.mock.calls).toEqual([[NOW]]);
	});

	it('never touches the fallback allowance while the store answers', async () => {
		const fallback = { take: vi.fn(() => false) };
		const store = memoryRateStore(() => NOW);
		for (let i = 0; i < 3; i++) expect((await check(store, { fallback })).outcome).toBe('allowed');
		expect((await check(store, { fallback })).outcome).toBe('ip_limited');
		expect(fallback.take).not.toHaveBeenCalled();
	});

	it('blocks once the allowance is used up, and lets requests through again as the hour rolls on', async () => {
		const fallback = fallbackFloor();
		const { store } = scripted({ ip: error, ipday: error, global: error, to: error });
		for (let i = 0; i < FALLBACK_MAX_PER_HOUR; i++) {
			expect((await check(store, { fallback, now: NOW + i * 60_000 })).outcome, String(i)).toBe('allowed');
		}
		expect(await check(store, { fallback, now: NOW + 20 * 60_000 })).toEqual({ outcome: 'store_blocked' });
		expect(await check(store, { fallback, now: NOW + 59 * 60_000 })).toEqual({ outcome: 'store_blocked' });
		// An hour after the first was let through, its place is free again: one, not twenty.
		expect((await check(store, { fallback, now: NOW + HOUR })).outcome).toBe('allowed');
		expect((await check(store, { fallback, now: NOW + HOUR + 1 })).outcome).toBe('store_blocked');
	});

	it('draws on the allowance when any one count failed', async () => {
		for (const failing of ['ip', 'ipday', 'global', 'to'] as const) {
			const fallback = { take: vi.fn(() => false) };
			const { store } = scripted({ [failing]: error });
			expect(await check(store, { fallback }), failing).toEqual({ outcome: 'store_blocked' });
			expect(fallback.take).toHaveBeenCalledTimes(1);
		}
	});

	it('still applies every limit whose count did answer, without drawing on the allowance', async () => {
		const fallback = { take: vi.fn(() => true) };
		expect((await check(scripted({ ip: error, ipday: 99 }).store, { fallback })).outcome).toBe('ip_limited');
		expect((await check(scripted({ ipday: error, ip: 99 }).store, { fallback })).outcome).toBe('ip_limited');
		expect((await check(scripted({ ip: error, global: 99 }).store, { fallback })).outcome).toBe('global_cap');
		expect(fallback.take).not.toHaveBeenCalled();
		expect(await check(scripted({ ip: error, to: 99 }).store, { fallback })).toEqual({ outcome: 'allowed', confirmation: 'skip' });
		// The recipient's count failed: the confirmation goes, under the allowance.
		expect(await check(scripted({ to: error }).store, { fallback })).toEqual(ALLOWED);
	});

	it('the allowance is twenty an hour', () => {
		expect(FALLBACK_MAX_PER_HOUR).toBe(20);
		const floor = fallbackFloor(2, 1000);
		expect([floor.take(0), floor.take(10), floor.take(20), floor.take(999), floor.take(1000), floor.take(1005), floor.take(1010)]).toEqual([
			true,
			true,
			false,
			false,
			true,
			false,
			true
		]);
	});
});

describe('memoryRateStore', () => {
	it('counts up per key and forgets expired keys', async () => {
		let now = 1_000_000;
		const store = memoryRateStore(() => now);
		expect(await store.increment('a', 1010)).toBe(1);
		expect(await store.increment('a', 1010)).toBe(2);
		expect(await store.increment('b', 2000)).toBe(1);
		expect(store.size()).toBe(2);
		now = 1_500_000;
		expect(await store.increment('c', 3000)).toBe(1);
		expect(store.size()).toBe(2);
		expect(await store.increment('a', 3000)).toBe(1);
	});
});

describe('dynamoRateStore', () => {
	it('adds one atomically, sets the expiry only once and returns the new count', async () => {
		const dynamo = mockClient(DynamoDBClient);
		dynamo.on(UpdateItemCommand).resolves({ Attributes: { count: { N: '4' } } });
		const store = dynamoRateStore({ client: new DynamoDBClient({ region: 'us-east-1' }), table: 'rate-table' });

		expect(await store.increment('ip#abc#100', 3760)).toBe(4);

		const calls = dynamo.commandCalls(UpdateItemCommand);
		expect(calls).toHaveLength(1);
		expect(calls[0].args[0].input).toEqual({
			TableName: 'rate-table',
			Key: { pk: { S: 'ip#abc#100' } },
			UpdateExpression: 'SET #expiresAt = if_not_exists(#expiresAt, :expiresAt) ADD #count :one',
			ExpressionAttributeNames: { '#count': 'count', '#expiresAt': 'expiresAt' },
			ExpressionAttributeValues: { ':one': { N: '1' }, ':expiresAt': { N: '3760' } },
			ReturnValues: 'UPDATED_NEW'
		});
		dynamo.restore();
	});

	it('throws when DynamoDB does, when the count is missing, and at its deadline', async () => {
		const dynamo = mockClient(DynamoDBClient);
		const client = new DynamoDBClient({ region: 'us-east-1' });

		dynamo.on(UpdateItemCommand).rejects(Object.assign(new Error('throttled'), { name: 'ThrottlingException' }));
		await expect(dynamoRateStore({ client, table: 't' }).increment('k', 1)).rejects.toMatchObject({ name: 'ThrottlingException' });

		dynamo.on(UpdateItemCommand).resolves({});
		await expect(dynamoRateStore({ client, table: 't' }).increment('k', 1)).rejects.toMatchObject({ name: 'RateStoreBadAnswer' });

		dynamo.on(UpdateItemCommand).callsFake(() => new Promise(() => undefined));
		await expect(dynamoRateStore({ client, table: 't', deadlineMs: 20 }).increment('k', 1)).rejects.toMatchObject({
			name: RATE_STORE_DEADLINE_ERROR
		});
		dynamo.restore();
	});
});
