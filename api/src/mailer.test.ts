import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, describe, expect, it } from 'vitest';
import { assertHeaderSafe, consoleMailer, formatFrom, UNSAFE_HEADER_ERROR, type OutgoingMail } from './mailer.ts';
import { SES_CLIENT_OPTIONS, SES_DEADLINE_ERROR, SES_SEND_DEADLINE_MS, sesMailer } from './mailer.ses.ts';
import { DYNAMO_CLIENT_OPTIONS, RATE_STORE_DEADLINE_MS } from './rateStore.dynamo.ts';

const mail: OutgoingMail = {
	kind: 'owner',
	to: 'owner@example.com',
	replyTo: 'ada@example.org',
	subject: 'Booking request: Introductory Consult — Free (Ada Example)',
	text: 'text body',
	html: '<p>html body</p>'
};

describe('formatFrom', () => {
	it('quotes an ASCII name and escapes quotes and backslashes', () => {
		expect(formatFrom('Viva Vere', 'bookings@example.com')).toBe('"Viva Vere" <bookings@example.com>');
		expect(formatFrom('A "B" \\ C', 'a@example.com')).toBe('"A \\"B\\" \\\\ C" <a@example.com>');
	});

	it('cannot be made to carry a line break', () => {
		const from = formatFrom('Viva\r\nBcc: victim@example.net', 'bookings@example.com');
		expect(from).toBe('"Viva Bcc: victim@example.net" <bookings@example.com>');
		expect(from).not.toMatch(/[\r\n]/);
	});

	it('writes a non-ASCII name as encoded words of at most 75 characters', () => {
		const from = formatFrom('Vívá Veré', 'bookings@example.com');
		expect(from).toBe(`=?UTF-8?B?${Buffer.from('Vívá Veré').toString('base64')}?= <bookings@example.com>`);
		const long = formatFrom('é🌱'.repeat(30), 'bookings@example.com');
		const words = long.replace(' <bookings@example.com>', '').split(' ');
		expect(words.length).toBeGreaterThan(1);
		for (const word of words) expect(word.length).toBeLessThanOrEqual(75);
		const decoded = words.map((word) => Buffer.from(word.slice(10, -2), 'base64').toString('utf8')).join('');
		expect(decoded).toBe('é🌱'.repeat(30));
	});

	it('is the bare address when there is no name', () => {
		expect(formatFrom('  ', 'bookings@example.com')).toBe('bookings@example.com');
	});
});

describe('assertHeaderSafe', () => {
	it('passes a normal mail, with or without a Reply-To', () => {
		expect(() => assertHeaderSafe(mail)).not.toThrow();
		expect(() => assertHeaderSafe({ ...mail, replyTo: undefined })).not.toThrow();
	});

	it('refuses a line break or control character in any header value', () => {
		const cases: Partial<OutgoingMail>[] = [
			{ subject: 'Hello\r\nBcc: victim@example.net' },
			{ subject: 'Hello\nX-Injected: 1' },
			{ subject: 'Hello\u2028there' },
			{ subject: 'Hello\u0000' },
			{ to: 'owner@example.com\r\nBcc: victim@example.net' },
			{ to: 'owner@example.com, victim@example.net' },
			{ to: 'owner@example.com;victim@example.net' },
			{ to: 'Owner <owner@example.com>' },
			{ to: 'not-an-address' },
			{ replyTo: 'ada@example.org\nBcc: victim@example.net' },
			{ replyTo: 'ada@example.org victim@example.net' }
		];
		for (const change of cases) {
			expect(() => assertHeaderSafe({ ...mail, ...change }), JSON.stringify(change)).toThrowError(
				expect.objectContaining({ name: UNSAFE_HEADER_ERROR })
			);
		}
	});

	it('does not quote the refused value in its error', () => {
		try {
			assertHeaderSafe({ ...mail, to: 'victim@example.net\r\nBcc: other@example.net' });
			expect.unreachable();
		} catch (error) {
			expect((error as Error).message).not.toContain('victim');
		}
	});
});

