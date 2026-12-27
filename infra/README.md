# infra/

Terraform for the Vivavere AWS account. Scope today:

| File | What |
|---|---|
| `domain.tf` | `vivavere.com` registration settings: auto-renew, transfer lock, WHOIS privacy, name servers pinned to the zone |
| `email.tf` | Migadu mail DNS: MX, SPF + ownership TXT, DKIM, autoconfig/SRV hints, DMARC |
| `site.tf` | Website hosting: private S3 bucket, CloudFront, certificate, DNS aliases, and the GitHub Actions deploy role. Also the `/api/*` route to the inquiry function |
| `functions/` | The two CloudFront Functions, each with its `node --test` file: `viewer-request.js` for the pages (www redirect, directory indexes) and `api-viewer-request.js` for `/api/*` (the visitor's address, for the rate limit) |
| `inquiry.tf` | The booking-inquiry form's backend: a Lambda function behind `/api/*`, its role, its rate-limit table, and the deploy role's right to ship its code |
| `ses.tf` | Outbound mail for inquiries through Amazon SES: domain identity, DKIM and MAIL FROM records, configuration set, the function's right to send |
| `alarms.tf` | Alarms on the inquiry function, its logged failures and the account's SES reputation, emailed through one SNS topic |
| `budgets.tf` | Account-wide monthly budget with email alerts |
| `account.tf` | Account-wide guardrails: S3 Block Public Access for the whole account, and an IAM Access Analyzer for access from outside it |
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

Run its DNS check, then set up the addresses. The domain has two mailboxes and
everything else is an alias:

| Address | What it is | Who reads it |
|---|---|---|
| `ops@vivavere.com` | Mailbox for machine mail: DMARC reports, and AWS's bounce and complaint notices for the booking form | The developer |
| `postmaster@`, `abuse@`, `admin@`, `bookings@` | Aliases to `ops@` | |
| `koa@vivavere.com` | The owner's mailbox, the one clients are written to from. Booking requests are delivered here (`inquiry_owner_email`) | The owner |
| `contact@vivavere.com` | The address published on the website; an alias to `koa@` | |

Machine mail stays out of the owner's inbox, and nothing a client sends lands
in a mailbox only the developer reads. Add an alias before its address is
published or used anywhere.

Once a few days of DMARC reports show Migadu aligning, raise `dmarc_policy` to
`quarantine`, then `reject`.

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
- **CAA record** on the apex: Amazon is the only certificate authority allowed
  to issue for the domain, and wildcard certificates are refused. A certificate
  from any other authority needs its issuer added to the record first.
- **Route 53** A and AAAA alias records for both names. They sit beside the
  mail records at the apex; different record types don't collide.
- **IAM role** `vivavere-prod-site-deploy` for the deploy workflow, and the
  account's GitHub OIDC provider if it doesn't have one. The role can be
  assumed only by a job in this repository's `release` environment, and can only
  write to the site bucket, invalidate this distribution and replace the
  inquiry function's code ([Booking inquiries](#booking-inquiries)). No access
  key exists anywhere.

The steps on the GitHub side (the `release` environment, the tag ruleset, the
environment's secrets and variable) and the order of everything are in
[`docs/deploy.md` § One-time setup](../docs/deploy.md#one-time-setup-owner).
Follow that; it sends you here for the two Terraform steps below.

**Do not apply before the `release` environment exists with its branch and tag
rule** (`docs/deploy.md` steps 1 and 2). The role this creates trusts any job
in that environment, so the environment's rule has to be there first.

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
distribution out. Until the first deploy the bucket is empty, so every URL
answers with S3's own `403` error page (a short XML `AccessDenied` document):
the site's `404.html`, which CloudFront would otherwise show, is not there yet
either.

### 3. Outputs the deploy workflow needs

The workflow reads three values from the `release` environment. They come from
these outputs, run from `infra/`:

| Output | Goes into | Command |
|---|---|---|
| `site_deploy_role_arn` | secret `AWS_DEPLOY_ROLE_ARN` | `AWS_PROFILE=vivavere terraform output -raw site_deploy_role_arn` |
| `site_bucket_name` | secret `SITE_BUCKET` | `AWS_PROFILE=vivavere terraform output -raw site_bucket_name` |
| `site_distribution_id` | variable `CLOUDFRONT_DISTRIBUTION_ID` | `AWS_PROFILE=vivavere terraform output -raw site_distribution_id` |

How to store them without the values landing in the shell history is
[`docs/deploy.md` § 5](../docs/deploy.md#5-set-the-environments-secrets-and-variable).
The first two contain the AWS account ID, which is why they are secrets: a
public repository's workflow logs are public, and GitHub masks only secrets.

### 4. Publish a release

Publishing a GitHub Release runs the deploy workflow, which builds the site at
the release's tag and puts it in the bucket. How to publish, verify and what to
do when a deploy fails: [`docs/deploy.md`](../docs/deploy.md#publish).

### Rolling back

Redeploy the previous release's tag:
[`docs/deploy.md` § Roll back](../docs/deploy.md#roll-back). That rebuilds and
republishes that version exactly as a release would, and is the whole
procedure.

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

## Booking inquiries

The site's inquiry form posts JSON to `/api/inquiry` on `vivavere.com` itself.
`inquiry.tf`, `ses.tf` and `alarms.tf` build what answers it. The function's
code is in [`api/`](../api); Terraform builds where it runs, and the deploy
workflow ships the code, as with the pages.

```
browser -- POST /api/inquiry --> CloudFront --signed--> Lambda function
                                                          |-- DynamoDB: count the request
                                                          |-- SES: email the owner
                                                          `-- SES: confirm to the visitor
```

What gets created:

- **Lambda function** `vivavere-prod-inquiry` (Node.js 24, arm64, 256 MB,
  10 s), with its own log group kept 30 days. Terraform creates it with a
  placeholder that answers `503`; the deploy workflow replaces the code and
  Terraform never puts the placeholder back.
- **Function URL** with IAM auth, and a CloudFront origin access control that
  signs each request. Only this distribution may invoke the function; the URL
  refuses everyone else before the function runs.
- **CloudFront**: a second origin and an `/api/*` behavior on the existing
  distribution. Nothing is cached. The behavior uses AWS's managed
  `AllViewerExceptHostHeader` origin request policy, the one AWS documents for
  a Function URL: everything the visitor sent reaches the function except
  `Host`. A second CloudFront Function,
  `vivavere-prod-inquiry-api-viewer-request`
  ([`functions/api-viewer-request.js`](functions/api-viewer-request.js)), runs
  on `/api/*` only and writes the visitor's address into `True-Client-IP`,
  replacing anything the visitor sent under that name; the rate limit is keyed
  on that header. The www redirect and index rewrite do not run on `/api/*`.
- **DynamoDB table** `vivavere-prod-inquiry-rate`: on-demand, key `pk`, TTL on
  `expiresAt`. It holds rate-limit counters keyed by a salted hash of the
  visitor's address, never the address. Deletion protection is on.
- **SES** in `us-east-1`: the domain `vivavere.com` as a sending identity with
  Easy DKIM (three CNAMEs), a MAIL FROM of `send.vivavere.com` (an MX and an
  SPF TXT), and a configuration set that requires TLS and suppresses addresses
  that bounce or complain. The function may send only as
  `bookings@vivavere.com`.
- **Alarms**: an SNS topic that emails `budget_alert_emails`, and eleven
  CloudWatch alarms ([below](#alarms)).
- **Deploy role**: one more policy on `vivavere-prod-site-deploy`, allowing
  `lambda:UpdateFunctionCode`, `lambda:GetFunction` and
  `lambda:GetFunctionConfiguration` on this one function.

### Mail: SES beside Migadu

Mailboxes stay on Migadu and none of its records change. SES is added beside
them:

| Record | Type | Value | Whose |
|---|---|---|---|
| `vivavere.com` | MX | Migadu | `email.tf`, unchanged |
| `vivavere.com` | TXT | `v=spf1 include:spf.migadu.com -all` + ownership token | `email.tf`, unchanged |
| `key1`…`key3._domainkey` | CNAME | Migadu | `email.tf`, unchanged |
| `_dmarc` | TXT | the domain's one DMARC policy | `email.tf`, unchanged |
| `<token>._domainkey` (three) | CNAME | `<token>.dkim.amazonses.com` | `ses.tf` |
| `send` | MX | `10 feedback-smtp.us-east-1.amazonses.com` | `ses.tf` |
| `send` | TXT | `v=spf1 include:amazonses.com -all` | `ses.tf` |

The apex SPF does not name SES and must not: SPF is checked on the envelope
sender, which for SES is `send.vivavere.com`. There is no second `_dmarc`
record and must never be one; SES mail passes the existing policy through DKIM
(signed as `vivavere.com`) and through SPF on the `send.` subdomain.

Raising `dmarc_policy` to `quarantine` or `reject` later ([Status](#status))
is safe for inquiry mail. DMARC needs one aligned pass. The DKIM signature is
for `vivavere.com` exactly, so it aligns even under strict alignment; the SPF
pass is for `send.vivavere.com`, which aligns only under the relaxed default,
and the record `email.tf` publishes sets neither `adkim` nor `aspf`. Before
raising the policy, look at one delivered confirmation's headers for
`dkim=pass header.d=vivavere.com`.

### Variables

All have working defaults; set one in the tfvars only to change it.

| Variable | Default | What |
|---|---|---|
| `inquiry_owner_email` | `null` → `contact@vivavere.com` | Where inquiries are delivered. Keep it on the domain until SES production access is granted |
| `inquiry_from_local_part` | `bookings` | Mail is sent from `<this>@vivavere.com`, the only address the function may use |
| `inquiry_from_name` | `Viva Vere` | Display name on that mail |
| `inquiry_rate_ip_max` | `5` | Inquiries per visitor address per window |
| `inquiry_rate_ip_window_seconds` | `3600` | The window |
| `inquiry_rate_ip_daily_max` | `10` | Inquiries per visitor address per UTC day |
| `inquiry_rate_email_daily_max` | `2` | Confirmation emails to one address per UTC day |
| `inquiry_rate_global_daily_max` | `100` | Inquiries per UTC day from everyone together |
| `inquiry_reserved_concurrency` | `null` (none) | Copies of the function that may run at once. Leave unset on a new account, whose concurrency limit is too low to reserve from; `0` switches the function off |
| `inquiry_timeout_seconds` | `10` | Function timeout; CloudFront waits 5 s longer |
| `inquiry_memory_mb` | `256` | Function memory |
| `inquiry_log_retention_days` | `30` | Log retention |

Alarm mail goes to `budget_alert_emails`, the same addresses as the budget
alerts.

### Bring-up, in order

#### 1. Create `bookings@` on Migadu

admin.migadu.com → Domains → `vivavere.com` → add `bookings` as an alias of
the `ops@` mailbox. Inquiry mail is sent from that
address: SES forwards bounce and complaint notices to it, and a visitor may
reply to it. Without the address those are lost.

#### 2. Apply

Two providers are new (`random`, `archive`), so initialize again first:

```
cd infra && AWS_PROFILE=vivavere terraform init -backend-config=backend.config
```

Then plan and apply with the second command of [4. Apply](#4-apply), as it
stands.

Nothing has to change in the tfvars. Read the plan before applying: it should
add the resources above, change the distribution in place (one origin and one
behavior added) and the deploy role's description, and **destroy nothing**.
The distribution takes 5 to 15 minutes to roll out.

What the plan should show for the `/api/*` route, since it is the part with
the most ways to be wrong:

- `aws_cloudfront_function.inquiry_api_viewer_request` **will be created**
  (`runtime = "cloudfront-js-2.0"`, `publish = true`).
- No `aws_cloudfront_origin_request_policy` at all. The policy is AWS's
  managed one and appears only as an ID inside the distribution's new
  `ordered_cache_behavior`:
  `origin_request_policy_id = "b689b0a8-53d0-40ab-baf2-68738e2966ac"`, beside
  `cache_policy_id = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"` (the managed
  `CachingDisabled`) and one `function_association` at `viewer-request`.
- `aws_lambda_permission.inquiry_cloudfront_url` and
  `aws_lambda_permission.inquiry_cloudfront_invoke` **will be created**. They
  are made after the distribution, because they name it; for the minutes in
  between, `/api/*` answers with the site's 404 page.

If the apply stops on the `/api/*` route, nothing is left half-working: the
pages are served by the default behavior throughout, and a second
`terraform apply` picks up where the first stopped. What each refusal means:

| CloudFront says | Cause | What to do |
|---|---|---|
| `NoSuchOriginRequestPolicy` or `NoSuchCachePolicy` on the distribution | A managed policy's ID is not what this module has | `aws cloudfront list-origin-request-policies --type managed --profile vivavere --query "OriginRequestPolicyList.Items[].OriginRequestPolicy.[Id,OriginRequestPolicyConfig.Name]" --output text` (and `list-cache-policies` likewise). Put the ID listed beside `Managed-AllViewerExceptHostHeader` (or `Managed-CachingDisabled`) into the `locals` in `inquiry.tf`, update the same ID in `tests/inquiry.tftest.hcl`, apply again |
| `FunctionSizeLimitExceeded`, or a syntax error, on `aws_cloudfront_function.inquiry_api_viewer_request` | The function file is not valid for the `cloudfront-js-2.0` runtime | Fix `functions/api-viewer-request.js`, run its tests ([Local validation](#local-validation-no-credentials)), apply again. The Node tests check the logic, not the runtime |
| `InvalidFunctionAssociation` on the distribution | The function is not on the LIVE stage | Check `publish = true` on the function, apply again |
| `InvalidOriginAccessControl` or `IllegalOriginAccessConfiguration` on the distribution | The Lambda origin access control was refused for this origin | Check the origin's `domain_name` in the plan ends in `.lambda-url.us-east-1.on.aws` and that `aws_cloudfront_origin_access_control.inquiry` has `origin_access_control_origin_type = "lambda"` |

There is no narrower policy to fall back to, on purpose: an origin request
policy that lists headers one by one (`x-amz-content-sha256`, `Content-Type`,
`Origin`, a CloudFront-added address header) is tighter, but AWS's pages do
not say CloudFront accepts that list or still signs a POST correctly with it.
`inquiry.tf` has the quotations and links.

After this apply, and until the first deploy, `POST /api/inquiry` answers
`503 {"error":"not_deployed"}` from the placeholder. Check the route once the
distribution has rolled out, before going on:

```
curl -sS -o /dev/null -w '%{http_code} %{content_type}\n' https://vivavere.com/api/health
```

Expected: `503 application/json`. That one line proves the behavior, the
CloudFront Function, the managed policy, the origin access control's signature
and both Lambda permissions, since a request that fails any of them never
reaches the placeholder:

| Answer | Meaning |
|---|---|
| `503 application/json` | Working: the placeholder answered |
| `404 text/html` | Lambda refused the signed request with 403, which the distribution turns into the 404 page. Wait a few minutes (the permissions and the distribution are still rolling out; a 404 is also cached for a minute), then check that both `aws_lambda_permission` resources exist and that the Function URL's auth type is `AWS_IAM` |
| `502` | The CloudFront Function failed at run time. CloudFront → Functions → `vivavere-prod-inquiry-api-viewer-request` → **Test** shows the error. If it names the `cloudfront-viewer-address` line, delete that one `delete` statement from `functions/api-viewer-request.js` and its test, and apply: nothing reads that header |
| `504` | The Function URL did not answer; check the function exists in `us-east-1` |

A `GET` carries no body, so it does not exercise the body hash. A `POST` is
checked in [step 7](#7-test-still-in-the-sandbox): if a form post comes back
as the 404 page while `/api/health` works, the request reached Lambda without
a matching `x-amz-content-sha256`.

#### 3. Confirm the alarm subscriptions

AWS sends each address in `budget_alert_emails` an email titled "AWS
Notification - Subscription Confirmation". Follow the link in each. An address
that has not confirmed receives no alarms, and nothing says so.

#### 4. Check that SES verified the domain

A few minutes after the apply (up to an hour):

```
aws sesv2 get-email-identity --email-identity vivavere.com --profile vivavere --region us-east-1 --query '{dkim:DkimAttributes.Status,verified:VerifiedForSendingStatus,mailFrom:MailFromAttributes.MailFromDomainStatus}'
```

Expected: `dkim` `SUCCESS`, `verified` `true`, `mailFrom` `SUCCESS`. While
`dkim` is `PENDING`, SES refuses every send. If it is still pending after an
hour, compare the `ses_dkim_records` output with what
`dig +short CNAME <name>` returns for each of the three names.

The outputs `ses_dkim_status` and `ses_verified_for_sending` show the same
thing as of Terraform's last refresh, so right after the apply they still say
`PENDING` and `false`.

#### 5. Give the deploy workflow the function's name

One more value on the `release` environment, beside the three in
[Outputs the deploy workflow needs](#3-outputs-the-deploy-workflow-needs):

| Output | Goes into | Command |
|---|---|---|
| `inquiry_function_name` | variable `INQUIRY_FUNCTION_NAME` | `AWS_PROFILE=vivavere terraform output -raw inquiry_function_name` |

It is a variable, not a secret: the name (`vivavere-prod-inquiry`) holds no
account ID. The workflow refuses to run without it.

#### 6. Deploy

Publish a release ([`docs/deploy.md`](../docs/deploy.md#publish)). The
workflow uploads `api/dist/inquiry.zip` to the function, waits for the update
to finish, then publishes the pages, so the form and the code that answers it
go live together.

#### 7. Test, still in the sandbox

A new account's SES is in the sandbox: it delivers only to verified
identities, at most 200 messages a day. The whole domain is a verified
identity, so the owner's copy to `contact@vivavere.com` arrives. The
confirmation to the visitor's address is refused.

Send one inquiry through the form with an outside address. Expected: the
inquiry arrives at the owner address, the form reports success without
promising a confirmation email, and the
`vivavere-prod-inquiry-confirmation-failed` alarm emails you. That alarm fires for every inquiry until step 8 is done.

Then check that the function was told who was asking. In the console:
CloudWatch → Log groups → `/aws/lambda/vivavere-prod-inquiry` → search
`"inquiry.no_client_address"` (with the quotes). Expected: no match. A match means `True-Client-IP` did not arrive (the
CloudFront Function is detached from `/api/*`, or the header was dropped on
the way), and every visitor is sharing one rate-limit bucket.

#### 8. Ask AWS for SES production access

Console, signed in to the Vivavere account, region **US East (N. Virginia)**:
Amazon SES → **Account dashboard** → the banner "Your Amazon SES account is in
the sandbox" → **Request production access** (older consoles: **View Get set
up page** → **Request production access**).

- **Mail type**: Transactional.
- **Website URL**: `https://vivavere.com`
- **Use case description**: say what is true, in plain words. The points AWS
  asks about:
  - What is sent: one confirmation email to a person who has just submitted
    the booking-inquiry form on the website, and one notification to the
    business owner. No marketing mail, no mailing list, no purchased
    addresses.
  - Who receives it: only the address the person typed into the form
    themselves, once per inquiry.
  - Volume: a handful of messages a day. The form is rate-limited per visitor
    and capped at 100 inquiries a day.
  - Bounces and complaints: the account-level suppression list is on for
    both, through the configuration set, so an address that bounces or
    complains is not mailed again; CloudWatch alarms watch the account's
    bounce and complaint rates at half of AWS's review thresholds.
  - Authentication: the domain is verified with Easy DKIM, has a custom MAIL
    FROM domain with SPF, and publishes a DMARC policy.
- **Additional contacts**: an address you read.
- Tick the acknowledgement, then **Submit request**.

AWS answers by email, usually within a day; it may ask a follow-up question
first. Check the result:

```
aws sesv2 get-account --profile vivavere --region us-east-1 --query '{production:ProductionAccessEnabled,sending:SendingEnabled,dailyQuota:SendQuota.Max24HourSend}'
```

`production` must be `true`. Then send one more inquiry with an outside
address: the confirmation arrives, and its headers show `dkim=pass` and
`spf=pass` for `vivavere.com`.

### Alarms

Eleven alarms, all emailing `budget_alert_emails`. The email's subject starts
`ALARM:` and names the alarm; its description says what happened and what to
look at.

| Alarm (`vivavere-prod-inquiry-…`) | Fires when |
|---|---|
| `errors` | The function timed out or crashed (Lambda `Errors` > 0 in 5 minutes) |
| `throttles` | Lambda refused to run it (`Throttles` > 0 in 5 minutes) |
| `owner-send-failed` | The owner's copy could not be sent: an inquiry was lost |
| `confirmation-failed` | A visitor's confirmation could not be sent. Every inquiry, while in the sandbox |
| `global-cap` | The daily cap for all visitors was reached |
| `rate-store-error` | The rate-limit counters could not be written; the form is unlimited meanwhile |
| `no-client-address` | An inquiry arrived without the visitor's address, so the per-visitor limit is being applied to the whole site |
| `unexpected-error` | The function caught an error it has no handling for |
| `misconfigured` | The function's environment is missing a setting |
| `ses-bounce-rate` | The account's bounce rate is above 2.5 % (AWS reviews at 5 %) |
| `ses-complaint-rate` | The account's complaint rate is above 0.05 % (AWS reviews at 0.1 %) |

The seven in the middle read the function's log: it writes one JSON line per
event, and a metric filter counts each event name. If an event is renamed in
`api/src/log.ts`, its filter in `alarms.tf` must be renamed with it, or the
alarm watches nothing.

### Taking it down

`terraform destroy`, or removing `inquiry.tf`, stops at the rate table:
deletion protection is on, because while the table is missing the form runs
with no rate limit. To remove it on purpose, set
`deletion_protection_enabled = false` on `aws_dynamodb_table.inquiry_rate`,
apply, then destroy. The SES identity's DNS records and the alarm
subscriptions go with the rest; SES production access belongs to the account
and stays.

### Switching the form off

Set `inquiry_reserved_concurrency = 0` in the tfvars and apply: Lambda then
refuses every request and the form shows its error message. Without Terraform:
`aws lambda put-function-concurrency --function-name vivavere-prod-inquiry --reserved-concurrent-executions 0 --profile vivavere --region us-east-1`
(the next apply removes it again unless the variable is set). The pages are
unaffected either way.

### What it adds to the bill

Cents a month at most; the 10 USD budget is unchanged.

- **Lambda**: inside the always-free allowance (1 million requests and
  400,000 GB-seconds a month) at any volume a form sees.
- **DynamoDB**: on-demand, four writes per inquiry, well under a cent. Storage
  is a few kilobytes.
- **SES**: about 0.10 USD per thousand emails, two per inquiry. At the daily
  cap of 100 inquiries every day of a month that is about 0.60 USD.
- **CloudWatch**: eleven alarms and seven custom metrics, against an
  always-free allowance of ten each: the eleventh alarm costs about 0.10 USD a
  month, and a custom metric past the tenth would cost about 0.30 USD. Logs
  are far inside the free 5 GB.
- **SNS**: alarm emails are inside the free 1,000 a month.
- **Route 53**: five more records in the existing zone are free; queries for
  them are billed like any other, fractions of a cent.
- **CloudFront**: `/api/*` requests count against the same always-free
  10 million as the pages. The CloudFront Function on `/api/*` runs once per
  request there, inside the always-free 2 million invocations a month (about
  0.10 USD per million after that). No WAF and no KMS key, which is what keeps
  this at cents: each would cost more than everything else here together.

What a flood can cost: a request past the rate limit still runs the function
and writes a counter, but sends no mail. A million such requests in a month
would be about 1 to 2 USD of DynamoDB writes; the daily cap bounds SES at the
0.60 USD above. The budget alert in `budgets.tf` is the backstop.

Prices are approximate, for us-east-1; check the AWS pricing pages before
relying on one.

## Account guardrails

Two settings in `account.tf` that hold for the whole account, not for one
resource:

- **S3 Block Public Access, account level.** All four blocks on. Every bucket
  here already blocks public access itself; this makes it true of any bucket
  created later as well. The website is unaffected: CloudFront reads its
  bucket through origin access control, which is not public access.
- **IAM Access Analyzer** `vivavere-prod-external-access`. It raises a finding
  for every resource policy that lets a principal outside the account in. It
  costs nothing.

After the first apply, read the analyzer's findings once: IAM → Access
Analyzer → Findings, signed in to the **Vivavere** account. The roles that are
meant to be assumed from outside (single sign-on, the organization's access
role, the GitHub deploy roles) will be listed; archive those. A finding that
shows up later is something that changed.

Nothing emails a new finding. Look at the page when something in the account's
access changes, and at each audit.

## Status

Steps 1–4 done 2026-10-01: account `Vivavere` created, `vivavere.com`
registered (renews 2027-10-01), mail DNS applied.

- [x] Migadu DNS check passed
- [x] `koa@vivavere.com` mailbox created
- [x] `ops@vivavere.com` mailbox, created 2026-12-26, for DMARC reports and AWS notices. Its password is set from the invitation email
- [x] `postmaster@`, `abuse@`, `admin@` and `bookings@` are aliases that deliver to `ops@` (2026-12-26). The `admin@` mailbox Migadu made with the domain still exists and is unused
- [x] `contact@` is an alias to `koa@` (2026-12-26). The mailbox of that name was deleted after the apply moved the DMARC report address to `ops@`
- [ ] Round-trip test: Gmail → `koa@` → reply lands in Gmail's inbox, not spam
- [ ] After a week or two of clean DMARC reports: `dmarc_policy = "quarantine"` in `infra-secrets/vivavere/prod.tfvars`, plan, apply

## Local validation (no credentials)

`validate` needs a local backend in place of the S3 one. The override file is
gitignored; remove it afterwards, because while it is there an apply would use
local state.

```
cd infra && printf 'terraform {\n  backend "local" {}\n}\n' > backend_override.tf && AWS_PROFILE=vivavere terraform init -backend=false -input=false && AWS_PROFILE=vivavere terraform fmt -check -recursive && AWS_PROFILE=vivavere terraform validate && AWS_PROFILE=vivavere terraform test; rm -f backend_override.tf
```

The two CloudFront Functions have their own tests, which need only Node:

```
node --test infra/functions/viewer-request.test.mjs infra/functions/api-viewer-request.test.mjs
```
