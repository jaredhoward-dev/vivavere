# Vivavere

Public repo. Three things live here: the Viva Vere website (repo root, a
nutrition coaching business's static site), the booking form's function
(`api/`, a Lambda function CloudFront routes `/api/*` to) and the Terraform
for `vivavere.com` (`infra/`: domain settings, Migadu mail DNS, the site's
S3 + CloudFront hosting, the function's role, table, SES identity and alarms).

- **Never commit secrets or operator config here.** Filled `*.tfvars`,
  `backend.config` (embeds the AWS account ID) and any `*.sops*` file are
  gitignored. The canonical copies live in `~/github/infra-secrets/vivavere/`.
- AWS account `Vivavere` (slug `vivavere`, SSO profile `vivavere`), created
  in-org by `~/github/templates/scripts/new-project-account.sh vivavere` with
  `create_subdomain = false` — it owns `vivavere.com` itself.
- The domain is registered by hand in the Route 53 console, never by Terraform
  (`infra/domain.tf` explains why).
- Mailboxes run on the estate's shared Migadu account, and the apex SPF
  authorizes Migadu alone. Two mailboxes: `ops@` for machine mail (the
  developer reads it; role addresses and `bookings@` are aliases to it) and
  `koa@` for the owner and the business's clients (`contact@`, the published address, is
  an alias to it). Layout: `infra/README.md` § 5. Amazon SES also sends, for the booking form only,
  as `bookings@`: it signs with its own DKIM keys and uses the envelope domain
  `send.vivavere.com`, which has its own SPF. Never add SES to the apex SPF
  and never add a second `_dmarc` record (`infra/ses.tf` explains).
- Before changing infra: `cd infra && terraform fmt -check && terraform validate && terraform test`.

## Website

- Stack: SvelteKit 3, Svelte 5, Tailwind v4, adapter-static, every page
  prerendered to `build/`. pnpm 10 (pinned in `packageManager`), Node 22+.
  SvelteKit's config is in `vite.config.ts`; the Tailwind theme is in
  `src/app.css`.
- **All copy lives in `src/lib/site.ts`** (programs, prices, FAQ, nav).
  Components render it; don't hard-code text in them.
- **First-party only.** No third-party scripts, fonts, embeds or trackers
  unless `/privacy/` is updated first. Fonts are self-hosted from `@fontsource`.
  CI greps `build/` for font and CDN hosts, and the CSP in `infra/site.tf`
  allows only the site itself.
- **Coaching, not medical.** No clinical or scientific claims in any copy.
  `src/lib/site.test.ts` enforces a banned-word list; reword the copy, don't
  trim the list.
- `/privacy/` and `/disclaimer/` are legal pages: any change to them needs the
  owner's review before merge. Say so in the PR.
- Commands: `pnpm dev` (port 7780), `pnpm preview` (8880), `pnpm build:api`
  (the function's zip), and before a PR
  `pnpm check && pnpm test:scripts && pnpm test && pnpm build`.
- Deploys are release-gated: merging to `main` deploys nothing; publishing a
  GitHub Release runs `.github/workflows/deploy.yml` (`docs/deploy.md`), which
  ships the function's code first, then the pages, then checks `/api/health`.
- Brand assets in `static/` are generated from `brand/*.svg`: edit the source,
  then run `bash scripts/build_brand.sh` and commit both.
- A new CI job goes in `ci-gate`'s `needs`. No `paths:` filters in `ci.yml`:
  `CI gate` is the required check and must report on every PR.

## Booking form backend

The form posts JSON to same-origin `/api/inquiry`; the function (`api/`)
emails the owner and confirms to the visitor through SES. Detail:
`api/README.md`; reasons and sources: `docs/inquiry-backend.md`.

- **The API never answers 403 or 404.** CloudFront swaps both, on every
  route, for the site's HTML 404 page. Unknown paths get a JSON `400`.
- **The confirmation email never contains visitor-typed text.** Anyone can
  type someone else's address. It carries fixed wording and the program's
  name from `site.ts`, looked up by id: not the visitor's name, not a price
  (`api/src/messages.ts`). Don't add a field to it.
- **No personal data in logs:** no name, address, typed text or IP, and an
  error's class name, never its message (`api/src/log.ts`).
- **The wire contract is `src/lib/inquiryContract.ts`.** The form and the
  function both validate with it; change fields and limits there, not in
  either side.
- **The function ships before the pages**, so for a moment old pages post to
  new code: a release that changes the form's payload keeps the function
  accepting the previous shape as well.
- Renaming a log event in `api/src/log.ts` means renaming its metric filter
  in `infra/alarms.tf`, or that alarm watches nothing.
- `pnpm dev` serves `/api/*` itself with a mailer that only prints; nothing
  local needs AWS. Terraform creates the function with a placeholder and
  ignores its code afterwards; only the deploy workflow ships code.
- Changing what the form collects, sends, stores or logs changes `/privacy/`
  in the same PR (owner review).

## Repo conventions

Detail and reasons: `CONTRIBUTING.md`.

- `ci.yml` is the only workflow with a job named `CI gate`. Never add a
  second (a docs-only companion would go green before the real jobs finish).
- The scanners (`security.yml`, `supply-chain-scan.yml`, `terraform.yml`,
  `scorecard.yml`) are advisory and stay out of `ci-gate`'s `needs`.
- PR titles are conventional commits (`type(scope): subject`, lowercase
  subject, no trailing period); `pr-title-lint.yml` checks them. PRs are
  squash-merged.
- A PR body names its issues under `## Issues` (`Fixes #N`, or `Part of #N`
  plus the exact checkbox lines); `issue-progress.yml` reads it.
- Workflows: every action pinned to a full SHA with a `# vX.Y.Z` comment,
  top-level `permissions: contents: read` or `{}`, `persist-credentials: false`
  on checkouts, a timeout on every job, no `${{ }}` inside `run:`.
- Repository settings (rulesets, required checks, environments, secrets,
  variables) are the owner's: put the wanted setting in the PR body.
- Vulnerabilities are reported privately (`SECURITY.md`), never in an issue.
