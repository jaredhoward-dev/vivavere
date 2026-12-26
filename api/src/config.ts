// The function's settings, read from the environment Terraform gives it
// (infra/). A problem is reported by variable name only: a value may be an
// address or the salt, and neither belongs in a log.

import { isPlausibleEmail } from '../../src/lib/inquiryContract.ts';
import { site } from '../../src/lib/site.ts';

export type Env = Readonly<Record<string, string | undefined>>;

export interface InquiryConfig {
	fromAddress: string;
	fromName: string;
	/** Where requests go; also the Reply-To on the visitor's confirmation. */
	ownerAddress: string;
	configurationSet: string;
	rateTable: string;
	rateKeySalt: string;
	/** Requests one address may make per window. */
	rateIpMax: number;
	rateIpWindowSeconds: number;
	/** Requests one address may make per UTC day. */
	rateIpDailyMax: number;
	/** Requests accepted per UTC day, from everyone together. */
	rateGlobalDailyMax: number;
	/** Confirmations one email address may be sent per UTC day. */
	rateEmailDailyMax: number;
	/** The site's origin, lower case, no trailing slash. */
	siteOrigin: string;
}

export type ConfigResult = { ok: true; config: InquiryConfig } | { ok: false; missing: string[] };

/** Short enough to be a guess, and the table's keys are only as private as this. */
const MIN_SALT_LENGTH = 16;

/** `https://example.com` from a value that is exactly an origin; '' otherwise. */
function originOf(value: string): string {
	try {
		const url = new URL(value);
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
		return value.replace(/\/$/, '').toLowerCase() === url.origin ? url.origin : '';
	} catch {
		return '';
	}
}

/**
 * Reads the settings. `missing` names every variable that is absent, empty or
 * unusable, so one log line says all there is to fix.
 */
export function readConfig(env: Env): ConfigResult {
	const missing: string[] = [];
	const text = (name: string, valid: (value: string) => boolean = () => true): string => {
		const value = (env[name] ?? '').trim();
		if (!value || !valid(value)) missing.push(name);
		return value;
	};
	const count = (name: string, fallback: number): number => {
		const raw = (env[name] ?? '').trim();
		if (!raw) return fallback;
		const value = Number(raw);
		if (!Number.isSafeInteger(value) || value < 1) missing.push(name);
		return value;
	};
	// No CR or LF can come from here into a header: an address has no
	// whitespace at all, and the mailer strips line breaks from the name.
	const fromAddress = text('INQUIRY_FROM_ADDRESS', isPlausibleEmail);
	const ownerAddress = text('INQUIRY_OWNER_ADDRESS', isPlausibleEmail);
	const configurationSet = text('SES_CONFIGURATION_SET');
	const rateTable = text('RATE_TABLE');
	const rateKeySalt = text('RATE_KEY_SALT', (value) => value.length >= MIN_SALT_LENGTH);
	const siteOrigin = originOf(text('SITE_ORIGIN', (value) => originOf(value) !== ''));
	const config: InquiryConfig = {
		fromAddress,
		fromName: (env.INQUIRY_FROM_NAME ?? '').trim() || site.name,
		ownerAddress,
		configurationSet,
		rateTable,
		rateKeySalt,
		rateIpMax: count('RATE_IP_MAX', 5),
		rateIpWindowSeconds: count('RATE_IP_WINDOW_SECONDS', 3600),
		// The two below have their defaults here, in code, so a function deployed
		// before Terraform sets them is already limited.
		rateIpDailyMax: count('RATE_IP_DAILY_MAX', 10),
		rateGlobalDailyMax: count('RATE_GLOBAL_DAILY_MAX', 100),
		rateEmailDailyMax: count('RATE_EMAIL_DAILY_MAX', 2),
		siteOrigin
	};
	return missing.length ? { ok: false, missing } : { ok: true, config };
}

/**
 * The origins a browser on the site sends: the configured one and its `www.`
 * twin (or, if the configured one is the `www.` form, the bare one).
 */
export function allowedOrigins(siteOrigin: string): readonly string[] {
	const url = new URL(siteOrigin);
	const twin = url.hostname.startsWith('www.') ? url.hostname.slice(4) : `www.${url.hostname}`;
	return [url.origin, `${url.protocol}//${twin}${url.port ? `:${url.port}` : ''}`];
}
