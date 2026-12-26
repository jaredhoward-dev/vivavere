# Deploy

The live site changes when a GitHub Release is published, and at no other
time. Merging to `main` only runs CI.

Two things go out together: the pages, and the code of the booking form's
function (`api/`), which answers `/api/*` on the same domain.

The workflow is `.github/workflows/deploy.yml`. It has two jobs:

1. **build** installs dependencies and runs the same checks, builds and
   assertions as CI's `site` job, for the site and for the function. It has a
   read-only token and no AWS access.
2. **deploy** runs in the `release` environment. It takes the built files from
   the first job and signs in to AWS through GitHub OIDC as the deploy role (no
   access key is stored anywhere). Then, in this order:
   1. It replaces the function's code with `api/dist/inquiry.zip` and waits
      until Lambda reports the update finished, with this build's hash. When
      the live code already has that hash, it uploads nothing.
   2. It uploads the pages to the S3 bucket and invalidates `/*` on the
      CloudFront distribution.
   3. It asks `https://vivavere.com/api/health` whether the function answers
      through CloudFront, for up to two minutes. No test inquiry is posted: it
      would send real email.

The function goes first so that a new form never posts to an older function.
For the moment in between, the old pages post to the new function, which is
why a release that changes what the form sends must keep the function
accepting the previous shape too.

The page upload runs in this order, so a page never names a file that is not
there: the hashed bundles first, then the pages and every other file, then the
deletion of whatever the new build no longer has, then the invalidation. Pages
and other files with fixed names are uploaded on every deploy, changed or not.

Cache headers set by the upload:

| Files | `Cache-Control` | Why |
|---|---|---|
| `_app/immutable/**` | `public, max-age=31536000, immutable` | The file name contains a content hash, so a changed file has a new URL. |
| `*.png`, `*.ico`, `*.svg` outside `_app/immutable/` (icons, `og.png`) | `public, max-age=86400` | The URL stays the same, but these rarely change and a day-old copy breaks nothing. |
| Everything else (pages, `sitemap.xml`, `robots.txt`, `site.webmanifest`, `_app/version.json`) | `no-cache` | The URL stays the same across deploys, so browsers revalidate before each use. |

Answers from `/api/*` are never cached.

## One-time setup (owner)

