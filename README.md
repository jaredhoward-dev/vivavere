# Vivavere

The Viva Vere website and the infrastructure for `vivavere.com`.

Viva Vere is a nutrition coaching business. This repo holds three things:

- **The website**, at the repo root: a static site built with SvelteKit,
  Svelte 5 and Tailwind CSS v4. Every page is prerendered to plain files in
  `build/`. There are no accounts, no cookies and no third-party script, font
  or tracker.
- **The booking form's function**, in `api/`: the one piece that runs code on
  a server. The form posts to `/api/inquiry` on the site's own domain; a
  Lambda function behind CloudFront emails the request to the owner and a
  confirmation to the visitor, through Amazon SES. It keeps no database of
  requests, only short-lived rate-limit counters. Why it is built this way:
  [`docs/inquiry-backend.md`](docs/inquiry-backend.md).
- **The infrastructure**, in `infra/`: Terraform for the domain registration
  settings, the mail DNS for `contact@vivavere.com` (hosted on Migadu), the
  site's hosting (a private S3 bucket behind CloudFront), and what the
  function needs (its role, rate-limit table, SES sending identity and
  alarms).

This repo is **public**. Nothing secret or account-specific is committed here:
operator config (`prod.tfvars.sops`, the bootstrap record) and any future
secrets live in the private `jaredhoward-dev/infra-secrets` repo under
`vivavere/`. Values the deploy needs (role, bucket, distribution, the
function's name) are GitHub Actions secrets and variables, not files. The
function holds no stored credential: its role is its permission.

## Layout

| Path | What |
|---|---|
| `src/` | The site. `src/lib/site.ts` holds all the copy and data; `src/lib/components/` the sections; `src/routes/` the pages (`/`, `/privacy/`, `/disclaimer/`). `src/lib/inquiryContract.ts` is the booking form's wire contract, shared with `api/`. |
| `api/` | The booking form's function: the Lambda handler, its tests, its build, and the local stand-in `pnpm dev` serves. See [`api/README.md`](api/README.md). |
| `static/` | Files copied to the site as they are: icons, the social card, `robots.txt`, the web manifest. |
| `brand/` | SVG sources for the logo, icon and social card. `scripts/build_brand.sh` regenerates the exports in `static/` from them. |
| `scripts/` | The brand export script, the built-site checker and the repo guards. |
| `infra/` | Terraform. See [`infra/README.md`](infra/README.md). |
| `docs/` | [`run-locally.md`](docs/run-locally.md), [`deploy.md`](docs/deploy.md) and [`inquiry-backend.md`](docs/inquiry-backend.md), the booking form backend's decision record. |
| `.github/` | CI, the deploy workflow, the secret scan and Dependabot. |

## Quick start

Needs Node 22 or newer. pnpm comes from Corepack at the version `package.json`
pins.

```
corepack enable
```

```
pnpm install
```

```
pnpm dev
```

The dev server is at http://localhost:7780. The booking form works there
against a local stand-in that sends nothing and needs no AWS access. More in
[`docs/run-locally.md`](docs/run-locally.md).

Before opening a PR:

```
pnpm check && pnpm test:scripts && pnpm test && pnpm build
```

## How the site gets deployed

Merging to `main` does not change the live site. Publishing a GitHub Release
does: the deploy workflow builds the site and the function at the release's
tag, replaces the function's code, syncs `build/` to the S3 bucket,
invalidates CloudFront and then checks that `/api/health` answers. The same
workflow can be run by hand, which is also how an earlier release is put back.
Steps, one-time setup, the booking form's first test, rollback and the form's
off switch are in [`docs/deploy.md`](docs/deploy.md).

## CI

Every PR and every push to `main` runs `.github/workflows/ci.yml`:

- `site`: install, `pnpm check`, `pnpm test:scripts`, `pnpm test` (the site's
  tests and the function's), `pnpm build:api` and a check that the function's
  zip holds `index.mjs` alone and stays under 5 MB, `pnpm build`,
  `pnpm test:build`, the CloudFront functions' tests, then a check that the
  built files reference no third-party font or CDN host.
- `terraform`: `fmt`, `validate` and the plan-only tests in `infra/tests/`.
- `secret-scan`: TruffleHog over the change.
- `guards`: the repo guards (`repo-guards.yml`): markdown links,
  `package.json`'s script layout, the one pnpm version.

`CI gate` passes only when all of them do. It is the one required check.

## Other automation

None of these is a required check. The scanners are advisory: their findings
go to the Security tab (code scanning) and do not block a merge on their own.

| Workflow | When | What |
|---|---|---|
| `security.yml` | PR, push to `main`, weekly | CodeQL over the JavaScript/TypeScript and the workflows |
| `supply-chain-scan.yml` | PR, push to `main`, weekly | zizmor (workflow security) and osv-scanner (the lockfile) |
| `terraform.yml` | a change under `infra/` | Trivy scan of the Terraform |
| `scorecard.yml` | push to `main`, weekly | OpenSSF Scorecard |
| `audit.yml` | weekly | `pnpm audit`; keeps a `dependency-audit` issue open while there are findings |
| `secret-scan-sweep.yml` | weekly | TruffleHog over the whole history; opens a `secret-scan` issue if it fails |
| `pr-title-lint.yml` | PR | The title is a conventional commit (`type(scope): subject`) |
| `pr-mergeable.yml` | PR, push to `main` | Says so when a PR conflicts, because `ci.yml` does not run on it then |
| `labeler.yml` | PR | `area:*` labels from the changed paths (`.github/labeler.yml`) |
| `issue-progress.yml` | PR | Labels and ticks the issues named in a PR's `## Issues` section |
| `dependabot-auto-merge.yml` | Dependabot PR | Queues minor and patch npm and Terraform bumps to merge once `CI gate` is green; off until auto-merge is enabled on the repository |
| `claude.yml` | `@claude` comment | Off until the owner sets its variable and secret |

How to contribute is in [`CONTRIBUTING.md`](CONTRIBUTING.md), where to ask for
help in [`SUPPORT.md`](SUPPORT.md), and how to report a vulnerability in
[`SECURITY.md`](SECURITY.md) (privately, never in a public issue).

## Pointers

- Changing copy, prices or programs: `src/lib/site.ts`. `src/lib/site.test.ts`
  fails the build if the copy makes a clinical or scientific claim.
- Changing `/privacy/` or `/disclaimer/`: the owner reviews the text first.
- Adding anything that loads from another host (a font, an embed, analytics):
  update `/privacy/` first, and expect the CloudFront content security policy
  in `infra/site.tf` to block it until that is changed too.
- Changing what the booking form collects, sends or logs: `/privacy/`
  describes all three, so it changes in the same PR. The form's fields and
  limits are in `src/lib/inquiryContract.ts`, the function in
  [`api/`](api/README.md).
- The form is being abused, or an alarm email arrived:
  [`docs/deploy.md` § Switch the booking form off](docs/deploy.md#switch-the-booking-form-off)
  and [`infra/README.md` § Alarms](infra/README.md#alarms).
- Infrastructure, mail and bring-up order: [`infra/README.md`](infra/README.md).
- Contact: `contact@vivavere.com`.
