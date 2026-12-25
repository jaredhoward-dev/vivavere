# Deploy

The live site changes when a GitHub Release is published, and at no other
time. Merging to `main` only runs CI.

The workflow is `.github/workflows/deploy.yml`. It has two jobs:

1. **build** installs dependencies and runs the same checks and build as CI.
   It has a read-only token and no AWS access.
2. **deploy** runs in the `release` environment. It takes the built files from
   the first job, signs in to AWS through GitHub OIDC as the deploy role (no
   access key is stored anywhere), syncs the files to the S3 bucket and
   invalidates `/*` on the CloudFront distribution.

Cache headers set by the sync:

| Files | `Cache-Control` | Why |
|---|---|---|
| `_app/immutable/**` | `public, max-age=31536000, immutable` | The file name contains a content hash, so a changed file has a new URL. |
| Everything else (pages, icons, `sitemap.xml`, `robots.txt`) | `no-cache` | The URL stays the same across deploys, so browsers revalidate before each use. |

## One-time setup (owner)

These change AWS resources and repository settings, so they are the repo
owner's steps. The workflow is safe to merge before they are done: until the
variables exist, a run fails in the deploy job's first step, names the missing
variables and makes no AWS call.

1. **Apply the Terraform.** Follow
   [`infra/README.md` § Website hosting](../infra/README.md#website-hosting),
   steps 1 and 2. This creates the bucket, the distribution, the certificate,
   the DNS records and the deploy role.

2. **Create the `release` environment.** Repository → Settings → Environments →
   New environment, named exactly `release`. The deploy role trusts only jobs
   that run in an environment of that name (`var.github_deploy_environment` in
   `infra/`), so a different name cannot sign in. Under "Deployment branches
   and tags" choose "Selected branches and tags" and allow the branch `main`
   and the tag pattern `v*`. Adding required reviewers is optional; with them,
   each deploy waits for an approval.

   If the workflow runs before this step, GitHub creates the environment on its
   own with no rules. Add the rules afterwards.

3. **Set the environment's variables** from the Terraform outputs. The exact
   commands are in
   [`infra/README.md` § 3. GitHub: environment and variables](../infra/README.md#3-github-environment-and-variables).

   | Variable | Terraform output | Required |
   |---|---|---|
   | `AWS_DEPLOY_ROLE_ARN` | `site_deploy_role_arn` | yes |
   | `SITE_BUCKET` | `site_bucket_name` | yes |
   | `CLOUDFRONT_DISTRIBUTION_ID` | `site_distribution_id` | yes |
   | `AWS_REGION` | none; the value is `us-east-1` | no, `us-east-1` is the default |

   They are variables, not secrets: none is a credential. The role ARN and the
   bucket name do contain the AWS account ID, and this repo's workflow logs are
   public, so the deploy job masks both values and the account ID in its log
   before any step can print them.

4. **Protect release tags (optional).** Anyone who can push a `v*` tag and
   publish a release can deploy. A tag ruleset limiting who may create `v*`
   tags narrows that.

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
rebuilds that tag and syncs it, which also deletes files only the bad release
had.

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
| "Require the deploy variables" | A variable is missing from the `release` environment. The error names it. |
| "Assume the deploy role" with `Not authorized to perform sts:AssumeRoleWithWebIdentity` | The job's identity does not match the role's trust policy: the environment is not named `release`, the repository was renamed, transferred or recreated, or the Terraform has not been applied. |
| A deploy waits and never starts | The environment has required reviewers and is waiting for an approval, or its branch and tag rules do not allow the ref. |
| A sync step with `AccessDenied` | `SITE_BUCKET` names a bucket other than the one the role may write to. |
| "Invalidate CloudFront" with `AccessDenied` | `CLOUDFRONT_DISTRIBUTION_ID` is not the distribution the role may invalidate. |

A deploy that fails partway can be run again as it is: the sync only uploads
what differs and the steps are safe to repeat.
