# Contributing

How to work in this repo. The rules are stated briefly in `CLAUDE.md`; this
file is the detail and the reasons behind them. Local setup is in
[`docs/run-locally.md`](docs/run-locally.md), deploying in
[`docs/deploy.md`](docs/deploy.md), and the infrastructure in
[`infra/README.md`](infra/README.md).

## Before you start

- Open an issue (or comment on an existing one) describing what you want to
  change. For anything non-trivial, get rough agreement on the approach first:
  it's easier to redirect a sentence than a 500-line diff.
- Look at recent commits in the area you're touching for style cues.
- This is a business's website. Its copy, prices and legal pages are the
  owner's to decide: a change to the text of `/privacy/` or `/disclaimer/`
  needs the owner's review before merge, and no copy may make a clinical or
  scientific claim (`src/lib/site.test.ts` enforces a word list; reword the
  copy, don't trim the list).

## Git workflow

### Every change is a PR from its own branch

`main` is protected: a pull request is required, and the single required
status check is **`CI gate`**. A green `CI gate` is the merge gate; review is
a quality practice on top of it.

```
git fetch origin
```

```
git switch -c <type>/<slug> origin/main
```

- Cut the branch from `origin/main`, not from a local `main` that may be
  behind.
- Keep branches short-lived, one piece of work each.
- Merging to `main` deploys nothing. The live site changes only when a
  release is published (`docs/deploy.md`).

### PR titles

Conventional commits: `<type>(<scope>): <subject>`, scope optional. The type
is one of `feat fix chore docs refactor test perf ci build revert`; there is
**no `style`** (retitle a formatting-only PR `chore:` or `refactor:`). The
subject starts lowercase, doesn't end with a period, and stays under about 70
characters. `.github/workflows/pr-title-lint.yml` fails anything else. The
most common failure is the scope in the type's place (`site: …` instead of
`fix(site): …`). PRs are squash-merged, so the title becomes the commit on
`main`.

### Commits

- Commit each discrete piece as you finish it. A new module and its tests are
  one commit; a bug fix and its pinning test are one commit; a refactor is
  separate from the feature that motivated it.
- Write the subject in the same conventional format as the PR title.
- No `Co-Authored-By` or "Generated with" trailer in commits or PR bodies.

### Keeping a PR branch current

- **After the first push, merge `origin/main` into the branch; don't rebase
  and force-push.** The merge commit never reaches `main`, because the squash
  merge turns the whole PR into one commit. Rebasing is fine before the first
  push.
- **Resolve conflicts first, not last.** `ci.yml` runs on `pull_request`,
  which builds the merge ref; GitHub can't compute one for a conflicting PR,
  so **no `ci.yml` run is created at all**. The PR still shows a few green
  checks (title lint, labels) and reads as healthy.
  `.github/workflows/pr-mergeable.yml` adds a red "CI ran on this PR" check in
  that state. After pushing a resolution, confirm `ci.yml` actually started.

## Tests and docs are part of the change

A change that touches code also touches its tests and its docs. If something
is genuinely untestable (configuration, pure styling, a one-line constant),
say so in the PR description.

- All copy lives in `src/lib/site.ts`; components render it. Don't hard-code
  text in a component.
- The booking form's function is in `api/`, with its tests beside the code;
  they run in `pnpm test`. The form and the function share one wire contract,
  `src/lib/inquiryContract.ts`. The rules that keep the form safe to run (no
  visitor text in the confirmation email, no personal data in logs, never a
  `403` or `404` from the API, the function keeps accepting the previous
  payload) are in `CLAUDE.md` § Booking form backend, and a change to what
  the form collects, sends or logs changes `/privacy/` in the same PR.
- The site is first-party only: no third-party script, font, embed or tracker
  unless `/privacy/` is updated first. CI searches the built files for font
  and CDN hosts, and the content security policy in `infra/site.tf` allows
  only the site itself.
- When a test fails, either the test is wrong (fix the test) or the site is
  (fix the site). Don't loosen an assertion, raise a timeout or skip a test
  to get a green check.

## Running the checks locally

The same steps CI runs, in the same order:

```
pnpm check && pnpm test:scripts && pnpm test && pnpm build
```

CI also bundles the function and checks the built site; after a change under
`api/` or to the build, run those too:

```
pnpm build:api && pnpm test:build
```

