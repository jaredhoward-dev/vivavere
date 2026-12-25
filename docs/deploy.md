# Deploy

The live site changes when a GitHub Release is published, and at no other
time. Merging to `main` only runs CI.

The workflow is `.github/workflows/deploy.yml`. It has two jobs:

1. **build** installs dependencies and runs the same checks, build and
   assertions as CI's `site` job. It has a read-only token and no AWS access.
2. **deploy** runs in the `release` environment. It takes the built files from
   the first job, signs in to AWS through GitHub OIDC as the deploy role (no
   access key is stored anywhere), uploads the files to the S3 bucket and
   invalidates `/*` on the CloudFront distribution.

The upload runs in this order, so a page never names a file that is not there:
the hashed bundles first, then the pages and every other file, then the
deletion of whatever the new build no longer has, then the invalidation. Pages
and other files with fixed names are uploaded on every deploy, changed or not.

Cache headers set by the upload:

| Files | `Cache-Control` | Why |
|---|---|---|
| `_app/immutable/**` | `public, max-age=31536000, immutable` | The file name contains a content hash, so a changed file has a new URL. |
| `*.png`, `*.ico`, `*.svg` outside `_app/immutable/` (icons, `og.png`) | `public, max-age=86400` | The URL stays the same, but these rarely change and a day-old copy breaks nothing. |
| Everything else (pages, `sitemap.xml`, `robots.txt`, `site.webmanifest`, `_app/version.json`) | `no-cache` | The URL stays the same across deploys, so browsers revalidate before each use. |

## One-time setup (owner)

