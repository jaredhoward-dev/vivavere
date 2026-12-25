// The inquiry API: routing and the booking request's path from JSON to two
// emails. Everything that touches the outside (settings, the mailer, the
// counters, the clock) is passed in, so the Lambda entry (handler.ts), the
// dev server (../dev/vitePlugin.ts) and the tests all run this same code.
//
// The order of the checks is deliberate: cheap refusals first, nothing
// counted until the request is one a person could have sent, and nothing
// sent until it has been counted.

import type { LambdaFunctionURLEvent } from 'aws-lambda';
import { INQUIRY_PATH, validateInquiryFields } from '../../src/lib/inquiryContract.ts';
import { programs, type ProgramId } from '../../src/lib/site.ts';
import { parseViewerAddress, rateBucket, SHARED_BUCKET, VIEWER_ADDRESS_HEADER } from './clientAddress.ts';
import { allowedOrigins, readConfig, type Env, type InquiryConfig } from './config.ts';
import { errorName, log } from './log.ts';
import type { Mailer } from './mailer.ts';
import { clientConfirmation, ownerNotification, sesAddress, type Inquiry } from './messages.ts';
import { checkRateLimits, fallbackFloor, type RateStore } from './rateLimit.ts';
import { botSignal, isJsonContentType, normaliseFields, parseBody } from './request.ts';
import { json, type ApiResult } from './response.ts';

/** The post-deploy smoke test reads this. It touches nothing. */
export const HEALTH_PATH = '/api/health';

export interface HandlerDeps {
	/** The environment, read on every request so a test (or a redeploy) can change it. */
	env: () => Env;
	mailer: (config: InquiryConfig) => Mailer;
	rateStore: (config: InquiryConfig) => RateStore;
	/** Epoch milliseconds. */
	now?: () => number;
}

export type InquiryHandler = (event: LambdaFunctionURLEvent) => Promise<ApiResult>;

const PROGRAM_IDS: readonly string[] = programs.map((program) => program.id);

/** A header by name. Function URLs lower-case the names; a hand-built event may not. */
function header(event: LambdaFunctionURLEvent, name: string): string | undefined {
	const headers = event.headers ?? {};
	if (headers[name] !== undefined) return headers[name];
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === name) return value;
	}
	return undefined;
}

const badRequest = (): ApiResult => json(400, { ok: false, error: 'bad_request' });

