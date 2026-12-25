# Vivavere

Public repo. Two things live here: the Viva Vere website (repo root, a
nutrition coaching business's static site) and the Terraform for `vivavere.com`
(`infra/`: domain settings, Migadu mail DNS, the site's S3 + CloudFront hosting).

- **Never commit secrets or operator config here.** Filled `*.tfvars`,
  `backend.config` (embeds the AWS account ID) and any `*.sops*` file are
  gitignored. The canonical copies live in `~/github/infra-secrets/vivavere/`.
- AWS account `Vivavere` (slug `vivavere`, SSO profile `vivavere`), created
  in-org by `~/github/templates/scripts/new-project-account.sh vivavere` with
  `create_subdomain = false` — it owns `vivavere.com` itself.
- The domain is registered by hand in the Route 53 console, never by Terraform
  (`infra/domain.tf` explains why).
- Mail runs on the estate's shared Migadu account. Only Migadu sends today, so
  the apex SPF authorizes Migadu alone.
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
- Commands: `pnpm dev` (port 7780), `pnpm preview` (8880), and before a PR
  `pnpm check && pnpm test:scripts && pnpm test && pnpm build`.
- Deploys are release-gated: merging to `main` deploys nothing; publishing a
  GitHub Release runs `.github/workflows/deploy.yml` (`docs/deploy.md`).
- Brand assets in `static/` are generated from `brand/*.svg`: edit the source,
  then run `bash scripts/build_brand.sh` and commit both.
- A new CI job goes in `ci-gate`'s `needs`. No `paths:` filters in `ci.yml`:
  `CI gate` is the required check and must report on every PR.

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