These change AWS resources, repository settings and the mail provider's
settings, so they are the repo owner's steps. This section is the whole
procedure; [`infra/README.md` § Website hosting](../infra/README.md#website-hosting)
and [§ Booking inquiries](../infra/README.md#booking-inquiries) hold the
Terraform commands it refers to.

No step here asks for a password, key or token, and none is stored: the
workflow signs in through OIDC, and the function sends mail through its own
role. If a step seems to need a secret pasted somewhere, stop: something is
off.

**The order matters.** Steps 1 and 2 come before the Terraform apply in step 4,
and the `Deploy` workflow must not run (no published release, no manual run)
until step 1 is done. Each step says why.

GitHub's menus move now and then. If a label below is not where it says, look
for the same words nearby.

Every `aws`, `terraform` and `sops` command names the `vivavere` profile. If
one answers that the SSO session has expired, sign in again and repeat it:

```
awsp vivavere
```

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
role. The same apply builds what answers the booking form
([`infra/README.md` § Booking inquiries](../infra/README.md#booking-inquiries)):
the function, its rate-limit table, the SES sending identity with its DNS
records, the alarms and the `/api/*` route on the distribution.

**Initialize again first** if `infra/` was initialized on this machine before
the booking form existed. Two providers are new (`random` and `archive`), and
a plan fails and asks for `terraform init` until they are installed. From
`infra/`:

```
AWS_PROFILE=vivavere terraform init -backend-config=backend.config
```

It ends with "Terraform has been successfully initialized!". A first-ever init
installs them anyway.

**Read the plan before applying it.** Nothing has to change in the tfvars:
every new variable has a working default
([Variables](../infra/README.md#variables)). What the plan should show:

- New resources only, when hosting has never been applied: everything above.
- When hosting was applied earlier: the booking form's resources added, and
  two existing resources changed in place (`~`), the distribution (one origin
  and one behavior added) and the deploy role (its description, and one more
  policy beside it).
- In both cases the last line ends **`0 to destroy`**, and no resource is
  marked `-/+` (replaced).
- None of the existing mail records appears at all: the apex `MX` and `TXT`,
  `key1` to `key3._domainkey`, `_dmarc`. The new mail records are three
  `<token>._domainkey` CNAMEs and an `MX` and a `TXT` at `send.vivavere.com`.

If the plan wants to destroy or replace anything, do not apply it.

The apply waits for the distribution to roll out, 5 to 15 minutes. From then
until the first deploy, the bucket is empty and the function holds a
placeholder, so `https://vivavere.com/api/health` answers
`503 {"error":"not_deployed"}`. That answer is worth checking before going
on, because it proves the whole `/api/*` route; `infra/README.md` has the
command and what any other answer means.

<a id="5-set-the-environments-secrets-and-variable"></a>

### 5. Set the environment's secrets and variables

| Kind | Name | Terraform output | Required |
|---|---|---|---|
| secret | `AWS_DEPLOY_ROLE_ARN` | `site_deploy_role_arn` | yes |
| secret | `SITE_BUCKET` | `site_bucket_name` | yes |
| variable | `CLOUDFRONT_DISTRIBUTION_ID` | `site_distribution_id` | yes |
| variable | `INQUIRY_FUNCTION_NAME` | `inquiry_function_name` | yes |
| variable | `AWS_REGION` | none | no; the workflow uses `us-east-1` when it is unset |

The first two are not credentials, but both contain the AWS account ID and this
repository's workflow logs are public. GitHub replaces a secret's value with
`***` everywhere in a log; it prints a variable's value as it is. The
distribution ID, the function's name and the region identify nothing private,
so they are variables. The function's variable holds its **name**
(`vivavere-prod-inquiry`), never its ARN: an ARN contains the account ID, and
the workflow refuses one.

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

The variables are not sensitive, and these commands fill them in without
showing them:

```
gh variable set CLOUDFRONT_DISTRIBUTION_ID --env release --body "$(AWS_PROFILE=vivavere terraform output -raw site_distribution_id)"
```

```
gh variable set INQUIRY_FUNCTION_NAME --env release --body "$(AWS_PROFILE=vivavere terraform output -raw inquiry_function_name)"
```

Check the names (values of secrets are never shown):

```
gh secret list --env release
```

```
gh variable list --env release
```

Expect the two secrets in the first list, and in the second
`CLOUDFRONT_DISTRIBUTION_ID` and `INQUIRY_FUNCTION_NAME` with the value
`vivavere-prod-inquiry`.

Until all four are set, a run fails in the deploy job's first step, names what
is missing and makes no AWS call.

### 6. Create the sender address at the mail provider

The form's mail is sent from `bookings@vivavere.com` (`bookings` is
`inquiry_from_local_part`). That address must be able to receive mail: SES
forwards bounce and complaint notices to it, and a person may write to the
address their confirmation came from. Without it both are lost, and nothing
says so.

admin.migadu.com → Domains → `vivavere.com` → add `bookings` as an alias of
the `ops@` mailbox (`infra/README.md` § 5 has the domain's address layout).

While there, check that the address inquiries are delivered to is a mailbox
that exists and that you read: `contact@vivavere.com`, unless
`inquiry_owner_email` names another. Every inquiry lands there and nowhere
else.

If `inquiry_from_local_part` was changed, the alias is that name instead. From
`infra/`, this prints the address the function sends from:

```
AWS_PROFILE=vivavere terraform output -raw inquiry_from_address
```

### 7. Confirm the alarm email subscriptions

After the apply, AWS sends each address in `budget_alert_emails` an email
titled "AWS Notification - Subscription Confirmation". Open each and follow
its "Confirm subscription" link. The page that opens says "Subscription
confirmed!".

An address that has not confirmed receives no alarms, and nothing says so. The
link stops working after a few days; ask for a new one in the console, signed
in to the Vivavere account: Amazon SNS → Topics → `vivavere-prod-alarms` →
select the subscription marked "Pending confirmation" → Request confirmation.

What each alarm means is in
[`infra/README.md` § Alarms](../infra/README.md#alarms).

### 8. Check that SES verified the domain

A few minutes after the apply (up to an hour):

```
aws sesv2 get-email-identity --email-identity vivavere.com --profile vivavere --region us-east-1 --query '{dkim:DkimAttributes.Status,verified:VerifiedForSendingStatus,mailFrom:MailFromAttributes.MailFromDomainStatus}'
```

Expected:

```
{
    "dkim": "SUCCESS",
    "verified": true,
    "mailFrom": "SUCCESS"
}
```

While `dkim` is `PENDING`, SES refuses every send, so wait for this before
publishing the first release. If it is still pending after an hour, a DNS
record is wrong:
[`infra/README.md` § Booking inquiries](../infra/README.md#booking-inquiries)
says what to compare.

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

1. The run is green, and its summary names the tag and commit that went out
   and the hash of the function's code.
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

5. The booking form's function answers through CloudFront. The deploy job's
   last step already checked this; to see it yourself:

   ```
   curl -s https://vivavere.com/api/health
   ```

   Expect exactly `{"ok":true}`. It sends nothing and counts nothing.

6. Open the site in a browser and reload once. The invalidation finishes on
   its own a minute or two after the workflow does; an old page in that window
   is expected.

After the first release that includes the booking form, go on to the next
section. The health check proves the function runs; it does not prove mail is
delivered.

## Booking form: first test and SES production access (owner, once)

A new AWS account's SES is in the **sandbox**: it delivers only to verified
addresses and domains, at most 200 messages in 24 hours and one a second.
`vivavere.com` as a whole is a verified identity, so mail to an address on the
domain is delivered. Mail to any other address is refused until AWS grants
production access.

### Test in the sandbox

Open the form on the live site and send one request with an address **not** on
`vivavere.com` (a personal one). Take a few seconds over it: a request
submitted less than two seconds after the form opened is treated as a bot's,
answered as if it had worked, and not sent.

What works in the sandbox:

- The request arrives at the owner address (`contact@vivavere.com` by
  default), from `Viva Vere <bookings@vivavere.com>`, subject
  `Booking request: <program> (<name>)`. Look in the junk folder too the first
  time.
- Replying to that email writes to the address typed into the form. The reply
  is ordinary mail from your own mailbox; SES is not involved.
- The form shows "Request Received".

What does not:

- The confirmation to the visitor's address. SES refuses it, the form is told,
  and its success message leaves out the line saying an email is on its way.
- So the alarm `vivavere-prod-inquiry-confirmation-failed` emails the alarm
  addresses within a few minutes (subject starting `ALARM:`). This is
  expected, for every inquiry from an outside address, until production access
  is granted. It returns to OK by itself.

To see the confirmation email before then, send a second request with an
address on `vivavere.com` as the visitor's: SES delivers within the verified
domain, so it arrives, and no alarm fires.

The limits apply to tests too, and they are easy to reach while testing
(`api/README.md` § Rate limits has the current numbers):

- After five requests in an hour from one connection (`inquiry_rate_ip_max`),
  or ten in a UTC day (`inquiry_rate_ip_daily_max`), the form answers "Please
  try again later".
- One email address is sent at most two confirmations in a UTC day
  (`inquiry_rate_email_daily_max`). A third request with the same address
  still reaches the owner; its confirmation is left out, and no alarm fires
  for that.

No other alarm should arrive. A `no-client-address` alarm after a test means
the function was not told who was asking, so every visitor shares one
rate-limit count: [`infra/README.md` § Booking inquiries](../infra/README.md#booking-inquiries)
says where to look.

If the owner's copy cannot be sent, the form shows its failure notice and the
`owner-send-failed` alarm fires: its description lists the causes. The first
one to check is [step 8](#8-check-that-ses-verified-the-domain).

### Request SES production access

Console, signed in to the Vivavere account, region **US East (N. Virginia)**
(the sandbox is per region): Amazon SES → **Account dashboard** → in the box
"Your Amazon SES account is in the sandbox", choose **View Get set up page** →
**Request production access**. Some versions of the console show **Request
production access** in that box directly. The path is the one AWS documents
at https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html
(checked 2026-12-25).

Fields, as documented:

- **Mail type:** Transactional.
- **Website URL:** `https://vivavere.com`
- **Additional contacts:** an address you read. AWS writes to it about this
  request.
- **Preferred contact language:** yours.
- **Acknowledgement:** tick it. It says you only send to people who asked for
  the mail and that you have a process for bounces and complaints; both are
  true of this form.
- **Submit request.**

If the form has a box for describing the use case, or AWS writes back with
questions, these are true of what is built and can be adapted. Change the
numbers if the rate limits were changed:

> Viva Vere is a one-person nutrition coaching business. Its website,
> https://vivavere.com, has a booking request form. Amazon SES sends two
> transactional emails for each submitted form: a notification to my own
> mailbox, and one confirmation to the address the person typed into the
> form, telling them their request arrived. I send no marketing or
> promotional email, keep no mailing list and never use bought or rented
> addresses.
>
> Recipients: only people who have just submitted the form themselves, at the
> address they entered, once per request. The confirmation is fixed text: it
> names the program they chose and repeats nothing they typed.
>
> Volume: a handful of emails a day. The form allows 5 requests an hour per
> visitor and 100 requests a day in total, so at most 200 emails a day, and
> no address is sent more than 2 confirmations a day.
>
> Bounces and complaints: every send uses a configuration set with the
> account-level suppression list on for bounces and complaints, so an address
> that hard-bounces or complains is not mailed again. CloudWatch alarms on the
> account's bounce rate (2.5%) and complaint rate (0.05%) email me, and bounce
> notices go to a mailbox I read.
>
> Authentication: vivavere.com is a verified domain identity with Easy DKIM,
> a custom MAIL FROM domain with SPF, and a published DMARC policy. Delivery
> requires TLS.

AWS answers by email: an initial response within 96 hours, by its own page,
and longer if it asks for more information. Check the result:

```
aws sesv2 get-account --profile vivavere --region us-east-1 --query '{production:ProductionAccessEnabled,sending:SendingEnabled,dailyQuota:SendQuota.Max24HourSend}'
```

`production` must be `true` and `sending` `true`. In the sandbox `production`
is `false` and `dailyQuota` is `200.0`.

### Retest with an outside address

Send one more request through the form, with an address not on
`vivavere.com`, and not one that already had two confirmations today.

- The owner's copy arrives as before.
- The form shows "Request Received" and says an email should reach the
  address.
- The confirmation arrives at that address, from
  `Viva Vere <bookings@vivavere.com>`, subject
  `Your booking request to Viva Vere`. Look in the spam folder if it is not in
  the inbox.
- Its headers show `dkim=pass` and `spf=pass` for `vivavere.com`, and
  `dmarc=pass` (in Gmail: the message's menu → Show original).
- Replying to the confirmation writes to the owner address.
- No `confirmation-failed` alarm arrives.

From here on a `confirmation-failed` alarm means a real failure, usually an
address on the suppression list.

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

The function goes back the same way, in the same run: the workflow rebuilds
it from the tag, sees that its hash differs from the code that is live, and
uploads it before it puts the tag's pages back. Lambda keeps no earlier copy
to switch to. The tag must be one whose `deploy.yml` already ships the
function; a run from an older tag would put back pages whose form has no
backend and leave the newer function in place, so fix forward there too.

Terraform is not part of a rollback. It ignores the function's code after
creating it (`lifecycle.ignore_changes` in `infra/inquiry.tf`), so an apply
neither restores old code nor undoes a deploy. The one case where Terraform
changes the code: if an apply ever destroys and recreates the function, it
comes back with the placeholder that answers `503`. Run the deploy again.

Then verify as above.

If a rebuild is not possible, the bucket keeps every overwritten or deleted
object for 30 days. Restoring from those versions is described in
[`infra/README.md` § Rolling back](../infra/README.md#rolling-back).

## Switch the booking form off

For when the form is being abused and the rate limits are not enough. The
pages stay up; only the form's backend stops.

The switch is the function's reserved concurrency
(`inquiry_reserved_concurrency` in `infra/variables.tf`): at `0`, Lambda
refuses every request before the function runs. This takes effect within
seconds and needs no deploy:

```
aws lambda put-function-concurrency --function-name vivavere-prod-inquiry --reserved-concurrent-executions 0 --profile vivavere --region us-east-1
```

What visitors then see: the form opens and can be filled in as usual. On
"Send My Request", Lambda answers `429` for the function and the form shows
the notice it shows a rate-limited visitor, "Please try again later"
(`bookingForm.failure.rateLimited` in `src/lib/site.ts`): the request was not
sent and what they typed is kept. Below it are the "Email me instead" link,
which opens their own mail app with the request written out, and the link to
the booking page. Nothing is sent, counted or logged.

While it is off:

- `https://vivavere.com/api/health` fails too, so a deploy's last step (the
  smoke test) fails although the pages went out.
- The `vivavere-prod-inquiry-throttles` alarm emails when a request is
  refused. That is the switch working.
- The next `terraform apply` removes a setting made with the command above.
  To keep the form off across applies, also set
  `inquiry_reserved_concurrency = 0` in the tfvars.

To switch it back on (and remove the line from the tfvars if it was added):

```
aws lambda delete-function-concurrency --function-name vivavere-prod-inquiry --profile vivavere --region us-east-1
```

Then check `https://vivavere.com/api/health` answers `{"ok":true}` again.

Short of switching it off, lower `inquiry_rate_ip_max` or
`inquiry_rate_global_daily_max` in the tfvars and apply:
[`infra/README.md` § Switching the form off](../infra/README.md#switching-the-form-off)
and [§ Variables](../infra/README.md#variables).

## When a deploy fails

| Where it stops | Likely cause |
|---|---|
| build job | The same failure CI would show: a type error, a failing test, a third-party reference in the build, a function bundle that did not build. Fix on `main`, release again. |
| "Require the deploy secrets and variables" | A secret or a variable is missing from the `release` environment. The error names it. For `INQUIRY_FUNCTION_NAME`: it is unset ([step 5](#5-set-the-environments-secrets-and-variables)), or it holds an ARN where the bare name belongs. Nothing was deployed. |
| "Assume the deploy role" with `Not authorized to perform sts:AssumeRoleWithWebIdentity` | The job's identity does not match the role's trust policy: the environment is not named `release`, the repository was renamed, transferred or recreated, the Terraform has not been applied, or the `AWS_DEPLOY_ROLE_ARN` secret holds something other than the role's ARN. |
| A deploy waits and never starts | The environment has required reviewers and is waiting for an approval. |
| The deploy job fails at once, before any step | The environment's branch and tag rule does not allow the ref the run was started from. |
| "Update the function code, unless it is already live" with `ResourceNotFoundException` | `INQUIRY_FUNCTION_NAME` names a function that does not exist: a typing error, or the Terraform with the booking form has not been applied. The site was not touched. |
| The same step with `AccessDenied` | The role may update one function, and the variable names another; or the last apply is older than the booking form, so the role has no right to update any. The site was not touched. |
| The same step: the wait fails, or "the live code's hash … is not this build's" | The update did not finish within five minutes, or another update landed in between. The site was not touched. Run the workflow again. |
| An upload step with `AccessDenied` | The `SITE_BUCKET` secret names a bucket other than the one the role may write to. |
| "Invalidate CloudFront" with `AccessDenied` | `CLOUDFRONT_DISTRIBUTION_ID` is not the distribution the role may invalidate. |
| "Smoke test the function through CloudFront" with `HTTP 503` and a body of `{"error":"not_deployed"}` | The function behind `/api/*` holds Terraform's placeholder, not this build: an apply recreated it after the update step. The pages are out. Run the workflow again. |
| The smoke test with `HTTP 404` and a body starting `<!doctype html>` | CloudFront answered with the site's own 404 page. Either the distribution has no `/api/*` route yet (the Terraform with the booking form has not been applied, or is still rolling out), or CloudFront was refused by the function and swapped that `403` for the 404 page. The pages are out and the form does not work: apply, wait for the rollout, run the workflow again. |
| The smoke test with `HTTP 429` | The form is switched off ([Switch the booking form off](#switch-the-booking-form-off)). |

A deploy that fails partway can be run again as it is: every step is safe to
repeat, and nothing is deleted until all the new files are up. A failure in
the function step leaves the pages as they were. A failure in the smoke test
leaves both the function and the pages deployed.

Running an older run's deploy job again (Actions → that run → Re-run jobs)
puts that older build back, function, pages and bundles together, for as long
as its build artifacts are kept (7 days). To go back to an earlier release on
purpose, use [Roll back](#roll-back), which rebuilds from the tag.
