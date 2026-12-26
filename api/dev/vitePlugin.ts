// Local stand-in for CloudFront + the function URL: serves /api/* from the
// Vite dev and preview servers by calling the real handler (../src/app.ts)
// with a mailer that prints instead of sending and counters kept in memory.
// `pnpm dev` then runs the same validation, limits and answers as production,
// with no AWS account anywhere.
//
// `apply: 'serve'` keeps it out of `vite build`: nothing here, and none of
// api/, reaches the static site in build/.
//
// INQUIRY_DEV_MODE makes the form's other states visible (see ../README.md):
//
//   fail       the owner's email cannot be sent   → 502 unavailable
//   noconfirm  the confirmation cannot be sent    → 200, confirmation "failed"
//   rate       this visitor is over the limit     → 429 rate_limited
//   slow       a valid request takes three seconds longer to answer

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { LambdaFunctionURLEvent } from 'aws-lambda';
import type { Plugin } from 'vite';
import { INQUIRY_MAX_BODY_BYTES } from '../../src/lib/inquiryContract.ts';
import { createInquiryHandler, type InquiryHandler } from '../src/app.ts';
import { VIEWER_ADDRESS_HEADER } from '../src/clientAddress.ts';
import type { Env } from '../src/config.ts';
import { consoleMailer, type Mailer } from '../src/mailer.ts';
import { memoryRateStore, type RateStore } from '../src/rateLimit.ts';

export const DEV_MODES = ['fail', 'noconfirm', 'rate', 'slow'] as const;
export type DevMode = (typeof DEV_MODES)[number];

/** The mode INQUIRY_DEV_MODE names, or null for the normal flow. */
export function readDevMode(value: string | undefined): DevMode | null {
	const mode = (value ?? '').trim().toLowerCase();
	return (DEV_MODES as readonly string[]).includes(mode) ? (mode as DevMode) : null;
}

const SLOW_MS = 3000;

export interface DevApiOptions {
	mode?: DevMode | null;
	/** Where the console mailer prints. */
	print?: (line: string) => void;
	/** How long `slow` waits; tests shorten it. */
	slowMs?: number;
}

/** A mailer that fails the way the mode asks, and otherwise prints. */
function devMailer(options: DevApiOptions): Mailer {
	const print = consoleMailer(options.print);
	return async (mail) => {
		if (options.mode === 'slow' && mail.kind === 'owner') {
			await new Promise((done) => setTimeout(done, options.slowMs ?? SLOW_MS));
		}
		if (
			(options.mode === 'fail' && mail.kind === 'owner') ||
			(options.mode === 'noconfirm' && mail.kind === 'confirmation')
		) {
			throw Object.assign(new Error('INQUIRY_DEV_MODE asked for this send to fail'), { name: 'DevModeSendFailure' });
		}
		await print(mail);
	};
}

/** The handler as local dev runs it. `origin` is the dev server's own, per request. */
export function createDevHandler(options: DevApiOptions = {}): (origin: string) => InquiryHandler {
	const memory = memoryRateStore();
	// `rate`: a counter that is always far past any limit.
	const store: RateStore =
		options.mode === 'rate' ? { increment: async () => Number.MAX_SAFE_INTEGER } : memory;
	const mailer = devMailer(options);
	return (origin) => {
		const env: Env = {
			INQUIRY_FROM_ADDRESS: 'bookings@example.com',
			INQUIRY_FROM_NAME: 'Local Dev',
			INQUIRY_OWNER_ADDRESS: 'owner@example.com',
			SES_CONFIGURATION_SET: 'local-dev',
			RATE_TABLE: 'local-dev',
			RATE_KEY_SALT: 'local-dev-salt-not-a-secret',
			// Roomier than production's default, so trying the form over and over does not lock you out.
			RATE_IP_MAX: process.env.RATE_IP_MAX || '30',
			RATE_IP_WINDOW_SECONDS: process.env.RATE_IP_WINDOW_SECONDS,
			RATE_GLOBAL_DAILY_MAX: process.env.RATE_GLOBAL_DAILY_MAX,
			// Roomier than production's 10 and 2, so trying the form over and
			// over in dev does not trip a daily limit.
			RATE_IP_DAILY_MAX: process.env.RATE_IP_DAILY_MAX || '200',
			RATE_EMAIL_DAILY_MAX: process.env.RATE_EMAIL_DAILY_MAX || '50',
			SITE_ORIGIN: origin
		};
		return createInquiryHandler({ env: () => env, mailer: () => mailer, rateStore: () => store });
	};
}

