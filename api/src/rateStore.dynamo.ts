// The shared counters, in DynamoDB (table: infra/). Partition key `pk`
// (string), TTL attribute `expiresAt` (epoch seconds), a `count` number.
// The function's role needs only `dynamodb:UpdateItem` on the table.

import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { withDeadline } from './deadline.ts';
import type { RateStore } from './rateLimit.ts';

/**
 * The client's bounds. The count happens before every send, so a stalled
 * table must cost a visitor a moment, not the request: two attempts, each cut
 * off after 0.6 s (0.3 s to connect). Without `throwOnRequestTimeout` the
 * handler only warns when a request runs past `requestTimeout`.
 */
export const DYNAMO_CLIENT_OPTIONS = {
	maxAttempts: 2,
	requestHandler: { connectionTimeout: 300, requestTimeout: 600, throwOnRequestTimeout: true }
} as const;

/**
 * One count may take this long, retries and backoff included, before the limit
 * fails open. Counts that do not depend on each other run at the same time, so
 * a request waits two of these at most, not four (rateLimit.ts).
 */
export const RATE_STORE_DEADLINE_MS = 750;

/** The error's name when a count is stopped at RATE_STORE_DEADLINE_MS. */
export const RATE_STORE_DEADLINE_ERROR = 'RateStoreDeadlineExceeded';

export function dynamoClient(): DynamoDBClient {
	return new DynamoDBClient({
		...DYNAMO_CLIENT_OPTIONS,
		requestHandler: { ...DYNAMO_CLIENT_OPTIONS.requestHandler }
	});
}

/**
 * One UpdateItem per count: `ADD` creates the item at 1 or adds one to it in
 * a single atomic step, so two instances counting at once never lose a count.
 * `if_not_exists` leaves the expiry where the first count of the window put
 * it. `count` is a reserved word in DynamoDB expressions, hence the alias.
 */
export function dynamoRateStore(options: {
	client: Pick<DynamoDBClient, 'send'>;
	table: string;
	deadlineMs?: number;
}): RateStore {
	return {
		async increment(key, expiresAt) {
			const command = new UpdateItemCommand({
				TableName: options.table,
				Key: { pk: { S: key } },
				UpdateExpression: 'SET #expiresAt = if_not_exists(#expiresAt, :expiresAt) ADD #count :one',
				ExpressionAttributeNames: { '#count': 'count', '#expiresAt': 'expiresAt' },
				ExpressionAttributeValues: { ':one': { N: '1' }, ':expiresAt': { N: String(expiresAt) } },
				ReturnValues: 'UPDATED_NEW'
			});
			const result = await withDeadline(
				RATE_STORE_DEADLINE_ERROR,
				options.deadlineMs ?? RATE_STORE_DEADLINE_MS,
				(abortSignal) => options.client.send(command, { abortSignal })
			);
			const count = Number(result.Attributes?.count?.N);
			// An answer without the count is as good as no answer: the caller fails open and logs it.
			if (!Number.isFinite(count)) {
				throw Object.assign(new Error('the count is missing from the answer'), { name: 'RateStoreBadAnswer' });
			}
			return count;
		}
	};
}
