# infra/

Terraform for the Vivavere AWS account. Scope today:

| File | What |
|---|---|
| `domain.tf` | `vivavere.com` registration settings: auto-renew, transfer lock, WHOIS privacy, name servers pinned to the zone |
| `email.tf` | Migadu mail DNS: MX, SPF + ownership TXT, DKIM, autoconfig/SRV hints, DMARC |
| `site.tf` | Website hosting: private S3 bucket, CloudFront, certificate, DNS aliases, and the GitHub Actions deploy role |
| `functions/` | The CloudFront Function `site.tf` attaches (www redirect, directory indexes) and its `node --test` file |
| `budgets.tf` | Account-wide monthly budget with email alerts |
| `tests/` | Plan-only `terraform test` against mocked providers (no credentials) |

Operator config is **not** in this public repo. The canonical tfvars is
`~/github/infra-secrets/vivavere/prod.tfvars.sops`, sops-encrypted under
`alias/vivavere-sops`. Its values (alert addresses, the Migadu token) aren't
credentials, but they stay off GitHub and out of reach of other org members.
Edit it with `AWS_PROFILE=vivavere sops ~/github/infra-secrets/vivavere/prod.tfvars.sops`.

## Bring-up, in order

### 1. Account (once)

From `~/github/templates` on `main`, after `aws sso login --profile mgmt`:

```
./scripts/new-project-account.sh vivavere --plan && ./scripts/new-project-account.sh vivavere
```

It reads `infra-secrets/vivavere/bootstrap.tfvars`, which must be committed and
pushed first. Then assign yourself `AdministratorAccess` on the new account in
Identity Center and run `aws configure sso --profile vivavere`.

### 2. Domain (console, once)

Signed in to the **Vivavere** account: Route 53 → Registered domains → Register
`vivavere.com` — one year, auto-renew on, privacy protection on. The
registration creates the `vivavere.com` public hosted zone. Wait until the
registration shows as complete (usually minutes, sometimes hours) before
applying, because `domain.tf` reads that zone.

Terraform doesn't register the domain itself: that would need the registrant's
contact details as config, and a resource that owns the registration could
deregister it on a destroy.

### 3. Migadu

admin.migadu.com → Domains → Add `vivavere.com` in the estate's existing
account. Copy the token from its DNS page (the part after
`hosted-email-verify=`) into `infra-secrets/vivavere/prod.tfvars.sops` as
`migadu_verification_token` (`AWS_PROFILE=vivavere sops ~/github/infra-secrets/vivavere/prod.tfvars.sops`).
It isn't secret, since it ends up in public DNS.

### 4. Apply

```
cd ~/github/vivavere/infra && printf 'bucket = "vivavere-tfstate-%s"\n' "$(aws sts get-caller-identity --profile vivavere --query Account --output text)" > backend.config && AWS_PROFILE=vivavere terraform init -backend-config=backend.config
```

```
AWS_PROFILE=vivavere sops exec-file --no-fifo --filename prod.tfvars ../../infra-secrets/vivavere/prod.tfvars.sops 'terraform plan -var-file={} -out=tfplan' && AWS_PROFILE=vivavere terraform apply tfplan
```

`sops exec-file` decrypts the tfvars to a 0600 temp file outside the repo and
deletes it when the plan exits; a saved plan takes no var file. The saved plan
itself holds the variable values in plaintext: `tfplan` is gitignored, and
delete it after the apply.

### 5. Finish in Migadu

Run its DNS check, then create the `contact@vivavere.com` mailbox (add aliases
the same way). Once a few days of DMARC reports show Migadu aligning, raise
`dmarc_policy` to `quarantine`, then `reject`.

## Website hosting

`site.tf` hosts the static site (the SvelteKit build at the repo root) at
`vivavere.com`. Terraform builds the place it lives; a GitHub Actions workflow
puts the files there.

What gets created:

- **S3 bucket** `vivavere-prod-site-<account-id>`: private, versioned,
  encrypted. Nothing reads it but CloudFront.
- **CloudFront distribution** for `vivavere.com` and `www.vivavere.com`: HTTPS
  only, HTTP/2 and HTTP/3, security headers (HSTS, CSP, no framing), the site's
  own `404.html` for missing pages.
- **CloudFront Function** (`functions/viewer-request.js`): sends `www.` to the
  apex, serves `/about/` from `about/index.html`, and redirects `/about` to
  `/about/`.
- **ACM certificate** for both names, in us-east-1, validated and renewed
  through records in the zone.
- **Route 53** A and AAAA alias records for both names. They sit beside the
  mail records at the apex; different record types don't collide.
- **IAM role** `vivavere-prod-site-deploy` for the deploy workflow, and the
  account's GitHub OIDC provider if it doesn't have one. The role can be
  assumed only by a job in this repository's `release` environment, and can only
  write to the site bucket and invalidate this distribution. No access key
  exists anywhere.

