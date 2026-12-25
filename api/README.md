# Inquiry function

The server side of the booking form. The site itself is static; this is the
one piece of it that runs code: a Lambda function behind the site's CloudFront
distribution, which routes `/api/*` to the function's URL.

The form posts JSON to `/api/inquiry` on its own origin. The function checks
the request, emails it to the owner, and sends the visitor a short
confirmation, both through Amazon SES. It stores nothing about a request: the
only data it keeps is a pair of counters for the rate limits, keyed by a hash.

The wire contract (field names, limits, answers) is
[`src/lib/inquiryContract.ts`](../src/lib/inquiryContract.ts), shared with the
form so both sides validate the same way.

## Routes

| Request             | Answer                                                    |
| ------------------- | --------------------------------------------------------- |
| `GET /api/health`   | `200 {"ok":true}`. Touches nothing; the deploy's smoke test. |
| `POST /api/inquiry` | See below.                                                |
| wrong method        | `405 bad_request`, with an `Allow` header.                |
| anything else       | `400 bad_request`.                                        |

The function never answers 403 or 404: CloudFront replaces those with the
site's HTML 404 page. Every answer is JSON with `cache-control: no-store` and
its own security headers, because CloudFront's edge functions do not run on an
origin's error responses.

### What `POST /api/inquiry` does, in order

1. Settings present, or `503 unavailable`.
2. `content-type: application/json`, a body of at most 8 KiB, a JSON object;
   or `400 bad_request`.
3. If there is an `Origin` header it is the site's (or its `www.` form), or
   `400 bad_request`.
4. Bot checks: the hidden `website` field filled, or `elapsedMs` missing or
   under two seconds. The answer is `200 {"ok":true,"confirmation":"sent"}`
   and nothing else happens.
5. Clean the fields (trim, one line each except `goals`, control characters
   out) and validate them, or `400 invalid` naming each field.
6. Count the request: per visitor address, then per day for everyone.
   `429 rate_limited` with `Retry-After`, or `503 unavailable` at the daily cap.
7. Email the owner, with Reply-To set to the visitor. If that fails,
   `502 unavailable` and no confirmation is sent.
8. Email the visitor a confirmation, with Reply-To set to the owner. If that
   fails the answer is still `200`, with `"confirmation":"failed"`.

### The confirmation never repeats the visitor

Anyone can type someone else's address into the form. So the confirmation is
written here in full and carries none of the request's text: only the
program's label (looked up from its id in `src/lib/site.ts`) and, in the
greeting, the name, and that only when it reads as a name (letters, spaces,
apostrophes, hyphens, periods; 40 characters at most). Otherwise the greeting
is plain. The form cannot be used to send chosen words to a third party.

### Rate limits

Counted in DynamoDB so every instance shares them, as fixed windows:

- `ip#<hmac>#<window start>`: one visitor, `RATE_IP_MAX` per
  `RATE_IP_WINDOW_SECONDS`. The visitor is the `CloudFront-Viewer-Address`
  header (never `X-Forwarded-For`, which a client can write); an IPv6 address
  counts as its /64. It is stored as an HMAC under `RATE_KEY_SALT`, never as
  an address.
- `global#<UTC date>`: everyone, `RATE_GLOBAL_DAILY_MAX` per day.

If DynamoDB is failing, the limits fail open (the request goes through) and
`inquiry.rate_store_error` is logged; `src/rateLimit.ts` explains the choice.

## Layout

```
api/
  src/
    handler.ts           Lambda entry: app.ts wired to SES and DynamoDB
    app.ts               routing and the request's path; dependencies injected
    config.ts            settings from the environment
    request.ts           body parsing, bot checks, cleaning
    clientAddress.ts     viewer address parsing, /64 bucketing, HMAC
    rateLimit.ts         the two limits; in-memory store
    rateStore.dynamo.ts  DynamoDB store
    messages.ts          the two emails' text and HTML
    mailer.ts            mailer interface, header checks, console mailer
    mailer.ses.ts        SES mailer
    deadline.ts          hard time limit for a call
    response.ts          JSON answers and security headers
    log.ts               log lines
    testSupport.ts       shared by the tests
  dev/vitePlugin.ts      serves /api/* from `pnpm dev` and `pnpm preview`
  build.mjs              bundles and zips (pnpm build:api)
  zip.mjs                the zip writer
  dist/                  build output, not committed
```

Tests sit beside what they test (`*.test.ts`) and run with the site's
(`pnpm test`); `pnpm check` type-checks this directory too.

## Settings

Set by Terraform (`infra/`) as the function's environment.

