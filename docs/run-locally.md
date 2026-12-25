# Run the site locally

## What you need

- **Node 22 or newer** (`engines.node` in `package.json`). CI and the deploy
  build use Node 22.
- **pnpm 10**, at the exact version in `package.json`'s `packageManager`
  field (`pnpm@10.33.2` at the time of writing). Two ways to get it:
  - Corepack, which ships with Node and reads that field:

    ```
    corepack enable
    ```

    After that, `pnpm` in this folder is the pinned version.
  - Or without installing anything, prefix each command with npx:

    ```
    npx --yes pnpm@10.33.2 install
    ```

Nothing else: no database, no accounts, no AWS access and no environment
variables you have to set. The booking form's backend runs locally too, as a
stand-in that sends nothing ([below](#the-booking-form-locally)). The
Terraform in `infra/` is separate and has its own instructions in
[`../infra/README.md`](../infra/README.md).

## Install

```
pnpm install
```

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Dev server with live reload at http://localhost:7780. It also answers `/api/*` with the booking form's local backend. |
| `pnpm build` | Production build: every page prerendered into `build/` |
| `pnpm build:api` | Bundles the booking form's function into `api/dist/index.mjs` and `api/dist/inquiry.zip`, the file a deploy hands to Lambda |
| `pnpm preview` | Serves the built `build/` at http://localhost:8880, with the same local backend. Run `pnpm build` first. |
| `pnpm check` | Type and Svelte diagnostics (`svelte-check`), for `src/` and `api/` |
| `pnpm test` | Unit tests (Vitest) for the site and the function, including the copy rules in `src/lib/site.test.ts` |
| `pnpm test:scripts` | Checks the script layout of `package.json` |
| `pnpm test:build` | Checks the built `build/`: head tags, internal links and anchors, the sitemap, no third-party requests. Run `pnpm build` first. |

## Ports

| Port | Used by |
|---|---|
| 7780 | `pnpm dev` |
| 8880 | `pnpm preview` |

Both are set in `package.json`. If a port is taken, Vite picks the next free
one and prints the address it chose.

## The booking form locally

The form posts to `/api/inquiry` on its own origin. In production CloudFront
routes that to a Lambda function (`api/`). Locally, `pnpm dev` and
`pnpm preview` answer it themselves (`api/dev/vitePlugin.ts`), running the
function's real handler with two parts swapped:

- **The mailer only prints.** Nothing is sent to anyone. Each email the
  function would send becomes one line in the terminal, with addresses
  masked:

  ```
  inquiry console mailer: owner to o…@example.com, reply-to a…@example.com, 412 characters (not sent)
  ```

  The owner's line is followed by one for the confirmation, which also shows
  its subject. The function's own log lines (`{"event":"inquiry.accepted",…}`)
  appear there too; none carries a name, an address or anything typed.
- **The counters are in memory.** They reset when the server restarts. The
  local limit is 30 requests an hour per visitor, so trying the form over and
  over does not lock you out, and the daily limits are roomier than
  production's too (`api/README.md` § Local development lists them and how to
  override each). Restart the server to start again.

Validation, the bot checks and the answers are production's. One of them
matters while testing: a request submitted less than two seconds after the
form opened is taken for a bot's, answered as a success, and not "sent".

No AWS account, profile or credential is involved, and none of this is in
`pnpm build`'s output.

To see the form's other states, start the dev server with `INQUIRY_DEV_MODE`:

| `INQUIRY_DEV_MODE` | What the form gets |
|---|---|
| (unset) | Success, with a confirmation "sent" |
| `fail` | The owner's email could not be sent: the failure notice |
| `noconfirm` | Success, but the confirmation could not be sent: no line saying an email is on its way |
| `rate` | The visitor is over the limit: the "try again later" notice |
| `slow` | The normal answer, three seconds later: the sending state |

```
INQUIRY_DEV_MODE=fail pnpm dev
```

The offline notice needs no switch: turn the browser's network off (the
developer tools can) and submit.

The function's tests are part of `pnpm test` (`api/**/*.test.ts`); they use
fakes for SES and DynamoDB and make no network call. To run only those:

```
pnpm test api
```

`pnpm build:api` prints the zip's hash. The zip is reproducible: the same
commit gives the same hash, which is how a deploy knows whether the live code
is already this build's. More in [`../api/README.md`](../api/README.md).

## Before a PR

The same steps CI runs first, in the same order:

```
pnpm check && pnpm test:scripts && pnpm test && pnpm build
```

CI also runs `pnpm build:api` and checks the zip (`pnpm test` already runs
that build once, in `api/build.test.ts`), and `pnpm test:build` after the
build. It then searches `build/` for `fonts.googleapis`, `fonts.gstatic` and
`cdn.tailwindcss` and fails on a match. To run that check yourself after a
build:

```
grep -rInE 'fonts\.googleapis|fonts\.gstatic|cdn\.tailwindcss' build/
```

No output means it passes.

## Checking the build the way it is served

`pnpm preview` serves `build/` as plain files, which is close to production.
Three things differ there, all handled by CloudFront (`infra/site.tf`): `www.`
redirects to the apex, the security headers (including the content security
policy) are added at the edge, and `/api/*` goes to the real function instead
of the local stand-in. A resource the policy would block still loads in the
preview.

## Brand assets

The icons and the social card in `static/` are generated from the SVG sources
in `brand/` and committed. After editing a source, regenerate them:

```
bash scripts/build_brand.sh
```

It needs Inkscape 1.x, ImageMagick 7 (`magick`), fontconfig and python3, plus
`node_modules` installed (it reads the fonts from there). The build and CI
never run it.