Nothing here needs an AWS account: the function's tests use fakes, and
`pnpm dev` serves the form's backend locally without sending anything
(`docs/run-locally.md`).

For a change under `infra/`:

```
cd infra && terraform fmt -check && terraform validate && terraform test
```

The repo's own guards (markdown links, `package.json` script layout, the one
pnpm version) need only Node:

```
node scripts/ci-guards/check_doc_links.mjs
```

```
node --test scripts/ci-guards/*.test.mjs scripts/git-hooks/*.test.mjs
```

### Git hooks

The hooks live in `.githooks/`. `scripts/git-hooks/install.mjs` points git's
`core.hooksPath` at them; as the root `prepare` script it runs on every
`pnpm install`, so there is nothing else to set up. If the
[pre-commit](https://pre-commit.com/) framework is installed, the hooks also
run `.pre-commit-config.yaml`: gitleaks over the staged changes, plus a few
file checks (merge-conflict markers, large files, trailing whitespace, YAML
and JSON syntax). Don't run `pre-commit install`: it refuses while
`core.hooksPath` is set, and the hooks already call it. To run everything by
hand:

```
pre-commit run --all-files
```

Don't bypass the hooks with `--no-verify`.

## Opening a PR

- Title: the conventional format above.
- Description: fill in `.github/pull_request_template.md`; ticking each box
  is a prompt to think the item through.
- Issues: name them in the description's `## Issues` section. `Fixes #N` when
  the PR finishes an issue; `Part of #N` and the exact checkbox lines it
  completes when it does part of one. `.github/workflows/issue-progress.yml`
  labels a `Part of` issue `in-flight` while the PR is open and ticks those
  boxes when it merges; a line that matches no checkbox is reported on the
  issue, not ticked.
- Open it as a **draft** to park unfinished work, and say in the description
  what is left.

## Before merge

Besides a green `CI gate`:

- **Every review conversation is resolved**, including the code-scanning
  bot's.
- **No open code-scanning alert on the PR.** CodeQL, Trivy, zizmor and
  osv-scanner post their findings to code scanning. They are advisory, so a
  finding does not turn `CI gate` red; read them anyway. Fix a real alert at
  the source; a false positive is dismissed by the owner with its reason.
- PRs are squash-merged. Merging is the owner's call.

## Root package.json scripts

The `scripts` block in `package.json` is the single entry point for every
recurring task, in one format:

- **Group scripts with comment keys**: a `"//-- <group> --": "<one-line
  description>"` divider above each cluster. The description carries the
  load-bearing facts (ports, prerequisites, doc pointers).
- **Verb-first, colon-separated names** whose first word is the group's:
  `dev`, `build`, `check`, `test`, `test:scripts`, `test:build`.
- **One-liners only.** Anything longer goes in a file under `scripts/`.
- **A new script joins an existing group** (or adds a divider in the right
  place), never appended ungrouped at the bottom.
- `pnpm test:scripts` validates the block, and CI runs it.

**One pnpm version:** it is pinned once, as `packageManager` in
`package.json`, which Corepack and `pnpm/action-setup` both read. A workflow
never repeats it as `with: version:`: two versions fail the step before
anything runs.

## GitHub Actions

- Every action is pinned to a full commit SHA with a `# vX.Y.Z` comment.
  Dependabot keeps the pins current; an Actions bump always gets a human
  review.
- Workflows start from `permissions: contents: read` (or `{}`) and add scopes
  per job. Checkouts set `persist-credentials: false`. Untrusted values (a PR
  title, a branch name) reach a script through `env:`, never through
  `${{ }}` inside `run:`.
- **`CI gate` has exactly one emitter, `ci.yml`.** A new CI job goes in
  `ci-gate`'s `needs`. `ci.yml` has no `paths` or `paths-ignore` filter, and
  no other workflow may define a job named `CI gate`: a second, trivially
  green one would let a PR merge while the real jobs are still running.
- The scanners (`security.yml`, `supply-chain-scan.yml`, `terraform.yml`,
  `scorecard.yml`) are advisory and stay out of `ci-gate`'s `needs`. Making
  one blocking is a change to the code-scanning ruleset, which is the
  owner's.

## Security findings

If you discover a vulnerability, **do not** open a public issue or PR. Report
it privately as described in [`SECURITY.md`](SECURITY.md).
