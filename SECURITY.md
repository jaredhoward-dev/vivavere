# Security policy

This repository holds the source of [vivavere.com](https://vivavere.com/) (a
static site: prerendered HTML, CSS and a small amount of first-party
JavaScript, with no accounts and no database of visitors or requests), the
function behind its booking form (`api/`: it receives a submitted form at
`/api/inquiry` and sends two emails) and the Terraform for the domain, mail
DNS, hosting and that function.

## Reporting a vulnerability

Please **do not** open a public GitHub issue or pull request for a security
vulnerability. Public issues are indexed and disclosed the moment they land.

Report it privately, either way:

- **GitHub private vulnerability reporting:** the repository's **Security**
  tab → **Report a vulnerability**
  ([direct link](https://github.com/jaredhoward-dev/vivavere/security/advisories/new)). Only the maintainers see
  the report, and the fix is coordinated in that draft advisory.
- **Email:** [contact@vivavere.com](mailto:contact@vivavere.com), with a
  subject starting "Security report".

Include:

- A description of the vulnerability and its impact
- The component or surface affected (the live site, the booking form's API, a
  workflow, the Terraform)
- Steps to reproduce (a minimal proof of concept if possible)
- The commit SHA or release tag where you observed it

## What to expect

| Step | Target |
| --- | --- |
| Acknowledgement | 3 business days |
| Severity triage + initial response | 7 days |
| Fix or coordinated-disclosure plan (High / Critical) | 30 days |
| Fix (Medium / Low) | next release |

## Disclosure

Coordinated: the advisory is published once a fix is rolled out. Reporters are
credited in the advisory unless they ask to remain anonymous.

## Supported versions

The live site is built from the latest release. It is the only supported
version; older tags are kept for rollback and receive no security backports.

## Scope

In scope:

- The deployed site at `vivavere.com`: its pages, its first-party JavaScript
  and the response headers set in `infra/site.tf`.
- The booking form's API at `vivavere.com/api/` and its code in `api/`: for
  example a way to make it send chosen text to an address, to get around its
  rate limits, to reach the function without going through CloudFront, or to
  make it log or reveal what a visitor typed.
- The GitHub Actions workflows under `.github/workflows/`, including the
  deploy workflow and the role it assumes.
- The Terraform in `infra/` (hosting, DNS, mail records, the function's
  permissions).
- Anything committed here that should not be public.

Out of scope:

- Issues in dependencies, GitHub Actions or the hosting providers alone.
  Please report those upstream, then optionally let us know.
- Denial-of-service or load testing against the live site, credential
  stuffing, and social engineering or impersonation of the business or its
  clients.
- Submitting the live booking form in volume, or with other people's
  addresses. Each request emails a real person; show the problem with one or
  two requests to an address of your own, or against a local copy
  (`docs/run-locally.md`, which sends nothing).
- Mail spoofing reports that do not show a gap in the published SPF, DKIM or
  DMARC records.
- Best-practice suggestions with no concrete impact.
- Issues that require a malicious maintainer or a compromised developer
  machine.

## Defensive scaffolding

This repository ships with:

- **Secret scanning.** `.github/workflows/secret-scan.yml` runs TruffleHog on
  every push and pull request (as part of the required `CI gate`), and over
  the full history weekly through `.github/workflows/secret-scan-sweep.yml`,
  which opens a `secret-scan` issue when that sweep fails. A verified (live)
  or unverifiable credential fails it. `.pre-commit-config.yaml` runs gitleaks
  locally before a commit.
- **Dependency audit.** `.github/workflows/audit.yml` audits the lockfile
  weekly and keeps a tracking issue open while moderate-or-higher findings
  exist.
- **Static analysis.** `.github/workflows/security.yml` runs CodeQL on the
  JavaScript/TypeScript and on the workflows, on every pull request and
  weekly.
- **Infrastructure scanning.** `.github/workflows/terraform.yml` runs a Trivy
  configuration scan over `infra/` when it changes.
- **Workflow and dependency scanning.**
  `.github/workflows/supply-chain-scan.yml` runs zizmor over the workflows and
  osv-scanner over the lockfile (offline OSV database, no package list sent
  anywhere) on every pull request, push to `main` and weekly.
- **Supply-chain scoring.** `.github/workflows/scorecard.yml` runs OpenSSF
  Scorecard weekly; results go to the Security tab.
- **Automated updates.** `.github/dependabot.yml` opens grouped weekly pull
  requests with a 7-day release cooldown. GitHub Actions are pinned to commit
  SHAs and their bumps always get a human review.
- **No stored cloud credentials.** The deploy workflow signs in to AWS with
  GitHub OIDC, from one GitHub environment, as a role limited to the site's
  bucket, its CDN invalidation and replacing the booking function's code. The
  function sends mail through its own role, as one address, with no API key or
  SMTP password anywhere.
- **Booking form.** The function is reachable only through the site's CDN,
  rate-limits per visitor and per day, sends a confirmation that repeats none
  of the visitor's text, and logs no personal data. Alarms email the owner
  when a send fails or a limit trips. The design and its known gap (no
  CAPTCHA) are in [`docs/inquiry-backend.md`](docs/inquiry-backend.md).

The CodeQL, Trivy, zizmor, osv-scanner and Scorecard results are advisory:
they go to code scanning and do not block a merge on their own.

## What this policy is not

This policy covers vulnerabilities in the site and its infrastructure. It does
not cover questions about coaching programs, bookings or how personal
information is handled: those are answered by the site's
[Privacy](https://vivavere.com/privacy/) page and by
[contact@vivavere.com](mailto:contact@vivavere.com).
