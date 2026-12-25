import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { describe, expect, it, vi } from 'vitest';
import { checkRateLimits, globalKey, ipKey, memoryRateStore, type RateSettings, type RateStore } from './rateLimit.ts';
import { dynamoRateStore, RATE_STORE_DEADLINE_ERROR } from './rateStore.dynamo.ts';

const settings: RateSettings = {
	rateKeySalt: 'test-salt-0123456789abcdef',
	rateIpMax: 3,
	rateIpWindowSeconds: 3600,
	rateGlobalDailyMax: 5
};

/** 2026-03-10T10:20:00Z: twenty minutes into an hour window. */
const NOW = Date.UTC(2026, 2, 10, 10, 20, 0);

function check(store: RateStore, bucket = 'v4:198.51.100.7', now = NOW, onStoreError = vi.fn()) {
	return checkRateLimits({ store, settings, bucket, now, onStoreError });
}

describe('keys', () => {
	it('the address key holds an HMAC and the window start, never the address', () => {
		const key = ipKey('v4:198.51.100.7', settings.rateKeySalt, 1_773_136_800);
		expect(key).toMatch(/^ip#[0-9a-f]{32}#1773136800$/);
		expect(key).not.toContain('198.51');
		expect(key).not.toBe(ipKey('v4:198.51.100.7', 'another-salt-0123456789', 1_773_136_800));
	});

	it('the global key is the UTC day', () => {
		expect(globalKey(Date.UTC(2026, 2, 10, 23, 59, 59) / 1000)).toBe('global#2026-03-10');
		expect(globalKey(Date.UTC(2026, 2, 11, 0, 0, 0) / 1000)).toBe('global#2026-03-11');
	});
});

describe('checkRateLimits', () => {
	it('allows up to the per-address limit, then refuses with the time left in the window', async () => {
		const store = memoryRateStore(() => NOW);
		for (let i = 0; i < settings.rateIpMax; i++) expect(await check(store)).toEqual({ outcome: 'allowed' });
		expect(await check(store)).toEqual({ outcome: 'ip_limited', retryAfter: 40 * 60 });
	});

	it('counts each address on its own and starts again in the next window', async () => {
		const store = memoryRateStore(() => NOW);
		for (let i = 0; i < settings.rateIpMax; i++) await check(store);
		expect((await check(store)).outcome).toBe('ip_limited');
		expect((await check(store, 'v4:203.0.113.5')).outcome).toBe('allowed');
		expect((await check(store, 'v4:198.51.100.7', NOW + 40 * 60 * 1000)).outcome).toBe('allowed');
	});

	it('does not count a refused address against the daily cap', async () => {
		const increment = vi.fn(async (key: string) => (key.startsWith('ip#') ? 99 : 1));
		expect((await check({ increment })).outcome).toBe('ip_limited');
		expect(increment).toHaveBeenCalledTimes(1);
	});

	it('refuses everyone once the daily cap is reached, until the next UTC day', async () => {
		const store = memoryRateStore(() => NOW);
		for (let i = 0; i < settings.rateGlobalDailyMax; i++) {
			expect((await check(store, `v4:203.0.113.${i}`)).outcome).toBe('allowed');
		}
		expect(await check(store, 'v4:203.0.113.200')).toEqual({ outcome: 'global_cap', retryAfter: 13 * 3600 + 40 * 60 });
		const tomorrow = Date.UTC(2026, 2, 11, 0, 0, 1);
		expect((await check(store, 'v4:203.0.113.200', tomorrow)).outcome).toBe('allowed');
	});

	it('sets expiries just past the window and a day past the day', async () => {
		const increment = vi.fn(async (_key: string, _expiresAt: number) => 1);
		await check({ increment });
		const windowStart = Date.UTC(2026, 2, 10, 10, 0, 0) / 1000;
		expect(increment.mock.calls[0]).toEqual([ipKey('v4:198.51.100.7', settings.rateKeySalt, windowStart), windowStart + 3600 + 60]);
		expect(increment.mock.calls[1]).toEqual(['global#2026-03-10', Date.UTC(2026, 2, 12) / 1000]);
	});

	it('fails open when the store throws, and reports each failure', async () => {
		const onStoreError = vi.fn();
		const error = Object.assign(new Error('boom'), { name: 'ProvisionedThroughputExceededException' });
		const store: RateStore = { increment: vi.fn().mockRejectedValue(error) };
		expect(await check(store, 'v4:198.51.100.7', NOW, onStoreError)).toEqual({ outcome: 'allowed' });
		expect(onStoreError.mock.calls).toEqual([
			['ip', error],
			['global', error]
		]);
	});

	it('still applies the daily cap when only the address count failed', async () => {
		const onStoreError = vi.fn();
		const store: RateStore = {
			increment: vi.fn(async (key: string) => {
				if (key.startsWith('ip#')) throw new Error('boom');
				return settings.rateGlobalDailyMax + 1;
			})
		};
		expect((await check(store, 'v4:198.51.100.7', NOW, onStoreError)).outcome).toBe('global_cap');
		expect(onStoreError).toHaveBeenCalledTimes(1);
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
