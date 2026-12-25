// The mailer the deployed function uses: Amazon SES v2 SendEmail, through the
// function's own role, with the configuration set that feeds the bounce and
// complaint alarms (infra/).

import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { withDeadline } from './deadline.ts';
import { assertHeaderSafe, formatFrom, type Mailer } from './mailer.ts';

/**
 * The client's bounds. The SDK's defaults (three attempts with backoff, no
 * request timeout) would let a stalled SES hold the visitor's request until
 * the function itself times out. Two attempts, each cut off after 1.5 s
 * (0.5 s to connect). `throwOnRequestTimeout` is what makes `requestTimeout`
 * a bound at all: without it the handler only logs a warning.
 */
export const SES_CLIENT_OPTIONS = {
	maxAttempts: 2,
	requestHandler: { connectionTimeout: 500, requestTimeout: 1_500, throwOnRequestTimeout: true }
} as const;

/**
 * The hard stop for one send, retries and backoff included. A request's
 * worst case: its four counts go to the store as two round trips of two
 * counts each (rateLimit.ts), each round trip stopped at 0.75 s
 * (rateStore.dynamo.ts), then two sends one after the other:
 * 2 × 0.75 + 2 × 3 = 7.5 s, inside the function's 10 s timeout (infra/) with
 * 2.5 s left for a cold start's first connections.
 */
export const SES_SEND_DEADLINE_MS = 3_000;

/** The error's name when a send is stopped at SES_SEND_DEADLINE_MS. */
export const SES_DEADLINE_ERROR = 'SesSendDeadlineExceeded';

export function sesClient(): SESv2Client {
	return new SESv2Client({
		...SES_CLIENT_OPTIONS,
		requestHandler: { ...SES_CLIENT_OPTIONS.requestHandler }
	});
}

export function sesMailer(options: {
	client: Pick<SESv2Client, 'send'>;
	fromName: string;
	fromAddress: string;
	configurationSet: string;
	deadlineMs?: number;
}): Mailer {
	const from = formatFrom(options.fromName, options.fromAddress);
	return async (mail) => {
		assertHeaderSafe(mail);
		// Simple content: SES builds the MIME message and encodes the subject and
		// both parts itself, so no header is ever assembled from strings here.
		const command = new SendEmailCommand({
			FromEmailAddress: from,
			Destination: { ToAddresses: [mail.to] },
			ReplyToAddresses: mail.replyTo ? [mail.replyTo] : undefined,
			ConfigurationSetName: options.configurationSet,
			Content: {
				Simple: {
					Subject: { Data: mail.subject, Charset: 'UTF-8' },
					Body: {
						Text: { Data: mail.text, Charset: 'UTF-8' },
						Html: { Data: mail.html, Charset: 'UTF-8' }
					}
				}
			}
		});
		await withDeadline(SES_DEADLINE_ERROR, options.deadlineMs ?? SES_SEND_DEADLINE_MS, (abortSignal) =>
			options.client.send(command, { abortSignal })
		);
	};
}
