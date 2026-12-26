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
2. `content-type: application/json`, a body of at most 16 KiB, a JSON object;
   or `400 bad_request`.
3. If there is an `Origin` header it is the site's (or its `www.` form), or
   `400 bad_request`.
4. Bot checks: the hidden `website` field filled, or `elapsedMs` missing or
   under two seconds. The answer is `200 {"ok":true,"confirmation":"sent"}`
   and nothing else happens.
5. Clean the fields (trim, one line each except `goals`, control characters
   out) and validate them, or `400 invalid` naming each field. The email
   address is checked by `isPlausibleEmail` in the shared contract; see
   "The address is sent to as typed" below.
6. Count the request against the limits below. `429 rate_limited` with
   `Retry-After` for a visitor over the hourly or daily limit, or
   `503 unavailable` at the daily cap for everyone.
7. Email the owner, with Reply-To set to the visitor. If that fails,
   `502 unavailable` and no confirmation is sent.
8. Email the visitor a confirmation, with Reply-To set to the owner, unless
   that address has already had its confirmations for the day. If it is
   skipped or fails the answer is still `200`, with `"confirmation":"failed"`:
   the owner has the request.

### The confirmation never repeats the visitor

Anyone can type someone else's address into the form. So the confirmation is
written here in full and carries nothing the visitor typed, not even their
name: the greeting is the same for everyone. The one thing in it that depends
on the request is the program's plain name (no price), looked up from its id
in `src/lib/site.ts`. The form cannot be used to send chosen words to a third
party, and the per-recipient limit below keeps it from sending the fixed ones
over and over.

The owner's email does carry everything typed, cleaned first: control
characters and invisible format characters (direction overrides, zero-width
characters) are removed, and it opens by saying the details came from a
visitor and have not been checked.

### The address is sent to as typed

The contract's check is deliberately plain (one `@`, a dot in the domain, no
spaces, no characters that could add a second recipient), with two rules that
keep the address written to the same as the one the owner reads:

- No `/`, `?`, `#` or `%` after the `@`. A domain is turned into its ASCII
  form the way a URL's host is read, which stops at the first three and
  decodes the fourth: `jane@one.example#.two.example` would have been written
  to as `jane@one.example`. They stay allowed before the `@`, where they are
  ordinary characters.
- No dot first, last or twice together on either side of the `@`
  (`a..b@example.com`, `.a@example.com`, `a@example..com`). SES refuses such
  an address, and that would fail the owner's email too.

Both give the visitor the form's usual error under the email field (`400
invalid` with `email: invalid` from the API, which pages already handle). `sesAddress` (`src/messages.ts`) checks the domain again and returns
no address if it would not be sent to as typed; the owner then still gets the
request, with the typed address in the body and no Reply-To. An address with a
plus tag, and a domain in another script, are accepted as before.

### Rate limits

Counted in DynamoDB so every instance shares them, as fixed windows. Every
key holds an HMAC under `RATE_KEY_SALT`, never an address of either kind.

| Order | Key                              | Limit                                              | Over it                         |
| ----- | -------------------------------- | -------------------------------------------------- | ------------------------------- |
| 1     | `ip#<hmac>#<window start>`       | one visitor: `RATE_IP_MAX` per `RATE_IP_WINDOW_SECONDS` | `429`, retry when the window ends |
| 1     | `ipday#<hmac>#<UTC date>`        | one visitor: `RATE_IP_DAILY_MAX` per day           | `429`, retry at UTC midnight    |
| 2     | `global#<UTC date>`              | everyone: `RATE_GLOBAL_DAILY_MAX` per day          | `503`, retry at UTC midnight    |
| 2     | `to#<hmac of the inbox>#<UTC date>` | one recipient: `RATE_EMAIL_DAILY_MAX` confirmations per day | owner emailed, confirmation skipped, `200` with `"confirmation":"failed"` |

The counters with the same order number are updated together, so a request
costs two round trips to the table. Step 2 happens only for a request that
passed step 1: a visitor who is refused does not use up the daily cap, and the
daily limit per visitor is what stops one address from using the whole cap
alone. Only requests that passed validation are counted at all.

The visitor is the address in the `True-Client-IP` header, which the site's
CloudFront distribution sets itself (`src/clientAddress.ts`; never
`X-Forwarded-For`, which a client can write). An IPv6 address counts as its
/64.

The recipient is the inbox the confirmation's address reaches, as far as its
spelling tells (`recipientMailbox` in `src/rateLimit.ts`), so writing one
address several ways does not get it several days' worth of confirmations:

