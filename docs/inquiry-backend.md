# Inquiry backend: decision record

How the booking form sends a request, why it is built this way, and the facts
the design relies on. Every fact below names its source and was checked on
2026-12-25. Prices, quotas and sender rules change: check the source again
before relying on a number.

This describes the design, and [As built](#as-built) says where the code
settled on something more specific. The code is in `api/` and `infra/`; how
CloudFront passes a request to the function is in
[`infra/README.md` § Booking inquiries](../infra/README.md#booking-inquiries).

## What was chosen

- **Same-origin POST.** The form posts JSON to `/api/inquiry` on the site's own
  domain. No third-party request, no CORS, nothing new for the browser to trust.
- **A Lambda function URL with IAM auth, behind the CDN's origin access
  control.** CloudFront routes `/api/*` to the function and signs each origin
  request. The function URL refuses anything CloudFront did not sign, so the
  function cannot be called around the CDN.
- **Amazon SES (API v2) from the site's own domain, with a custom MAIL FROM.**
  One email to the owner's mailbox with the request, one confirmation to the
  visitor. Easy DKIM signs with the site's domain; the custom MAIL FROM is a
  subdomain with its own SPF record, so the apex SPF (which authorizes only the
  mailbox provider) does not change.
- **DynamoDB counters for rate limits.** Short-lived counters keyed by a keyed
  hash (HMAC) of the visitor's IP address or of the address a confirmation
  would go to. The hourly counter is set to expire just after its hour and the
  daily ones a day after their own day; DynamoDB then removes them, usually
  within a few days. Neither address is stored.
- **Honeypot, timing check and rate limits.** A hidden field people never fill,
  a minimum time between opening the form and submitting it, per-visitor
  limits, a cap on confirmations to any one address and a daily cap on the
  whole form. A request that looks automated gets the same answer as a real
  one, and nothing is sent.
- **No CAPTCHA.**
- **No database of requests.** A request lives on as email: in the owner's
  mailbox and, as the confirmation, in the visitor's. The confirmation repeats
  nothing the visitor typed: it names the program they chose, looked up from
  its id, and not even their name.
- **Logs without personal details.** The function logs that a request happened
  and how it ended, with no name, address, IP address or message text. Kept
  30 days.

## As built

Where the implementation is more specific than the design above. The
authority for each is the file named; if this section and the code differ, the
code is right and this section is stale.

- **Limits** (`api/src/rateLimit.ts`; the defaults are in
  `infra/variables.tf`): per visitor address, 5 requests an hour and 10 a UTC
  day; for everyone together, 100 a UTC day; per recipient address, 2
  confirmations a UTC day, after which the owner still gets the request and
  only the confirmation is left out. A refused request still counts toward
  its own address's limits, never toward the daily cap.
- **One inbox is one recipient, however it is written**
  (`recipientMailbox` in `api/src/rateLimit.ts`): the count drops a `+tag` at
  every domain, and at Gmail also the dots in the name, with
  `googlemail.com` counted as `gmail.com`. Otherwise `name+1@`, `name+2@`,
  `n.ame@` and so on would each get their own two confirmations in the same
  inbox. Only the count uses this form; mail goes to the address as typed.
- **An IPv6 visitor is counted as its /64** (`api/src/clientAddress.ts`): one
  home or phone is handed a whole /64 and could use a new address from it for
  every request. The address comes from the CDN's view of the connection,
  never from `X-Forwarded-For`, which a client can write. A request that
  arrives without it is counted in one bucket shared by everyone and logged
  as `inquiry.no_client_address`, which alarms.
- **The rate store fails open** (`api/src/rateLimit.ts`). If DynamoDB cannot
  be reached, a count is treated as under its limit: a booking request is what
  the site exists to receive, and failing closed would let anyone who can make
  the table throttle switch the form off. What bounds that state is an
  allowance of 20 uncounted requests an hour per running copy of the function;
  past it the answer is `503`. Each failure is logged as
  `inquiry.rate_store_error`, which alarms.
- **Health endpoint.** `GET /api/health` answers `200 {"ok":true}` and touches
  nothing. The deploy's last step asks it, through CloudFront, whether the
  real code is live; Terraform's placeholder answers `503`.
- **The API never answers 403 or 404** (`api/src/app.ts`): CloudFront swaps
  both for the site's HTML 404 page, so an unknown path gets a JSON `400`.
- **Timeouts.** The function has 10 seconds (`inquiry_timeout_seconds`) and
  CloudFront waits 5 seconds longer. Inside that, each round of counting stops
  at 0.75 s and each send at 3 s, two of each at most: 7.5 s in the worst case
  (`api/src/mailer.ses.ts`). The form gives up after 15 seconds
  (`src/lib/inquirySubmit.ts`).
- **Runtime:** `nodejs24.x` on arm64, 256 MB (`infra/inquiry.tf`).
- **Log events** (`api/src/log.ts`; the table is in `api/README.md`): one JSON
  line per event. Besides the outcomes the design names there are
  `inquiry.confirmation_skipped` (the recipient cap) and `inquiry.error`, for
  anything the function did not expect: it answers `503` and logs the error's
  class name, never its message, because a message can quote the request.
- **Log retention:** 30 days, set on a log group Terraform creates before the
  function first runs (`inquiry_log_retention_days`).
- **Alarms** (`infra/alarms.tf`), eleven, all emailing the budget alert
  addresses through one SNS topic: the function's `errors` and `throttles`;
  seven that count a logged event (`owner-send-failed`, `confirmation-failed`,
  `global-cap`, `rate-store-error`, `no-client-address`, `unexpected-error`,
  `misconfigured`); and the account's `ses-bounce-rate` (above 2.5%) and
  `ses-complaint-rate` (above 0.05%). CloudWatch's free allowance is ten
  alarms and ten custom metrics, so the eleventh alarm is the one that costs.
- **Mail delivery requires TLS** and the configuration set suppresses
  addresses that hard-bounce or complain (`infra/ses.tf`). The function's role
  may send as the one From address and no other.
- **The off switch** is the function's reserved concurrency set to `0`
  ([`deploy.md` § Switch the booking form off](deploy.md#switch-the-booking-form-off)).
  There is no switch for the confirmation alone.

## What was rejected

| Option | Why not |
|---|---|
| Keep the `mailto:` link only | It fails for anyone with no mail app set up, the visitor cannot tell whether anything was sent, and the owner never hears about the ones that gave up. |
| A hosted form service | A third party would receive every request and the site would make a third-party request or redirect, which the privacy page and the build check rule out. It also adds a vendor account for a few posts a day. |
| A third-party email API | Another processor for visitor data and another secret to hold. The domain's DNS and hosting are already in AWS, where SES needs no stored credential: the function's role is its permission. |
| A CAPTCHA service | A third-party script on a site that loads none, a cost in accessibility, and friction on a form that expects a few requests a day. See [Known gap](#known-gap-no-captcha). |
| AWS WAF | Cost out of proportion. Until 2027-01-31: $5.00 per web ACL per month, $1.00 per rule per month, $0.60 per million requests. From 2027-02-01: $0.01 per hour per protected resource (about $7.30 a month) plus $0.60 per million requests, with CAPTCHA and Challenge actions included. Either way, several dollars a month against an expected bill of cents. CloudFront's flat-rate plans include WAF; this record assumes the distribution stays on pay-as-you-go. Source: https://aws.amazon.com/waf/pricing/ (checked 2026-12-25). |
| Storing requests in a table | A second copy of personal data to secure, expire and delete on request, for no gain: the owner works from the mailbox. |

## Facts and sources

### 1. The SES sandbox and production access

Source for this section unless noted:
https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html
(checked 2026-12-25).

- Every new SES account starts in the sandbox, and "the sandbox status for your
  account is unique per each AWS Region". Sending quotas are per Region too.
- In the sandbox you can send only **to** verified email addresses and domains
  (or the mailbox simulator), at most 200 messages per 24 hours and 1 message
  per second.
- Consequence for this form: with the site's domain verified as a domain
  identity, the email to the owner's address on that domain goes out in the
  sandbox. The confirmation to a visitor's address does not, until production
  access is granted. A verified domain identity also covers sending **from**
  any address on the domain
  (https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html, checked
  2026-12-25).
- Identities are per Region: "you must create and verify a separate identity
  for each Region" (creating-identities page above).
- Requesting production access, as documented today: SES console → Account
  dashboard → in the "Your Amazon SES account is in the sandbox" box choose
  **View Get set up page** → **Request production access**. `infra/README.md`
  gives the button as sitting in that box directly, with this path as the
  older one; the AWS page is the source here, and
  [`deploy.md`](deploy.md#request-ses-production-access) names both. The form asks for
  mail type (Marketing or Transactional; this form is Transactional), website
  URL, up to four additional contact addresses, preferred contact language, and
  an acknowledgement that you only send to people who asked for it and have a
  process for bounces and complaints. The CLI equivalent is
  `aws sesv2 put-account-details --production-access-enabled ...`.
- Review time: "The AWS Support team provides an initial response to your
  request within 96 hours", longer if they ask for more information. That is
  the bound to plan for. `infra/README.md` says "usually within a day", which
  is the common experience, not something the AWS page promises.
- What helps, per the same page: verify the domain first ("a best practice that
  helps to get your production access request approved faster"). What AWS says
  it is screening for is unsolicited or malicious mail, so a reply to any
  follow-up should say plainly: one message per form submission, sent only to
  the address the visitor typed, no list, no marketing, bounces and complaints
  handled by the account-level suppression list and reputation alarms.

### 2. What it costs

Volume assumed: about five form posts a day, so about 150 function calls and
300 emails a month.

| Service | Price | At this volume | Source (checked 2026-12-25) |
|---|---|---|---|
| SES outbound | $0.10 per 1,000 emails; attachments $0.12 per GB (none sent) | about $0.03 | https://aws.amazon.com/ses/pricing/ |
| Lambda | $0.20 per million requests; $0.0000166667 per GB-second (x86; the function runs on arm64, which is priced lower). Free tier: one million requests and 400,000 GB-seconds a month | $0.00 | https://aws.amazon.com/lambda/pricing/ |
| DynamoDB on-demand | $0.625 per million writes, $0.125 per million reads (figures from the page's worked example for US East); first 25 GB of storage free. TTL deletes happen "without consuming write throughput" | under $0.01 | https://aws.amazon.com/dynamodb/pricing/on-demand/ and https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html |
| CloudWatch | Free tier: 5 GB of log data and 10 alarm metrics a month. Beyond it, $0.10 per standard alarm metric a month; log ingestion $0.50 per GB (from the page's worked examples) | $0.00 while within the ten free alarm metrics, else $0.10 per extra alarm | https://aws.amazon.com/cloudwatch/pricing/ |
| CloudFront (pay-as-you-go) | Always free: 1 TB out and 10,000,000 requests a month. Beyond it, $0.0100 per 10,000 HTTPS requests (US); origin fetches from AWS origins are free | $0.00 | https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/ |

**Expected total: a few cents a month**, plus $0.10 for each alarm past the
free ten across the account. Eleven alarms were built, one past the
allowance, so about $0.10 a month of that is already spent.

Free tier for a new account: the SES pricing page no longer describes a
monthly allowance of free messages. It says new customers get "up to $200 in
AWS Free Tier credits" usable on SES among other services; the Free Tier page
says the free plan ends six months after the account opens or when credits run
out (https://aws.amazon.com/free/, checked 2026-12-25). Whether credits apply
depends on when and how the account was created, so the estimate above assumes
none.

What could make it larger:

- **A flood of posts.** Each one costs a CloudFront request, a function call
  and two counter writes when it is refused (four when it is accepted). At the prices above a
  million refused posts comes to a few dollars. The daily cap bounds the email, not the
  requests. The account's budget alarm is the backstop.
- **Alarms** past the free ten.
- **Optional SES features** nobody should switch on for this: a dedicated IP
  ($24.95 a month) or Virtual Deliverability Manager ($0.07 per 1,000 emails).
- **Adding WAF** (prices above).
- **Moving the distribution to a CloudFront flat-rate plan** changes the
  request allowance (the $0 plan includes 1,000,000 requests a month;
  https://aws.amazon.com/cloudfront/pricing/, checked 2026-12-25).

### 3. Function URL behind origin access control, and the runtime

Source:
https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-lambda.html
(checked 2026-12-25).

- The function URL's `AuthType` must be `AWS_IAM`.
- "If you use `PUT` or `POST` methods with your Lambda function URL, your users
  must compute the SHA256 of the body and include the payload hash value of the
  request body in the `x-amz-content-sha256` header when sending the request to
  CloudFront. Lambda doesn't support unsigned payloads." So the form computes
  the hash of the exact bytes it posts and sends it in that header. A post
  without it, or with a hash of different bytes, is refused before the function
  runs.
- CloudFront's service principal (`cloudfront.amazonaws.com`) needs two
  permissions on the function, each conditioned on the distribution's ARN:
  `lambda:InvokeFunctionUrl` and `lambda:InvokeFunction`. The Lambda guide
  adds: "Starting in October 2025, new function URLs will require both", and
  recommends the `lambda:InvokedViaFunctionUrl` condition on the second so the
  function can only be invoked through its URL
  (https://docs.aws.amazon.com/lambda/latest/dg/urls-auth.html, checked
  2026-12-25).
- Runtimes: `nodejs24.x` is supported, on Amazon Linux 2023, with deprecation
  forecast for 2028-04-30 (function creation blocked 2028-06-01, updates
  2028-07-01). `nodejs26.x` is also listed (deprecation 2029-04-30) and
  `nodejs22.x` (2027-05-30). AWS marks these dates as subject to change.
  Source: https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html
  (checked 2026-12-25).

### 4. Sender rules

Google (https://support.google.com/a/answer/81126 and its FAQ
https://support.google.com/a/answer/14229414, checked 2026-12-25):

- All senders to personal Gmail accounts: SPF or DKIM, valid forward and
  reverse DNS for the sending IP, TLS, RFC 5322 formatting, and a user-reported
  spam rate kept below 0.1% and never reaching 0.3%.
- Bulk senders (close to 5,000 or more messages to personal Gmail accounts in
  24 hours, counted per primary domain; the status is permanent once reached):
  SPF and DKIM, a DMARC record (`p=none` is enough), the From domain aligned
  with the SPF or DKIM domain, and one-click unsubscribe on marketing and
  subscribed messages.
- Transactional mail: one-click unsubscribe is required only for marketing and
  promotional messages. The FAQ names "form submission confirmations" among the
  transactional examples that are excluded.

Yahoo (https://senders.yahooinc.com/best-practices/ and
https://senders.yahooinc.com/faqs/, checked 2026-12-25):

- All senders: SPF or DKIM at minimum, spam rate below 0.3%.
- Bulk senders: SPF and DKIM, DMARC of at least `p=none` that passes, From
  aligned with SPF or DKIM (relaxed alignment is fine), one-click unsubscribe
  for marketing and subscribed messages. Yahoo does not publish a volume
  threshold: "We will not specify a volume threshold."
- One-click unsubscribe "is only required for promotional/marketing messages".

One-click unsubscribe itself is RFC 8058 (https://www.rfc-editor.org/rfc/rfc8058,
checked 2026-12-25). This form sends no marketing mail, so it carries none.

Where this design stands: a few messages a day is far below any bulk
threshold, and it meets the bulk bar anyway. SES signs with the site's domain
(DKIM aligned), the custom MAIL FROM subdomain passes SPF and aligns under
relaxed alignment, and the domain publishes DMARC. TLS and reverse DNS are on
SES's side of the sending and were not checked here. SES notes that SPF alignment needs the domain's DMARC record not
to set `aspf=s`
(https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-dmarc.html
and https://docs.aws.amazon.com/ses/latest/dg/mail-from.html, checked
2026-12-25). The custom MAIL FROM needs exactly one MX record
(`feedback-smtp.<region>.amazonses.com`) and an SPF TXT record on the
subdomain, and the subdomain must be used for nothing else.

SES's own review of an account
(https://docs.aws.amazon.com/ses/latest/dg/reputationdashboardmessages.html and
https://docs.aws.amazon.com/ses/latest/dg/reputationdashboard-cloudwatch-alarm.html,
checked 2026-12-25):

- Keep the bounce rate below 2% and the complaint rate below 0.1%. If either
  "rises well above this level" SES places the account under review, and may
  pause sending if it stays high. AWS suggests alarms at 0.02 on
  `Reputation.BounceRate` and 0.001 on `Reputation.ComplaintRate`.
- Rates are calculated over a "representative volume" that differs per account,
  so at a few messages a day one bounce does not translate directly into a
  percentage.
- Bounces to verified addresses and domains do not count, so mail to the
  owner's own mailbox cannot hurt the bounce rate.
- As built, the alarms fire above 0.025 on `Reputation.BounceRate` and above
  0.0005 on `Reputation.ComplaintRate` (`infra/alarms.tf`): the bounce alarm a
  little above AWS's suggested 0.02, the complaint alarm at half its suggested
  0.001. The comments there describe them as half of a 5% and a 0.1% review
  level; the 5% figure is one this record could not find on a current AWS
  page ([Not confirmed](#not-confirmed)).

The account-level suppression list
(https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list.html,
checked 2026-12-25): on by default for bounces and complaints on accounts that
began using SES after 2019-11-25. Only hard bounces are added. A send to a
suppressed address is accepted by SES but not delivered, and does not count
toward the reputation rates. Addresses stay until removed. The list is per
account and Region. Gmail does not pass complaint data to SES, so a Gmail user
pressing Spam is not added to it.

### 5. CAN-SPAM

General information, not legal advice.

Source: FTC, "CAN-SPAM Act: A Compliance Guide for Business",
https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business
(checked 2026-12-25).

- The guide sorts email content into commercial, transactional or
  relationship, and other. Transactional or relationship content "facilitates
  an already agreed-upon transaction or updates a customer about an ongoing
  transaction".
- A message whose primary purpose is transactional or relationship "may not
  contain false or misleading routing information" and is "otherwise exempt
  from most provisions of the CAN-SPAM Act".
- A message that mixes the two is treated as commercial if the subject line
  would lead a recipient to think so, or if the transactional part does not
  come at the beginning.
- The guide's list of transactional examples does not name a reply to a
  contact-form request, so which of the two non-commercial categories a
  confirmation falls in is not settled by the guide. Either way the practical
  rule is the same, and the design follows it: the confirmation says only that
  the request arrived and what happens next, carries no offer, promotion or
  newsletter sign-up, and has a truthful From address, Reply-To and subject.
  Adding marketing to it would change the analysis.

### 6. Privacy law context

General information, not legal advice. Ask counsel before relying on any of it.

- California's CCPA applies to for-profit businesses that do business in
  California and meet at least one threshold: gross annual revenue of
  $26.625 million or more (the figure in effect from 2025-01-01; the statute's
  original figure was $25 million); buying, selling or sharing the personal
  information of 100,000 or more California residents or households; or
  deriving 50% or more of annual revenue from selling or sharing California
  residents' personal information. Sources:
  https://cppa.ca.gov/faq.html and https://oag.ca.gov/privacy/ccpa (checked
  2026-12-25). The Attorney General's page still shows $25 million; the
  agency's page shows the adjusted figure.
- A one-person coaching business with a form that gets a few requests a day
  does not plausibly reach any of those. That is an observation about the
  numbers, not a conclusion that no privacy law applies: other states have
  their own laws and thresholds, which were not researched here. **Ask
  counsel.**
- Good practice regardless, and what the privacy page does: say what is
  collected, why, who processes it, how long it is kept, and how to ask to see
  or delete it. Say nothing the site does not do. The privacy page makes no
  claim of compliance with any named law, and the test suite bans such claims.

### 7. Abuse of forms that send email

- **The attack.** Since 2015 "web forms for mailing lists and other services
  have been exploited" by bulk submissions with forged addresses, flooding a
  victim's inbox with confirmation messages so they miss real security
  notices. Source: M3AAWG, "Recommendation on Web Form Signup Attacks",
  October 2017, https://www.m3aawg.org/WebFormAttacks (checked 2026-12-25).
- **Why the confirmation repeats nothing the visitor typed.** A form that
  mails visitor-written text to a visitor-chosen address is a way to send
  anyone a message from the site's domain. AWS lists the fix under its
  "Vulnerable Site" notice: "add a CAPTCHA, limit the rate at which emails can
  be sent, remove the ability of users to submit custom content". Source:
  https://docs.aws.amazon.com/ses/latest/dg/reputationdashboardmessages.html
  (checked 2026-12-25). The design does the second and third. It also caps
  confirmations to any one address at two a day, which bounds what the attack
  above can put in one inbox through this form.
- **Rate limiting.** Recommended by the AWS page above. OWASP's cheat sheets
  say the same for flows that send email on request: "Implement rate limiting
  and monitoring" and use consistent responses
  (https://cheatsheetseries.owasp.org/cheatsheets/Email_Validation_and_Verification_Cheat_Sheet.html,
  checked 2026-12-25). The function's identical answer to a suspected bot
  follows the consistent-response advice.
- **Address checks.** "Format validation does not prove mailbox access"
  (https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html,
  checked 2026-12-25). The form's address check only keeps out values that
  could not be an address, could carry a second recipient, or would be
  written to as a different address than the one typed: `/`, `?`, `#` or `%`
  in the domain (read as the end of a URL's host, or decoded, when the domain
  is put in its ASCII form) and a dot first, last or twice together (SES
  refuses those). `api/README.md` has the detail.

#### Known gap: no CAPTCHA

Both M3AAWG ("All web forms which are publicly exposed should also be
protected ... i.e., CAPTCHA systems of various types") and AWS ("Every form
should include a CAPTCHA", under its listbombing notice on the page above)
recommend a CAPTCHA. This design does not have one. It relies on the honeypot,
the timing check, per-visitor limits, the per-recipient cap, the daily cap and
a confirmation that carries no visitor text. That holds against bots that fill every field and
against volume from one address. It does not stop a script written for this
form that posts slowly from many addresses; the daily cap limits how much mail
such a script can cause. This is an accepted risk at this volume and the first
thing to revisit (see below).

## Not confirmed

- **The exact rates at which SES starts a review or pauses sending.** Current
  AWS pages give only the recommended levels (2% bounce, 0.1% complaint) and
  "well above". Figures such as 5% and 10% for bounces or 0.5% for complaints
  circulate, but were not found on a current AWS page.
- **Whether the production-access request is followed by questions** about the
  use case. The documented form has no free-text field; AWS says only that it
  may need more information. `infra/README.md` lists a "Use case description"
  field, which the AWS page does not show today.
  [`deploy.md`](deploy.md#request-ses-production-access) has answers ready for
  either.
- **Sending to a verified domain in the sandbox**, as one sentence. The
  sandbox page says recipients must be "verified email addresses and domains";
  that a domain identity covers every address on the domain as a recipient is
  the natural reading, and is not spelled out there. Test it with one send
  before relying on it.
- **Per-unit prices read from worked examples, not rate tables:** DynamoDB
  on-demand reads and writes, CloudWatch log ingestion ($0.50 per GB) and log
  storage. The Lambda Arm price and any separate price for function URLs were
  not readable on the page. None of these moves the estimate off "cents".
- **Whether new-account credits apply** to this account.
- **Honeypot and timing checks** have no primary or standards-body source that
  was found. They are common practice, cost visitors nothing, and are backed
  here by rate limits that do have sources.
- **Where the mailbox provider stores mail.** Its privacy page names the
  company's seat (Switzerland) and says nothing about the country or the
  datacentre provider holding mailboxes
  (https://www.migadu.com/privacy/, checked 2026-12-25). The site's privacy
  page therefore makes no claim about it.
- **Which CAN-SPAM category** a contact-form confirmation falls in (section 5).
- **State privacy laws other than California's** (section 6).

## Sources that disagree

- The CCPA revenue threshold: $25 million on the Attorney General's page,
  $26.625 million on the privacy agency's page. The second is the adjusted,
  current figure.
- SES review time: older write-ups say 24 hours. The current AWS page says an
  initial response within 96 hours.
- SES free tier: older write-ups describe a monthly allowance of free
  messages. The current pricing page describes account credits only.

## When to revisit

- **Spam reaches the mailbox, or confirmations go to people who never used the
  form.** Add a CAPTCHA or challenge first. From 2027-02-01 WAF's Challenge
  and CAPTCHA actions are included in its base price, which changes the cost
  comparison above.
- **The daily cap trips** on a day with no real surge. Someone is scripting
  the form.
- **An SES reputation alarm fires**, or AWS puts the account under review.
  The confirmation is what can bounce (the email to the owner cannot count
  against the account). Nothing built pauses it alone: switch the form off
  ([`deploy.md`](deploy.md#switch-the-booking-form-off)), which leaves
  visitors the "Email me instead" link, and find the cause before turning it
  back on.
- **Volume grows** past a few dozen requests a day, or the owner wants to
  search or report on requests. Then a table of requests, with its own
  retention and deletion, may be worth its cost, and the privacy page must
  change first.
- **Marketing mail** of any kind is proposed from this domain. That brings in
  unsubscribe rules (section 4) and the commercial-message rules (section 5),
  and belongs on a separate subdomain and configuration.
- **The runtime nears its deprecation date** (section 3).
- **Any change to what the form collects, who processes it, or how long logs
  are kept.** Update the privacy page and its date in the same change.