describe('consoleMailer', () => {
	it('prints masked addresses, the confirmation subject only, and sends nothing', async () => {
		const lines: string[] = [];
		const send = consoleMailer((line) => lines.push(line));
		await send(mail);
		await send({ ...mail, kind: 'confirmation', to: 'ada@example.org', replyTo: 'owner@example.com', subject: 'Your booking request to Viva Vere' });
		expect(lines).toEqual([
			'inquiry console mailer: owner to o…@example.com, reply-to a…@example.org, 9 characters (not sent)',
			'inquiry console mailer: confirmation to a…@example.org, reply-to o…@example.com, subject "Your booking request to Viva Vere" 9 characters (not sent)'
		]);
		expect(lines.join('\n')).not.toContain('Ada Example');
	});

	it('refuses an unsafe mail like the real mailer does', async () => {
		await expect(consoleMailer(() => undefined)({ ...mail, subject: 'a\nb' })).rejects.toMatchObject({ name: UNSAFE_HEADER_ERROR });
	});
});

describe('sesMailer', () => {
	const ses = mockClient(SESv2Client);
	const options = { client: new SESv2Client({ region: 'us-east-1' }), fromName: 'Viva Vere', fromAddress: 'bookings@example.com', configurationSet: 'inquiry-test' };
	afterEach(() => ses.reset());

	it('sends simple content with From, To, Reply-To and the configuration set', async () => {
		ses.on(SendEmailCommand).resolves({ MessageId: 'sent' });
		await sesMailer(options)(mail);
		const calls = ses.commandCalls(SendEmailCommand);
		expect(calls).toHaveLength(1);
		expect(calls[0].args[0].input).toEqual({
			FromEmailAddress: '"Viva Vere" <bookings@example.com>',
			Destination: { ToAddresses: ['owner@example.com'] },
			ReplyToAddresses: ['ada@example.org'],
			ConfigurationSetName: 'inquiry-test',
			Content: {
				Simple: {
					Subject: { Data: mail.subject, Charset: 'UTF-8' },
					Body: { Text: { Data: 'text body', Charset: 'UTF-8' }, Html: { Data: '<p>html body</p>', Charset: 'UTF-8' } }
				}
			}
		});
	});

	it('never calls SES with an unsafe header value', async () => {
		ses.on(SendEmailCommand).resolves({});
		await expect(sesMailer(options)({ ...mail, subject: 'x\r\nBcc: victim@example.net' })).rejects.toMatchObject({ name: UNSAFE_HEADER_ERROR });
		await expect(sesMailer(options)({ ...mail, replyTo: 'a@example.org\r\nBcc: victim@example.net' })).rejects.toMatchObject({ name: UNSAFE_HEADER_ERROR });
		expect(ses.commandCalls(SendEmailCommand)).toHaveLength(0);
	});

	it('passes SES errors on', async () => {
		ses.on(SendEmailCommand).rejects(Object.assign(new Error('Email address is not verified: ada@example.org'), { name: 'MessageRejected' }));
		await expect(sesMailer(options)(mail)).rejects.toMatchObject({ name: 'MessageRejected' });
	});

	it('stops a send that hangs, and aborts it', async () => {
		let aborted = false;
		const client = {
			send: (_command: unknown, extra?: { abortSignal?: AbortSignal }) =>
				new Promise<never>(() => {
					extra?.abortSignal?.addEventListener('abort', () => (aborted = true));
				})
		} as unknown as SESv2Client;
		await expect(sesMailer({ ...options, client, deadlineMs: 20 })(mail)).rejects.toMatchObject({ name: SES_DEADLINE_ERROR });
		expect(aborted).toBe(true);
	});

	it('is bounded so a whole request fits inside the function timeout', () => {
		expect(SES_CLIENT_OPTIONS).toEqual({ maxAttempts: 2, requestHandler: { connectionTimeout: 500, requestTimeout: 1500, throwOnRequestTimeout: true } });
		expect(DYNAMO_CLIENT_OPTIONS.maxAttempts).toBe(2);
		expect(DYNAMO_CLIENT_OPTIONS.requestHandler.throwOnRequestTimeout).toBe(true);
		// Two counts and two sends, at their deadlines, leave 2 s of a 10 s timeout.
		expect(2 * RATE_STORE_DEADLINE_MS + 2 * SES_SEND_DEADLINE_MS).toBeLessThanOrEqual(8000);
	});
});