/** The request body as text. Reading stops growing past a few times the limit; the handler refuses it. */
async function readBody(request: IncomingMessage): Promise<string> {
	const cap = INQUIRY_MAX_BODY_BYTES * 4;
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of request) {
		const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
		if (size < cap) chunks.push(buffer);
		size += buffer.length;
	}
	return Buffer.concat(chunks).toString('utf8');
}

/**
 * The address the way the CloudFront Function on /api/* writes
 * `True-Client-IP` (infra/functions/api-viewer-request.js): bare, with no
 * port and no brackets.
 */
function viewerAddress(request: IncomingMessage): string {
	return request.socket.remoteAddress ?? '127.0.0.1';
}

/** Turns a Node request into the event a function URL would deliver (payload format 2.0). */
export async function toFunctionUrlEvent(request: IncomingMessage): Promise<LambdaFunctionURLEvent> {
	const url = new URL(request.url ?? '/', 'http://localhost');
	const headers: Record<string, string> = {};
	for (const [name, value] of Object.entries(request.headers)) {
		if (value !== undefined) headers[name] = Array.isArray(value) ? value.join(',') : value;
	}
	// The CloudFront Function sets this itself and discards whatever a viewer sent.
	headers[VIEWER_ADDRESS_HEADER] = viewerAddress(request);
	const method = request.method ?? 'GET';
	const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(request);
	return {
		version: '2.0',
		routeKey: '$default',
		rawPath: url.pathname,
		rawQueryString: url.search.slice(1),
		headers,
		requestContext: {
			accountId: 'anonymous',
			apiId: 'local-dev',
			domainName: 'localhost',
			domainPrefix: 'local-dev',
			http: {
				method,
				path: url.pathname,
				protocol: 'HTTP/1.1',
				sourceIp: request.socket.remoteAddress ?? '127.0.0.1',
				userAgent: headers['user-agent'] ?? ''
			},
			requestId: 'local-dev',
			routeKey: '$default',
			stage: '$default',
			time: new Date().toUTCString(),
			timeEpoch: Date.now()
		},
		body,
		isBase64Encoded: false
	};
}

type Next = (error?: unknown) => void;

/**
 * Connect-style middleware: answers /api/*, passes everything else on. The
 * site origin handed to the handler is the one the browser is on (from the
 * Host header), so the origin check passes for the dev server's own pages and
 * still refuses any other.
 */
export function createDevMiddleware(options: DevApiOptions = {}) {
	const handlerFor = createDevHandler(options);
	return async (request: IncomingMessage, response: ServerResponse, next: Next): Promise<void> => {
		const path = (request.url ?? '').split('?')[0];
		if (path !== '/api' && !path.startsWith('/api/')) return next();
		try {
			const host = /^[\w.[\]:-]+$/.test(request.headers.host ?? '') ? request.headers.host : 'localhost';
			const result = await handlerFor(`http://${host}`)(await toFunctionUrlEvent(request));
			response.writeHead(result.statusCode, result.headers);
			response.end(request.method === 'HEAD' ? undefined : result.body);
		} catch (error) {
			next(error);
		}
	};
}

/** Wire into vite.config.ts. Serves the API under `vite dev` and `vite preview` only. */
export function inquiryApiDev(): Plugin {
	const middleware = () => createDevMiddleware({ mode: readDevMode(process.env.INQUIRY_DEV_MODE) });
	return {
		name: 'inquiry-api-dev',
		apply: 'serve',
		configureServer(server) {
			server.middlewares.use(middleware());
		},
		configurePreviewServer(server) {
			server.middlewares.use(middleware());
		}
	};
}