These change AWS resources and repository settings, so they are the repo
owner's steps. This section is the whole procedure;
[`infra/README.md` § Website hosting](../infra/README.md#website-hosting) holds
the Terraform commands it refers to.

**The order matters.** Steps 1 and 2 come before the Terraform apply in step 4,
and the `Deploy` workflow must not run (no published release, no manual run)
until step 1 is done. Each step says why.

GitHub's menus move now and then. If a label below is not where it says, look
for the same words nearby.

### 1. Create the `release` environment, with its rule

Repository → Settings → Environments → New environment.

- **Name:** exactly `release` (it is `var.github_deploy_environment` in
  `infra/`).
- **Deployment branches and tags:** choose "Selected branches and tags", then
  add the branch `main` and the tag pattern `v*`.
- **Required reviewers:** recommended. Tick it and add yourself, as on this
  repository's `production` environment. Each deploy then waits for an
  approval. Leave "Prevent self-review" unticked if you are the only reviewer.

Why first: the deploy role trusts any job in this repository that runs in an
environment named `release`, and nothing else about the job. The rule on the
environment is the only thing that limits which branches and tags can be such
a job. If the workflow runs before the environment exists, GitHub creates it
with no rule at all, and from then on a workflow on any branch that names
`environment: release` could sign in as the role.

If `release` is already listed under Environments, open it and check it has the
rule above. Add what is missing before going on.

### 2. Protect `v*` tags with a ruleset

Repository → Settings → Rules → Rulesets → New ruleset → New tag ruleset.

- **Ruleset name:** `release tags`.
- **Enforcement status:** Active.
- **Bypass list:** add the "Repository admin" role.
- **Target tags:** Add target → Include by pattern → `v*`.
- **Rules:** tick "Restrict creations", "Restrict updates" and "Restrict
  deletions".

Why: the environment lets any `v*` tag deploy, and a tag can point at any
commit, including one that never went through review or `main`. Without this
ruleset, anyone with write access could push such a tag and deploy it. With
it, only an admin can create, move or delete a `v*` tag.

### 3. Check for a GitHub OIDC provider

[`infra/README.md` § 1. Check for a GitHub OIDC provider](../infra/README.md#1-check-for-a-github-oidc-provider-once).

### 4. Apply the Terraform

First look at Settings → Environments once more: `release` is there, with the
branch `main` and the tag pattern `v*`. The apply creates the deploy role, and
the role is only as narrow as that rule.

Then follow
[`infra/README.md` § 2. Apply](../infra/README.md#2-apply). It creates the
bucket, the distribution, the certificate, the DNS records and the deploy
role.

### 5. Set the environment's secrets and variable

| Kind | Name | Terraform output | Required |
|---|---|---|---|
| secret | `AWS_DEPLOY_ROLE_ARN` | `site_deploy_role_arn` | yes |
| secret | `SITE_BUCKET` | `site_bucket_name` | yes |
| variable | `CLOUDFRONT_DISTRIBUTION_ID` | `site_distribution_id` | yes |
| variable | `AWS_REGION` | none | no; the workflow uses `us-east-1` when it is unset |

The first two are not credentials, but both contain the AWS account ID and this
repository's workflow logs are public. GitHub replaces a secret's value with
`***` everywhere in a log; it prints a variable's value as it is. The
distribution ID and the region identify nothing private, so they are variables.

Run these from `infra/` in a checkout of this repository. For each secret,
print the value, then run `gh secret set`: it asks for the value with a
"Paste your secret" prompt. Paste the printed value there and press Enter.
Typed at the prompt, the value never becomes part of a command, so it stays out
of the shell history.

```
AWS_PROFILE=vivavere terraform output -raw site_deploy_role_arn
```

```
gh secret set AWS_DEPLOY_ROLE_ARN --env release
```

```
AWS_PROFILE=vivavere terraform output -raw site_bucket_name
```

```
gh secret set SITE_BUCKET --env release
```

`-raw` prints no line break after the value, so the shell prompt follows it on
the same line. Copy only the value. Clear the terminal afterwards if its
scrollback is saved or shared.

The variable is not sensitive, and this command fills it in without showing it:

```
gh variable set CLOUDFRONT_DISTRIBUTION_ID --env release --body "$(AWS_PROFILE=vivavere terraform output -raw site_distribution_id)"
```

Check the names (values of secrets are never shown):

```
gh secret list --env release
```

```
gh variable list --env release
```

Until all three are set, a run fails in the deploy job's first step, names what
is missing and makes no AWS call.

## Publish

1. Merge what should go live into `main` and wait for `CI gate` to pass there.
2. Cut a release from `main` with a new `v` tag. In the browser: Releases →
   Draft a new release → choose a new tag such as `v1.2.0` on `main` → Publish
   release. Or from a terminal:

   ```
   gh release create v1.2.0 --target main --generate-notes
   ```

3. Publishing starts the `Deploy` workflow. Watch it under Actions, or:

   ```
   gh run watch
   ```

A draft release does not deploy. A pre-release does once it is published.

To deploy `main` without cutting a release: Actions → Deploy → Run workflow,
with `main` selected.

## Verify

1. The run is green, and its summary names the tag and commit that went out.
2. The site answers, with the security headers CloudFront adds:

   ```
   curl -sI https://vivavere.com/
   ```

   Expect `HTTP/2 200`, `cache-control: no-cache` and a
   `content-security-policy` header.

3. The build on the site is the one just deployed. This file changes with
   every build:

   ```
   curl -s https://vivavere.com/_app/version.json
   ```

4. `www` redirects to the apex:

   ```
   curl -sI https://www.vivavere.com/
   ```

   Expect a `301` with `location: https://vivavere.com/`.

5. Open the site in a browser and reload once. The invalidation finishes on
   its own a minute or two after the workflow does; an old page in that window
   is expected.

## Roll back

Redeploy the last good release. Nothing is restored by hand: the workflow
rebuilds that tag and uploads it, which also deletes files only the bad
release had.

- In the browser: Actions → Deploy → Run workflow → under "Use workflow from",
  open the Tags tab and pick the earlier tag (for example `v1.1.0`) → Run
  workflow.
- Or from a terminal:

  ```
  gh workflow run deploy.yml --ref v1.1.0
  ```

The run uses the workflow file as it was at that tag, so the tag must be one
that already contained `deploy.yml`. For an older tag, fix forward instead:
revert the bad change on `main` and publish a new release.

Then verify as above.

If a rebuild is not possible, the bucket keeps every overwritten or deleted
object for 30 days. Restoring from those versions is described in
[`infra/README.md` § Rolling back](../infra/README.md#rolling-back).

## When a deploy fails

| Where it stops | Likely cause |
|---|---|
| build job | The same failure CI would show: a type error, a failing test, a third-party reference in the build. Fix on `main`, release again. |
| "Require the deploy secrets and variables" | A secret or the variable is missing from the `release` environment. The error names it. |
| "Assume the deploy role" with `Not authorized to perform sts:AssumeRoleWithWebIdentity` | The job's identity does not match the role's trust policy: the environment is not named `release`, the repository was renamed, transferred or recreated, the Terraform has not been applied, or the `AWS_DEPLOY_ROLE_ARN` secret holds something other than the role's ARN. |
| A deploy waits and never starts | The environment has required reviewers and is waiting for an approval. |
| The deploy job fails at once, before any step | The environment's branch and tag rule does not allow the ref the run was started from. |
| An upload step with `AccessDenied` | The `SITE_BUCKET` secret names a bucket other than the one the role may write to. |
| "Invalidate CloudFront" with `AccessDenied` | `CLOUDFRONT_DISTRIBUTION_ID` is not the distribution the role may invalidate. |

A deploy that fails partway can be run again as it is: every step is safe to
repeat, and nothing is deleted until all the new files are up.

Running an older run's deploy job again (Actions → that run → Re-run jobs)
puts that older build back, pages and bundles together, for as long as its
build artifact is kept (7 days). To go back to an earlier release on purpose,
use [Roll back](#roll-back), which rebuilds from the tag.
