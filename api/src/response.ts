// Builds every answer the function gives: JSON, never cached, and carrying
// its own security headers. CloudFront's response-headers policy and edge
// functions are not a substitute: they do not run on an origin's error
// responses, and most of what this function says to a bot is an error.

import type { LambdaFunctionURLResult } from 'aws-lambda';
import type { InquiryResponse } from '../../src/lib/inquiryContract.ts';

/** The structured form of a function URL result (never the bare-string form). */
export type ApiResult = Exclude<LambdaFunctionURLResult, string> & {
	statusCode: number;
	headers: Record<string, string>;
	body: string;
};

/**
 * Sent on every response. The policy is as closed as one gets: the body is
 * JSON, so nothing in it should ever load, run or be framed. HSTS matches the
 * site's own (infra/site.tf).
 */
export const RESPONSE_HEADERS: Readonly<Record<string, string>> = {
	'content-type': 'application/json; charset=utf-8',
	'cache-control': 'no-store',
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'no-referrer',
	'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
	'strict-transport-security': 'max-age=31536000',
	'x-frame-options': 'DENY'
};

/** A JSON answer. `extra` adds headers (Retry-After, Allow), never replaces the fixed ones. */
export function json(
	statusCode: number,
	body: InquiryResponse | { ok: true },
	extra: Record<string, string> = {}
): ApiResult {
	return {
		statusCode,
		headers: { ...extra, ...RESPONSE_HEADERS },
		body: JSON.stringify(body)
	};
}
