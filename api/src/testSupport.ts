// Shared by the tests: a function URL event builder, a valid request, and a
// console.log spy that holds every line the function logs to the rules in
// log.ts. Not part of the bundle (nothing in handler.ts imports it).

import type { LambdaFunctionURLEvent } from 'aws-lambda';
import { expect, vi } from 'vitest';
import type { InquiryRequest } from '../../src/lib/inquiryContract.ts';
import type { Env } from './config.ts';

/** Deliberately distinctive values, so a leak into a log line is unmistakable. */
export const VISITOR = {
	name: 'Ada Example',
	email: 'ada.visitor@example.org',
	preferred: 'Tuesday mornings zq-preferred',
	goals: 'More energy zq-goals\nand better sleep',
	ip: '198.51.100.77'
} as const;

export const validRequest: InquiryRequest = {
	programId: 'intro',
	name: VISITOR.name,
	email: VISITOR.email,
	preferred: VISITOR.preferred,
	goals: VISITOR.goals,
	website: '',
	elapsedMs: 9000
};

export const testEnv: Env = {
	INQUIRY_FROM_ADDRESS: 'bookings@example.com',
	INQUIRY_FROM_NAME: 'Viva Vere',
	INQUIRY_OWNER_ADDRESS: 'owner@example.com',
	SES_CONFIGURATION_SET: 'inquiry-test',
	RATE_TABLE: 'inquiry-rate-test',
	RATE_KEY_SALT: 'test-salt-0123456789abcdef',
	RATE_IP_MAX: '5',
	RATE_IP_WINDOW_SECONDS: '3600',
	RATE_IP_DAILY_MAX: '10',
	RATE_GLOBAL_DAILY_MAX: '100',
	RATE_EMAIL_DAILY_MAX: '2',
	SITE_ORIGIN: 'https://example.com'
};

export interface EventOptions {
	method?: string;
	path?: string;
	headers?: Record<string, string | undefined>;
	/** An object is sent as JSON; a string as it is. */
	body?: unknown;
	base64?: boolean;
}

/** A function URL event (payload format 2.0) as CloudFront would cause it. */
export function makeEvent(options: EventOptions = {}): LambdaFunctionURLEvent {
	const method = options.method ?? 'POST';
	const path = options.path ?? '/api/inquiry';
	const headers: Record<string, string> = {};
	const given: Record<string, string | undefined> = {
		'content-type': 'application/json',
		origin: 'https://example.com',
		'true-client-ip': VISITOR.ip,
		...options.headers
	};
	for (const [name, value] of Object.entries(given)) if (value !== undefined) headers[name] = value;
	const raw =
		options.body === undefined
			? undefined
			: typeof options.body === 'string'
				? options.body
				: JSON.stringify(options.body);
	return {
		version: '2.0',
		routeKey: '$default',
		rawPath: path,
		rawQueryString: '',
		headers,
		requestContext: {
			accountId: 'anonymous',
			apiId: 'test',
			domainName: 'test.lambda-url.example',
			domainPrefix: 'test',
			http: { method, path, protocol: 'HTTP/1.1', sourceIp: '203.0.113.9', userAgent: 'vitest' },
			requestId: 'test',
			routeKey: '$default',
			stage: '$default',
			time: '01/Jan/2026:00:00:00 +0000',
			timeEpoch: 0
		},
		body: raw !== undefined && options.base64 ? Buffer.from(raw, 'utf8').toString('base64') : raw,
		isBase64Encoded: options.base64 === true
	};
}

/** A POST of `validRequest` with `overrides` applied. */
export function postInquiry(overrides: Record<string, unknown> = {}, options: EventOptions = {}) {
	return makeEvent({ body: { ...validRequest, ...overrides }, ...options });
}

const EVENTS = new Set([
	'inquiry.accepted',
	'inquiry.dropped',
	'inquiry.invalid',
	'inquiry.rate_limited',
	'inquiry.global_cap',
	'inquiry.owner_send_failed',
	'inquiry.confirmation_failed',
	'inquiry.confirmation_skipped',
	'inquiry.no_client_address',
	'inquiry.rate_store_error',
	'inquiry.misconfigured',
	'inquiry.error'
]);

/**
 * Spies on console.log. `events()` lists what was logged; `expectClean()`
 * fails if any line is not one JSON object with a known event, or carries any
 * of `secrets` (what the visitor typed, the visitor's address) or anything
 * shaped like an email address or an IPv4 address.
 */
export function spyOnLogs() {
	const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
	const lines = (): string[] => spy.mock.calls.map((call) => call.map(String).join(' '));
	return {
		lines,
		events: (): string[] => lines().map((line) => (JSON.parse(line) as { event: string }).event),
		entries: (): Record<string, unknown>[] => lines().map((line) => JSON.parse(line) as Record<string, unknown>),
		expectClean(secrets: readonly string[] = []) {
			for (const line of lines()) {
				const entry = JSON.parse(line) as Record<string, unknown>;
				expect(typeof entry).toBe('object');
				expect(EVENTS.has(String(entry.event)), `unknown event in: ${line}`).toBe(true);
				expect(line.includes('\n')).toBe(false);
				for (const secret of [...Object.values(VISITOR), ...secrets]) {
					for (const part of secret.split(/\n/)) {
						expect(line.toLowerCase().includes(part.toLowerCase()), `log line carries "${part}": ${line}`).toBe(false);
					}
				}
				expect(/[^\s"]+@[^\s"]+\.[a-z]{2,}/i.test(line), `log line carries an address: ${line}`).toBe(false);
				expect(/\b\d{1,3}(\.\d{1,3}){3}\b/.test(line), `log line carries an IP: ${line}`).toBe(false);
			}
		},
		restore: () => spy.mockRestore()
	};
}
