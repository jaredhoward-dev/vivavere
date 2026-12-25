# Vivavere

The Viva Vere website and the infrastructure for `vivavere.com`.

Viva Vere is a nutrition coaching business. This repo holds two things:

- **The website**, at the repo root: a static site built with SvelteKit,
  Svelte 5 and Tailwind CSS v4. Every page is prerendered to plain files in
  `build/`. There is no server, no database and no third-party script, font or
  tracker.
- **The infrastructure**, in `infra/`: Terraform for the domain registration
  settings, the mail DNS for `contact@vivavere.com` (hosted on Migadu), and the
  site's hosting (a private S3 bucket behind CloudFront).

This repo is **public**. Nothing secret or account-specific is committed here:
operator config (`prod.tfvars.sops`, the bootstrap record) and any future
secrets live in the private `jaredhoward-dev/infra-secrets` repo under
`vivavere/`. Values the deploy needs (role, bucket, distribution) are GitHub
Actions variables, not files.

## Layout

| Path | What |
|---|---|
| `src/` | The site. `src/lib/site.ts` holds all the copy and data; `src/lib/components/` the sections; `src/routes/` the pages (`/`, `/privacy/`, `/disclaimer/`). |
| `static/` | Files copied to the site as they are: icons, the social card, `robots.txt`, the web manifest. |
| `brand/` | SVG sources for the logo, icon and social card. `scripts/build_brand.sh` regenerates the exports in `static/` from them. |
| `scripts/` | The brand export script and a check on `package.json`'s script layout. |
| `infra/` | Terraform. See [`infra/README.md`](infra/README.md). |
| `docs/` | [`run-locally.md`](docs/run-locally.md) and [`deploy.md`](docs/deploy.md). |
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

The dev server is at http://localhost:7780. More in
[`docs/run-locally.md`](docs/run-locally.md).

Before opening a PR:

```
pnpm check && pnpm test:scripts && pnpm test && pnpm build
```

## How the site gets deployed

Merging to `main` does not change the live site. Publishing a GitHub Release
does: the deploy workflow builds the site at the release's tag, syncs `build/`
to the S3 bucket and invalidates CloudFront. The same workflow can be run by
hand, which is also how an earlier release is put back. Steps, one-time setup
and rollback are in [`docs/deploy.md`](docs/deploy.md).

## CI

Every PR and every push to `main` runs `.github/workflows/ci.yml`:

- `site`: install, `pnpm check`, `pnpm test:scripts`, `pnpm test`,
  `pnpm build`, then a check that the built files reference no third-party
  font or CDN host.
- `terraform`: `fmt`, `validate` and the plan-only tests in `infra/tests/`.
- `secret-scan`: TruffleHog over the change.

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
- Infrastructure, mail and bring-up order: [`infra/README.md`](infra/README.md).
- Contact: `contact@vivavere.com`.
