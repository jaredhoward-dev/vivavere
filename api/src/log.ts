// The function's log lines: one JSON object per line, so CloudWatch metric
// filters and alarms can match on `event`. Nothing a visitor typed is ever
// logged (no name, address, free text or IP): a line carries the event, codes
// the function chose itself, and at most an error's `name`.

/** Every event the function logs. The alarms in infra/ match these strings. */
export type LogEvent =
	| 'inquiry.accepted'
	| 'inquiry.dropped'
	| 'inquiry.invalid'
	| 'inquiry.rate_limited'
	| 'inquiry.global_cap'
	| 'inquiry.owner_send_failed'
	| 'inquiry.confirmation_failed'
	| 'inquiry.confirmation_skipped'
	| 'inquiry.no_client_address'
	| 'inquiry.rate_store_error'
	| 'inquiry.misconfigured'
	| 'inquiry.error';

/** What a line may carry besides its event: short codes, counts and flags. */
export type LogFields = Record<string, string | number | boolean | readonly string[]>;

export function log(event: LogEvent, fields: LogFields = {}): void {
	console.log(JSON.stringify({ event, ...fields }));
}

/**
 * An error's class name and nothing else. A message can quote the request
 * (SES names the address it refused), so messages never reach the log.
 */
export function errorName(error: unknown): string {
	const name = (error as { name?: unknown } | null | undefined)?.name;
	return typeof name === 'string' && /^[\w.:-]{1,80}$/.test(name) ? name : 'Error';
}

/** `a…@example.com`: enough to tell two dev sends apart, never a whole address. */
export function maskAddress(address: string): string {
	const at = address.lastIndexOf('@');
	return at <= 0 ? '…' : `${address[0]}…${address.slice(at)}`;
}