- trimmed and lower-cased;
- a `+tag` dropped, at every domain: `ada+one@example.org` counts as
  `ada@example.org`;
- at `gmail.com` and `googlemail.com`, dots in the name dropped and the two
  domains counted as one: `a.da@googlemail.com` counts as `ada@gmail.com`.

This is for the count alone. The confirmation and the owner's Reply-To use the
address exactly as typed. At a mail service where `+` is an ordinary character
two people could share one count; the cost is a confirmation left out, and the
owner still gets both requests.

If that header is missing or unreadable every visitor shares one bucket, and
the per-visitor limits become limits on the whole site. The function then logs
`inquiry.no_client_address` and marks its other lines `sharedBucket: true`.

If DynamoDB is failing, the limits fail open: the request goes through and
`inquiry.rate_store_error` is logged. Each instance of the function then lets
at most 20 such requests through per rolling hour and answers
`503 unavailable` beyond that (`fallback: "blocked"` in the log).
`src/rateLimit.ts` explains both choices.

## Layout

```
api/
  src/
    handler.ts           Lambda entry: app.ts wired to SES and DynamoDB
    app.ts               routing and the request's path; dependencies injected
    config.ts            settings from the environment
    request.ts           body parsing, bot checks, cleaning
    clientAddress.ts     viewer address parsing, /64 bucketing, HMAC
    rateLimit.ts         the limits and their order; in-memory store; outage fallback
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
| `RATE_IP_DAILY_MAX`      | Requests per visitor per UTC day.                              | `10`           |
| `RATE_GLOBAL_DAILY_MAX`  | Requests per UTC day, all visitors.                            | `100`          |
| `RATE_EMAIL_DAILY_MAX`   | Confirmations to one email address per UTC day.                | `2`            |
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

Time budget inside those 10 seconds: the four counts are two round trips,
each stopped at 0.75 s, and each of the two sends is stopped at 3 s, so the
worst case is 2 × 0.75 + 2 × 3 = 7.5 s.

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
`RATE_IP_WINDOW_SECONDS` and `RATE_GLOBAL_DAILY_MAX` override that. The two
daily limits are roomier in dev than in production (200 requests per visitor
and 50 confirmations per address); `RATE_IP_DAILY_MAX` and
`RATE_EMAIL_DAILY_MAX` override them, for example `RATE_EMAIL_DAILY_MAX=2` to
see the form's "no email" state on the third request to one address. The
counters are in memory, so restarting the dev server clears them.

## Log events

One JSON object per line. The alarms in `infra/` match these names.

| `event`                       | When                                                         | Also carries                |
| ----------------------------- | ------------------------------------------------------------ | --------------------------- |
| `inquiry.accepted`            | The owner's email was sent.                                  | `programId`, `confirmation`, whether `preferred` and `goals` were filled |
| `inquiry.dropped`             | Taken for a bot; nothing sent.                               | `reason`: `honeypot`, `too_fast` |
| `inquiry.invalid`             | Refused with a 400.                                          | `reason`: `content_type`, `too_large`, `encoding`, `json`, `not_object`, `origin`, `fields` (then `fields`: `name:required`, …) |
| `inquiry.rate_limited`        | A visitor is over the hourly or daily limit.                 | `window`: `hour`, `day`; `retryAfter` |
| `inquiry.global_cap`          | The daily cap is reached.                                    | `retryAfter`                |
| `inquiry.owner_send_failed`   | The owner's email could not be sent; the visitor saw an error. | `error`                   |
| `inquiry.confirmation_failed` | The confirmation could not be sent; the owner has the request. | `error`                   |
| `inquiry.confirmation_skipped` | The confirmation was not attempted; the owner has the request. | `reason`: `recipient_cap` |
| `inquiry.no_client_address`   | No usable viewer address: the request was counted in the shared bucket. | nothing            |
| `inquiry.rate_store_error`    | A count failed and its limit failed open (`stage`, `error`); or the instance's outage allowance is used up and the visitor saw `503` (`fallback`). | `stage`: `ip`, `ip_day`, `global`, `recipient`, with `error`; or `fallback`: `blocked` |
| `inquiry.misconfigured`       | A setting is missing.                                        | `missing`: variable names   |
| `inquiry.error`               | Something unexpected threw; the visitor saw `503`.           | `error`                     |

`inquiry.accepted`, `inquiry.rate_limited` and `inquiry.global_cap` also carry
`sharedBucket: true` when the request had no usable viewer address.

`error` is an error's class name and nothing more. No line ever carries a
name, an email address, anything the visitor typed, or an IP address.
