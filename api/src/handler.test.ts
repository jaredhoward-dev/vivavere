// The deployed wiring (handler.ts): the real SES and DynamoDB clients, with
// the SDK's send mocked, so what is asserted here is what AWS would be asked.

import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashBucket, VIEWER_ADDRESS_HEADER } from './clientAddress.ts';
import { handler } from './handler.ts';
import { makeEvent, postInquiry, spyOnLogs, testEnv, VISITOR } from './testSupport.ts';

const ses = mockClient(SESv2Client);
const dynamo = mockClient(DynamoDBClient);
let logs: ReturnType<typeof spyOnLogs>;

const NOW = Date.UTC(2026, 2, 10, 10, 20, 0);

beforeEach(() => {
	ses.reset();
	dynamo.reset();
	ses.on(SendEmailCommand).resolves({ MessageId: 'message-1' });
	dynamo.on(UpdateItemCommand).resolves({ Attributes: { count: { N: '1' } } });
	for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value ?? '');
	vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
	logs = spyOnLogs();
});

afterEach(() => {
	logs.expectClean();
	logs.restore();
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** DynamoDB answering each counter (by key prefix) with its own count; 1 unless given. */
function counts(byPrefix: Partial<Record<'ip' | 'ipday' | 'global' | 'to', number>>) {
	// async, as the real send is: the mock hands back exactly what the fake returns.
	dynamo.on(UpdateItemCommand).callsFake(async (input: { Key: { pk: { S: string } } }) => {
		const prefix = input.Key.pk.S.split('#')[0] as keyof typeof byPrefix;
		return { Attributes: { count: { N: String(byPrefix[prefix] ?? 1) } } };
	});
}

const sends = () => ses.commandCalls(SendEmailCommand).map((call) => call.args[0].input);
const updates = () => dynamo.commandCalls(UpdateItemCommand).map((call) => call.args[0].input);

describe('the deployed handler', () => {
	it('answers the health check without calling AWS', async () => {
		const result = await handler(makeEvent({ method: 'GET', path: '/api/health' }));
		expect(result.statusCode).toBe(200);
		expect(result.body).toBe('{"ok":true}');
		expect(ses.calls()).toHaveLength(0);
		expect(dynamo.calls()).toHaveLength(0);
	});

	it('counts four times, then sends the owner notification and the confirmation through SES', async () => {
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(200);
		expect(JSON.parse(result.body)).toEqual({ ok: true, confirmation: 'sent' });

		const windowStart = Date.UTC(2026, 2, 10, 10) / 1000;
		const dayExpiry = String(Date.UTC(2026, 2, 12) / 1000);
		const update = (pk: string, expiresAt: string) => ({
			TableName: 'inquiry-rate-test',
			Key: { pk: { S: pk } },
			UpdateExpression: 'SET #expiresAt = if_not_exists(#expiresAt, :expiresAt) ADD #count :one',
			ExpressionAttributeNames: { '#count': 'count', '#expiresAt': 'expiresAt' },
			ExpressionAttributeValues: { ':one': { N: '1' }, ':expiresAt': { N: expiresAt } },
			ReturnValues: 'UPDATED_NEW'
		});
		const address = hashBucket(`v4:${VISITOR.ip}`, testEnv.RATE_KEY_SALT!);
		expect(updates()).toEqual([
			update(`ip#${address}#${windowStart}`, String(windowStart + 3660)),
			update(`ipday#${address}#2026-03-10`, dayExpiry),
			update('global#2026-03-10', dayExpiry),
			update(`to#${hashBucket(VISITOR.email, testEnv.RATE_KEY_SALT!)}#2026-03-10`, dayExpiry)
		]);
		// The table is given neither the visitor's address nor the email address.
		expect(JSON.stringify(updates())).not.toContain(VISITOR.email);
		expect(JSON.stringify(updates())).not.toContain('example.org');
		expect(JSON.stringify(updates())).not.toContain(VISITOR.ip);

		const [owner, confirmation] = sends();
		expect(sends()).toHaveLength(2);
		expect(owner).toMatchObject({
			FromEmailAddress: '"Viva Vere" <bookings@example.com>',
			Destination: { ToAddresses: ['owner@example.com'] },
			ReplyToAddresses: [VISITOR.email],
			ConfigurationSetName: 'inquiry-test'
		});
		expect(owner.Content?.Simple?.Subject).toEqual({ Data: 'Booking request: Introductory Consult — Free (Ada Example)', Charset: 'UTF-8' });
		expect(owner.Content?.Simple?.Body?.Text?.Charset).toBe('UTF-8');
		expect(owner.Content?.Simple?.Body?.Html?.Charset).toBe('UTF-8');
		expect(owner.Content?.Simple?.Body?.Text?.Data).toContain(`Email: ${VISITOR.email}`);
		expect(owner.Content?.Simple?.Body?.Html?.Data).toContain('Ada Example');

		expect(confirmation).toMatchObject({
			FromEmailAddress: '"Viva Vere" <bookings@example.com>',
			Destination: { ToAddresses: [VISITOR.email] },
			ReplyToAddresses: ['owner@example.com'],
			ConfigurationSetName: 'inquiry-test'
		});
		expect(confirmation.Content?.Simple?.Subject).toEqual({ Data: 'Your booking request to Viva Vere', Charset: 'UTF-8' });
		const text = confirmation.Content?.Simple?.Body?.Text?.Data ?? '';
		expect(text.startsWith('Hello,\n')).toBe(true);
		expect(text).toContain('\nIntroductory Consult\n');
		expect(text).not.toMatch(/Ada|Free/);
		expect(confirmation.Content?.Simple?.Body?.Html?.Data).not.toMatch(/Ada|Free/);
		expect(text).not.toContain('zq-');
		expect(confirmation.Content?.Simple?.Body?.Html?.Data).not.toContain('zq-');
		// Only one recipient each, and never a Cc or Bcc.
		for (const input of sends()) {
			expect(input.Destination).toEqual({ ToAddresses: [expect.any(String)] });
		}
		expect(logs.events()).toEqual(['inquiry.accepted']);
	});

	it('drops a bot without calling AWS', async () => {
		expect((await handler(postInquiry({ website: 'x' }))).statusCode).toBe(200);
		expect((await handler(postInquiry({ elapsedMs: 10 }))).statusCode).toBe(200);
		expect(ses.calls()).toHaveLength(0);
		expect(dynamo.calls()).toHaveLength(0);
		expect(logs.events()).toEqual(['inquiry.dropped', 'inquiry.dropped']);
	});

	it('answers 429 from DynamoDB’s count and sends nothing', async () => {
		counts({ ip: 6 });
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(429);
		expect(result.headers['retry-after']).toBe('2400');
		// The address's two counts, and nothing after them.
		expect(updates().map((input) => input.Key?.pk?.S?.split('#')[0])).toEqual(['ip', 'ipday']);
		expect(ses.calls()).toHaveLength(0);
		expect(logs.entries()).toEqual([{ event: 'inquiry.rate_limited', window: 'hour', retryAfter: 2400 }]);
	});

	it('answers 429 until midnight from the address’s daily count', async () => {
		counts({ ipday: 11 });
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(429);
		expect(JSON.parse(result.body)).toEqual({ ok: false, error: 'rate_limited' });
		expect(result.headers['retry-after']).toBe(String(13 * 3600 + 40 * 60));
		expect(updates()).toHaveLength(2);
		expect(ses.calls()).toHaveLength(0);
		expect(logs.entries()).toEqual([{ event: 'inquiry.rate_limited', window: 'day', retryAfter: 49200 }]);
	});

	it('sends the owner’s email but no confirmation once the recipient has had two today', async () => {
		counts({ to: 3 });
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(200);
		expect(JSON.parse(result.body)).toEqual({ ok: true, confirmation: 'failed' });
		expect(sends()).toHaveLength(1);
		expect(sends()[0].Destination?.ToAddresses).toEqual(['owner@example.com']);
		expect(sends()[0].ReplyToAddresses).toEqual([VISITOR.email]);
		expect(logs.entries()).toEqual([
			{ event: 'inquiry.confirmation_skipped', reason: 'recipient_cap' },
			{ event: 'inquiry.accepted', programId: 'intro', confirmation: 'failed', preferred: true, goals: true }
		]);
	});

	it('uses the code’s defaults when Terraform has not set the two new limits', async () => {
		vi.stubEnv('RATE_IP_DAILY_MAX', '');
		vi.stubEnv('RATE_EMAIL_DAILY_MAX', '');
		counts({ ipday: 10, to: 2 });
		expect(JSON.parse((await handler(postInquiry())).body)).toEqual({ ok: true, confirmation: 'sent' });
		counts({ ipday: 10, to: 3 });
		expect(JSON.parse((await handler(postInquiry())).body)).toEqual({ ok: true, confirmation: 'failed' });
		counts({ ipday: 11 });
		expect((await handler(postInquiry())).statusCode).toBe(429);
	});

	it('logs that there is no client address when the header is missing', async () => {
		const result = await handler(postInquiry({}, { headers: { [VIEWER_ADDRESS_HEADER]: undefined } }));
		expect(result.statusCode).toBe(200);
		expect(logs.entries()).toEqual([
			{ event: 'inquiry.no_client_address' },
			{ event: 'inquiry.accepted', programId: 'intro', confirmation: 'sent', preferred: true, goals: true, sharedBucket: true }
		]);
	});

	it('answers 503 at the daily cap and sends nothing', async () => {
		counts({ global: 101 });
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(503);
		expect(ses.calls()).toHaveLength(0);
		expect(logs.events()).toEqual(['inquiry.global_cap']);
	});

	it('fails open when DynamoDB errors, and logs it', async () => {
		dynamo.on(UpdateItemCommand).rejects(Object.assign(new Error('no'), { name: 'ProvisionedThroughputExceededException' }));
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(200);
		expect(sends()).toHaveLength(2);
		expect(logs.entries().map((entry) => entry.stage ?? entry.event)).toEqual(['ip', 'ip_day', 'global', 'recipient', 'inquiry.accepted']);
	});

	it('answers 502 and does not try the confirmation when the owner send fails', async () => {
		ses.on(SendEmailCommand).rejects(Object.assign(new Error('SES is down'), { name: 'ServiceUnavailable' }));
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(502);
		expect(JSON.parse(result.body)).toEqual({ ok: false, error: 'unavailable' });
		expect(sends()).toHaveLength(1);
		expect(sends()[0].Destination?.ToAddresses).toEqual(['owner@example.com']);
		expect(logs.entries()).toEqual([{ event: 'inquiry.owner_send_failed', error: 'ServiceUnavailable' }]);
	});

	it('answers 200 confirmation failed when SES refuses the visitor’s address (the sandbox case)', async () => {
		ses
			.on(SendEmailCommand)
			.resolvesOnce({ MessageId: 'owner-1' })
			.rejectsOnce(Object.assign(new Error(`Email address is not verified: ${VISITOR.email}`), { name: 'MessageRejected' }));
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(200);
		expect(JSON.parse(result.body)).toEqual({ ok: true, confirmation: 'failed' });
		expect(logs.entries()).toEqual([
			{ event: 'inquiry.confirmation_failed', error: 'MessageRejected' },
			{ event: 'inquiry.accepted', programId: 'intro', confirmation: 'failed', preferred: true, goals: true }
		]);
	});

	it('answers 503 with a missing variable and calls nothing', async () => {
		vi.stubEnv('INQUIRY_OWNER_ADDRESS', '');
		vi.stubEnv('RATE_TABLE', '');
		const result = await handler(postInquiry());
		expect(result.statusCode).toBe(503);
		expect(logs.entries()).toEqual([{ event: 'inquiry.misconfigured', missing: ['INQUIRY_OWNER_ADDRESS', 'RATE_TABLE'] }]);
		expect(ses.calls()).toHaveLength(0);
		expect(dynamo.calls()).toHaveLength(0);
	});

	it('gives SES no line break in any header value, whatever the visitor types', async () => {
		const result = await handler(postInquiry({ name: 'Ada\r\nBcc: eve@example.net', preferred: 'Tue\r\nSubject: hi' }));
		expect(result.statusCode).toBe(200);
		for (const input of sends()) {
			const headerValues = [input.FromEmailAddress, ...(input.Destination?.ToAddresses ?? []), ...(input.ReplyToAddresses ?? []), input.Content?.Simple?.Subject?.Data, input.ConfigurationSetName];
			for (const value of headerValues) expect(value).not.toMatch(/[\r\n]/);
			expect(input.Destination?.CcAddresses).toBeUndefined();
			expect(input.Destination?.BccAddresses).toBeUndefined();
		}
		expect(sends()[0].Content?.Simple?.Subject?.Data).toBe('Booking request: Introductory Consult — Free (Ada Bcc: eve@example.net)');
	});
});