### 1. Check for a GitHub OIDC provider (once)

An account holds one provider per issuer. See whether this one already does:

```
aws iam list-open-id-connect-providers --profile vivavere
```

If the list has an ARN ending `oidc-provider/token.actions.githubusercontent.com`,
add `create_github_oidc_provider = false` to the tfvars
(`AWS_PROFILE=vivavere sops ~/github/infra-secrets/vivavere/prod.tfvars.sops`).
If the list is empty, change nothing: Terraform creates it.

### 2. Apply

The same two commands as [4. Apply](#4-apply) above. Nothing else in the tfvars
needs to change: every new variable has a working default.

The apply waits twice: a few minutes for ACM to see its validation records and
issue the certificate, then 5 to 15 minutes for CloudFront to roll the
distribution out. Until the first deploy the site answers with a bare 404,
because the bucket is empty.

### 3. GitHub: environment and variables

In the repository: Settings → Environments → New environment, named `release`
(the name is `var.github_deploy_environment`; the role trusts exactly it). Under
"Deployment branches and tags" choose "Selected branches and tags" and allow the
branch `main` and the tag pattern `v*`, so only those refs can deploy.

Then set the environment's variables from the outputs, from `infra/`:

```
gh variable set AWS_DEPLOY_ROLE_ARN --env release --repo jaredhoward-dev/vivavere --body "$(AWS_PROFILE=vivavere terraform output -raw site_deploy_role_arn)"
```

```
gh variable set SITE_BUCKET --env release --repo jaredhoward-dev/vivavere --body "$(AWS_PROFILE=vivavere terraform output -raw site_bucket_name)"
```

```
gh variable set CLOUDFRONT_DISTRIBUTION_ID --env release --repo jaredhoward-dev/vivavere --body "$(AWS_PROFILE=vivavere terraform output -raw site_distribution_id)"
```

```
gh variable set AWS_REGION --env release --repo jaredhoward-dev/vivavere --body us-east-1
```

None of these is a credential. The role ARN and the bucket name do contain the
AWS account ID, and a public repository's workflow logs are public; if you'd
rather the logs mask them, store those two as environment secrets instead
(`gh secret set`, same arguments) and have the workflow read `secrets.` for them.

### 4. Publish a release

Publishing a GitHub Release runs the deploy workflow. It builds the site at the
release's tag, signs in to AWS through OIDC as the deploy role, syncs the build
into the bucket (new and changed files uploaded, files no longer in the build
deleted), then invalidates `/*` on the distribution so the edges fetch the new
files. The site is live a minute or so after the workflow finishes.

### Rolling back

Run the deploy workflow by hand (Actions → the deploy workflow → Run workflow)
and pick the previous release's tag. That rebuilds and republishes that version
exactly as a release would, and is the whole procedure.

The bucket's versioning is the fallback if a rebuild isn't possible: every
overwritten or deleted object is kept for 30 days
(`site_noncurrent_version_days`) and can be restored from the S3 console's
"Show versions" view. Invalidate `/*` afterwards.

### What it costs

Close to nothing at a small site's traffic; the 10 USD budget is unchanged.

- CloudFront's always-free allowance covers 1 TB out, 10 million requests and
  2 million function invocations a month. The function runs on every request,
  so its 2 million is the first line crossed, and past it costs 0.10 USD per
  million.
- A deploy's `/*` invalidation counts as one path; the first 1,000 a month are
  free.
- S3 holds a few megabytes plus 30 days of old versions: under a cent.
- The certificate is free, and Route 53 doesn't bill alias queries to
  CloudFront. The hosted zone's 0.50 USD a month was already there.

Figures are from the AWS pricing pages as of 2026-12; the budget alert in
`budgets.tf` is what catches it if they stop being true.

## Status

Steps 1–4 done 2026-10-01: account `Vivavere` created, `vivavere.com`
registered (renews 2027-10-01), mail DNS applied.

- [x] Migadu DNS check passed
- [x] `koa@vivavere.com` mailbox created
- [ ] `contact@vivavere.com` mailbox — DMARC reports go here, so they're lost until it exists
- [ ] Point `admin@`, `postmaster@`, `abuse@` at `contact@`
- [ ] Round-trip test: Gmail → `koa@` → reply lands in Gmail's inbox, not spam
- [ ] After a week or two of clean DMARC reports: `dmarc_policy = "quarantine"` in `infra-secrets/vivavere/prod.tfvars`, plan, apply

## Local validation (no credentials)

```
cd infra && terraform init -backend=false && terraform fmt -check -recursive && terraform validate && terraform test
```

The CloudFront Function has its own tests, which need only Node:

```
node --test infra/functions/viewer-request.test.mjs
```