export function createInquiryHandler(deps: HandlerDeps): InquiryHandler {
	// Looked up on each call, not captured: a test's fake clock replaces Date.now.
	const now = deps.now ?? (() => Date.now());
	// This instance's allowance for requests the store could not count (rateLimit.ts).
	const fallback = fallbackFloor();

	async function inquiry(event: LambdaFunctionURLEvent): Promise<ApiResult> {
		const settings = readConfig(deps.env());
		if (!settings.ok) {
			log('inquiry.misconfigured', { missing: settings.missing });
			return json(503, { ok: false, error: 'unavailable' });
		}
		const config = settings.config;

		if (!isJsonContentType(header(event, 'content-type'))) {
			log('inquiry.invalid', { reason: 'content_type' });
			return badRequest();
		}
		const body = parseBody(event.body, event.isBase64Encoded === true);
		if (!body.ok) {
			log('inquiry.invalid', { reason: body.problem });
			return badRequest();
		}

		// A browser names the page's origin on every POST, same-origin ones
		// included. One that is not this site's means some other page is posting
		// through its visitor's browser. No Origin at all is a non-browser client
		// (curl, the smoke test); the other checks still apply to it.
		const origin = header(event, 'origin');
		if (origin !== undefined && !allowedOrigins(config.siteOrigin).includes(origin.toLowerCase())) {
			log('inquiry.invalid', { reason: 'origin' });
			return badRequest();
		}

		// A bot is told what a person is told, and nothing is counted or sent:
		// it learns neither that it was caught nor how.
		const bot = botSignal(body.data);
		if (bot) {
			log('inquiry.dropped', { reason: bot });
			return json(200, { ok: true, confirmation: 'sent' });
		}

		const fields = normaliseFields(body.data);
		const errors = validateInquiryFields(fields, PROGRAM_IDS);
		if (Object.keys(errors).length > 0) {
			// Field names and the contract's error codes: never a value.
			log('inquiry.invalid', {
				reason: 'fields',
				fields: Object.entries(errors).map(([field, error]) => `${field}:${error}`)
			});
			return json(400, { ok: false, error: 'invalid', fields: errors });
		}
		const request: Inquiry = {
			programId: fields.programId as ProgramId,
			name: fields.name as string,
			email: fields.email as string,
			preferred: typeof fields.preferred === 'string' ? fields.preferred : '',
			goals: typeof fields.goals === 'string' ? fields.goals : ''
		};

		// Null when SES cannot write to the address (a local part outside ASCII).
		// The owner still gets the request, with the address in the body.
		const clientAddress = sesAddress(request.email);

		// With no usable viewer address every visitor shares one bucket, and the
		// per-address limits become limits on the whole site. That must not pass
		// unseen after a deploy: its own event (for an alarm) and a flag below.
		const bucket = rateBucket(parseViewerAddress(header(event, VIEWER_ADDRESS_HEADER)));
		const shared: { sharedBucket?: true } = bucket === SHARED_BUCKET ? { sharedBucket: true } : {};
		if (bucket === SHARED_BUCKET) log('inquiry.no_client_address');

		const decision = await checkRateLimits({
			store: deps.rateStore(config),
			settings: config,
			bucket,
			recipient: clientAddress,
			now: now(),
			fallback,
			onStoreError: (stage, error) => log('inquiry.rate_store_error', { stage, error: errorName(error) })
		});
		if (decision.outcome === 'ip_limited') {
			log('inquiry.rate_limited', { window: decision.window, retryAfter: decision.retryAfter, ...shared });
			return json(429, { ok: false, error: 'rate_limited' }, { 'retry-after': String(decision.retryAfter) });
		}
		if (decision.outcome === 'global_cap') {
			log('inquiry.global_cap', { retryAfter: decision.retryAfter, ...shared });
			return json(503, { ok: false, error: 'unavailable' }, { 'retry-after': String(decision.retryAfter) });
		}
		if (decision.outcome === 'store_blocked') {
			log('inquiry.rate_store_error', { fallback: 'blocked' });
			return json(503, { ok: false, error: 'unavailable' });
		}

		const send = deps.mailer(config);

		// The owner's copy first: it is the request itself. If it cannot be sent,
		// the visitor must not be told (by a confirmation) that it arrived.
		try {
			await send({
				kind: 'owner',
				to: config.ownerAddress,
				replyTo: clientAddress ?? undefined,
				...ownerNotification(request, clientAddress !== null)
			});
		} catch (error) {
			log('inquiry.owner_send_failed', { error: errorName(error) });
			return json(502, { ok: false, error: 'unavailable' });
		}

		let confirmation: 'sent' | 'failed' = 'sent';
		if (clientAddress === null) {
			confirmation = 'failed';
			log('inquiry.confirmation_failed', { error: 'UnsupportedAddress' });
		} else if (decision.confirmation === 'skip') {
			// This address has had its confirmations for today. A person trying
			// again has still reached the owner; someone aiming the form at a
			// stranger's inbox has not reached it a third time. The form is told
			// 'failed', so it promises no email.
			confirmation = 'failed';
			log('inquiry.confirmation_skipped', { reason: 'recipient_cap' });
		} else {
			try {
				await send({
					kind: 'confirmation',
					to: clientAddress,
					replyTo: config.ownerAddress,
					...clientConfirmation(request)
				});
			} catch (error) {
				// Still a success: the owner has the request. The form is told, so
				// it does not promise an email that is not coming.
				confirmation = 'failed';
				log('inquiry.confirmation_failed', { error: errorName(error) });
			}
		}

		log('inquiry.accepted', {
			programId: request.programId,
			confirmation,
			preferred: request.preferred !== '',
			goals: request.goals !== '',
			...shared
		});
		return json(200, { ok: true, confirmation });
	}

	return async (event) => {
		try {
			const method = (event.requestContext?.http?.method ?? '').toUpperCase();
			const path = (event.rawPath ?? '').replace(/(.)\/$/, '$1');

			if (path === HEALTH_PATH) {
				if (method === 'GET' || method === 'HEAD') return json(200, { ok: true });
				return json(405, { ok: false, error: 'bad_request' }, { allow: 'GET, HEAD' });
			}
			if (path === INQUIRY_PATH) {
				if (method === 'POST') return await inquiry(event);
				return json(405, { ok: false, error: 'bad_request' }, { allow: 'POST' });
			}
			// Never 403 or 404: CloudFront swaps those for the site's HTML 404
			// page, and a client of this API expects JSON.
			return badRequest();
		} catch (error) {
			// Nothing above should throw. If something does, the visitor gets the
			// same JSON shape as any other failure and the log gets a line to alarm on.
			log('inquiry.error', { error: errorName(error) });
			return json(503, { ok: false, error: 'unavailable' });
		}
	};
}
