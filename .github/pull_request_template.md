<!-- Title: a conventional commit — `type(scope): subject`, lowercase subject,
     no trailing period (pr-title-lint enforces it; it becomes the squash
     commit). A PR with merge conflicts runs no ci.yml, so a missing
     `CI gate` there is expected — merge origin/main in, then confirm CI
     actually started. -->

## Summary

<!-- 1–3 sentences on what this PR does and why. -->

## Issues

<!-- `Fixes #N` when this PR finishes an issue; GitHub closes it on merge.
     `Part of #N` when it does some of an issue's checklist, followed by the
     exact checkbox lines it completes, one `- ` line each. While the PR is
     open the issue-progress workflow labels the issue `in-flight` and links
     the PR; when it merges, it ticks those boxes and removes the label.
     Example:
       Part of #12
       - Add the export button -->

## Changes

<!-- Bulleted list of the visitor-visible or developer-visible changes. -->

-
-

## Surface touched

- [ ] Copy, prices or programs (`src/lib/site.ts`)
- [ ] Pages / components (`src/routes/`, `src/lib/components/`)
- [ ] Legal pages (`src/routes/privacy/`, `src/routes/disclaimer/`): needs the owner's review before merge
- [ ] Styles / build config (`src/app.css`, `vite.config.ts`, `tsconfig.json`, `package.json`)
- [ ] Brand and static assets (`brand/`, `static/`)
- [ ] Infrastructure (`infra/`)
- [ ] CI / GitHub Actions (`.github/`)
- [ ] Scripts and guards (`scripts/`, `.githooks/`)
- [ ] Docs only

## Site safety checklist

<!-- Tick what applies. Leave a row unticked if it genuinely doesn't apply,
     but don't delete it, so the next reviewer can see you considered it. -->

- [ ] No third-party script, font, embed, pixel or tracker added (or: `/privacy/` and the content security policy in `infra/site.tf` are updated in this PR)
- [ ] No clinical or scientific claim in any copy (`src/lib/site.test.ts` passes without trimming its word list)
- [ ] No text hard-coded in a component: copy lives in `src/lib/site.ts`
- [ ] No secret, account ID, filled `*.tfvars`, `backend.config` or private address in any committed file
- [ ] Assets in `static/` that come from `brand/` were regenerated with `bash scripts/build_brand.sh`, and both are committed
- [ ] Infra changes: the plan was read, and nothing is destroyed or replaced that should not be (or: no infra change)
- [ ] New or changed workflow: actions pinned to a full SHA, least-privilege `permissions`, and no second job named `CI gate`

## Docs

- [ ] Docs that describe the changed behaviour are updated in this PR (or: none do)

## Test plan

<!-- The commands you ran for the area you changed. CI runs the full set. -->

- [ ] `pnpm check && pnpm test:scripts && pnpm test && pnpm build` pass locally
- [ ] Infra: `terraform fmt -check && terraform validate && terraform test` pass in `infra/` (or: no infra change)
- [ ] Screenshots attached for visible changes

<!-- Commands run / walkthrough notes: -->