| Variable                 | Meaning                                                        | Default        |
| ------------------------ | -------------------------------------------------------------- | -------------- |
| `INQUIRY_FROM_ADDRESS`   | Sender of both emails. An identity SES may send as.            | required       |
| `INQUIRY_FROM_NAME`      | Sender's display name.                                         | the site's name |
| `INQUIRY_OWNER_ADDRESS`  | Where requests go; Reply-To on the confirmation.               | required       |
| `SES_CONFIGURATION_SET`  | SES configuration set for both sends.                          | required       |
| `RATE_TABLE`             | DynamoDB table: key `pk` (string), TTL attribute `expiresAt`.  | required       |
| `RATE_KEY_SALT`          | Random string, 16 characters or more, keying the address HMAC. | required       |
| `RATE_IP_MAX`            | Requests per visitor per window.                               | `5`            |
| `RATE_IP_WINDOW_SECONDS` | Length of that window.                                         | `3600`         |
| `RATE_GLOBAL_DAILY_MAX`  | Requests per UTC day, all visitors.                            | `100`          |
| `SITE_ORIGIN`            | The site's origin, e.g. `https://example.com`.                 | required       |

A required variable that is missing or unusable (an address that is not one,
a limit that is not a positive whole number) gives `503 unavailable` and an
`inquiry.misconfigured` line listing the variable names.

The function's role needs `ses:SendEmail` for the sender identity and
configuration set, and `dynamodb:UpdateItem` on the table. Nothing else.

## Build

```
pnpm build:api
```

writes `api/dist/index.mjs` (one ES module, the AWS SDK bundled at its pinned
version) and `api/dist/inquiry.zip` holding that file alone. Lambda settings:
handler `index.handler`, runtime `nodejs24.x`, `arm64`, a timeout of 10
seconds. The zip is reproducible (fixed timestamps, stored uncompressed), so
the same commit gives the same hash; the build prints it.

Time budget inside those 10 seconds: each count stops at 0.75 s and each send
at 3 s, so the worst case is 2 × 0.75 + 2 × 3 = 7.5 s.

## Local development

`pnpm dev` serves `/api/health` and `/api/inquiry` itself, running the same
handler with a mailer that only prints (addresses masked) and counters in
memory. No AWS account or credentials are involved. `pnpm preview` does the
same. None of it is part of `pnpm build`.

To see the form's other states, start the dev server with `INQUIRY_DEV_MODE`:

| `INQUIRY_DEV_MODE` | What the form gets                                   |
| ------------------ | ---------------------------------------------------- |
| (unset)            | `200`, confirmation `sent`                           |
| `fail`             | `502 unavailable` (the owner's email could not go)   |
| `noconfirm`        | `200`, confirmation `failed`                         |
| `rate`             | `429 rate_limited`                                   |
| `slow`             | the normal answer, three seconds later               |

```
INQUIRY_DEV_MODE=fail pnpm dev
```

The dev server allows 30 requests an hour per visitor; `RATE_IP_MAX`,
`RATE_IP_WINDOW_SECONDS` and `RATE_GLOBAL_DAILY_MAX` override that.

## Log events

One JSON object per line. The alarms in `infra/` match these names.

| `event`                       | When                                                         | Also carries                |
| ----------------------------- | ------------------------------------------------------------ | --------------------------- |
| `inquiry.accepted`            | The owner's email was sent.                                  | `programId`, `confirmation`, whether `preferred` and `goals` were filled |
| `inquiry.dropped`             | Taken for a bot; nothing sent.                               | `reason`: `honeypot`, `too_fast` |
| `inquiry.invalid`             | Refused with a 400.                                          | `reason`: `content_type`, `too_large`, `encoding`, `json`, `not_object`, `origin`, `fields` (then `fields`: `name:required`, …) |
| `inquiry.rate_limited`        | A visitor is over the limit.                                 | `retryAfter`                |
| `inquiry.global_cap`          | The daily cap is reached.                                    | `retryAfter`                |
| `inquiry.owner_send_failed`   | The owner's email could not be sent; the visitor saw an error. | `error`                   |
| `inquiry.confirmation_failed` | The confirmation could not be sent; the owner has the request. | `error`                   |
| `inquiry.rate_store_error`    | A count failed; the limit failed open.                       | `stage`: `ip`, `global`; `error` |
| `inquiry.misconfigured`       | A setting is missing.                                        | `missing`: variable names   |
| `inquiry.error`               | Something unexpected threw; the visitor saw `503`.           | `error`                     |

`error` is an error's class name and nothing more. No line ever carries a
name, an email address, anything the visitor typed, or an IP address.
