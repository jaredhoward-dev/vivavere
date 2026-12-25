variable "aws_region" {
  description = "Primary AWS region for this module."
  type        = string
  default     = "us-east-1"
}

variable "project" {
  description = "Project slug used for resource naming + default_tags."
  type        = string
  default     = "vivavere"
}

variable "environment" {
  description = "Deployment environment. Part of resource names and tags."
  type        = string
  default     = "prod"
}

variable "domain_name" {
  description = "The registered apex domain. It must be registered through Route 53 in this account, which creates the public hosted zone of the same name that domain.tf, email.tf and site.tf look up (README.md § Domain)."
  type        = string
  default     = "vivavere.com"

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?\\.[a-z]{2,}$", var.domain_name))
    error_message = "domain_name must be a registered apex such as vivavere.com, not a subdomain: domain.tf manages the domain's registration, and only the apex has one."
  }
}

variable "monthly_budget_limit_usd" {
  description = "Monthly AWS spend ceiling (USD) for the account-wide budget. The account holds one hosted zone (0.50 USD/month), a state bucket, the website's bucket and CloudFront distribution, which at a small site's traffic sit inside CloudFront's always-free allowance and cost cents (README.md § Website hosting), and the inquiry form's function, table and mail, which add cents at most (README.md § Booking inquiries); the domain's yearly renewal is billed separately by Route 53 Domains and lands as one spike, so 10 leaves room for it without hiding a runaway."
  type        = number
  default     = 10

  validation {
    condition     = var.monthly_budget_limit_usd > 0
    error_message = "monthly_budget_limit_usd must be positive — a zero budget alerts on the first cent and trains everyone to ignore it."
  }
}

variable "budget_alert_emails" {
  description = "Addresses that receive every budget notification and every alarm about the inquiry form (alarms.tf). No default: this repo is public, so the real address lives only in the operator's tfvars (canonical copy in the private infra-secrets repo)."
  type        = list(string)

  validation {
    condition     = length(var.budget_alert_emails) > 0
    error_message = "Provide at least one address in budget_alert_emails — a budget with no subscribers alerts no one."
  }

  validation {
    condition     = alltrue([for e in var.budget_alert_emails : can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", e))])
    error_message = "Every entry in budget_alert_emails must be an email address."
  }

  validation {
    condition     = alltrue([for e in var.budget_alert_emails : !can(regex("(?i)@example\\.(com|org|net)$", e))])
    error_message = "budget_alert_emails still holds the example placeholder — replace it with a real address."
  }
}

variable "migadu_verification_token" {
  description = "Migadu's ownership token for the domain: the value after `hosted-email-verify=` at admin.migadu.com → Domains → <domain> → DNS Configuration. Not secret (it is published in DNS), but account-specific, so it lives in the operator's tfvars. Null until the domain is added in Migadu; every other mail record is created anyway."
  type        = string
  default     = null

  validation {
    condition     = var.migadu_verification_token == null || can(regex("^[A-Za-z0-9]+$", var.migadu_verification_token))
    error_message = "migadu_verification_token is the bare token, such as p8dxwnab, not the whole hosted-email-verify=... string."
  }
}

variable "dmarc_policy" {
  description = "What receivers do with mail that fails DMARC. Starts at `none` (monitor only); raise to `quarantine`, then `reject`, once aggregate reports show Migadu mail aligning."
  type        = string
  default     = "none"

  validation {
    condition     = contains(["none", "quarantine", "reject"], var.dmarc_policy)
    error_message = "dmarc_policy must be none, quarantine or reject."
  }
}

variable "dmarc_report_email" {
  description = "Mailbox that receives DMARC aggregate reports (rua), such as contact@<domain> on Migadu. Published in DNS. Must be on the domain itself: receivers drop reports addressed to another domain that has not authorized them. Null publishes the policy with no reporting address."
  type        = string
  default     = null

  validation {
    condition     = var.dmarc_report_email == null || can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.dmarc_report_email))
    error_message = "dmarc_report_email must be an email address."
  }

  validation {
    condition     = var.dmarc_report_email == null || can(regex("@${replace(lower(var.domain_name), ".", "\\.")}$", lower(var.dmarc_report_email)))
    error_message = "dmarc_report_email must be a mailbox on the domain itself; receivers drop reports addressed to another domain that has not authorized them."
  }
}

variable "site_noncurrent_version_days" {
  description = "Days the site bucket keeps a replaced or deleted object's old version before expiring it. This is the window for recovering from a bad deploy by hand; the usual rollback, redeploying an older release, does not depend on it."
  type        = number
  default     = 30

  validation {
    condition     = var.site_noncurrent_version_days >= 1 && floor(var.site_noncurrent_version_days) == var.site_noncurrent_version_days
    error_message = "site_noncurrent_version_days must be a whole number of days, at least 1."
  }
}

variable "github_repository" {
  description = "The GitHub repository whose deploy workflow may publish the site, as owner/name. Public information, so the real value is the default. With the two IDs below it forms the only identity the deploy role trusts."
  type        = string
  default     = "jaredhoward-dev/vivavere"

  validation {
    condition     = can(regex("^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?/[A-Za-z0-9._-]+$", var.github_repository))
    error_message = "github_repository must be owner/name, such as jaredhoward-dev/vivavere, with no wildcard: the deploy role trusts exactly one repository."
  }
}

variable "github_repository_owner_id" {
  description = "Numeric ID of the repository's owner (`gh api repos/<owner>/<name> --jq .owner.id`). Part of the immutable OIDC subject GitHub issues for this repository; public, like the name. It only changes if the repository moves to another owner."
  type        = string
  default     = "357177875"

  validation {
    condition     = can(regex("^[0-9]+$", var.github_repository_owner_id))
    error_message = "github_repository_owner_id must be the numeric owner ID, digits only."
  }
}

variable "github_repository_id" {
  description = "Numeric ID of the repository (`gh api repos/<owner>/<name> --jq .id`). Part of the immutable OIDC subject; public, like the name. A repository deleted and recreated under the same name gets a new ID, and loses the deploy role until this is updated, which is the point."
  type        = string
  default     = "1400885769"

  validation {
    condition     = can(regex("^[0-9]+$", var.github_repository_id))
    error_message = "github_repository_id must be the numeric repository ID, digits only."
  }
}

variable "github_deploy_environment" {
  description = "The GitHub environment the deploy job runs in. The deploy role trusts only jobs that name it, so the environment's rules in the repository settings (allowed branches and tags, reviewers) are what gate a deploy. It must match `environment:` in the deploy workflow."
  type        = string
  default     = "release"

  validation {
    condition     = can(regex("^[A-Za-z0-9._-]+$", var.github_deploy_environment))
    error_message = "github_deploy_environment must be a single environment name with no spaces, colons or wildcards; it is matched exactly in the role's trust policy."
  }
}

variable "create_github_oidc_provider" {
  description = "Whether this module creates the account's GitHub Actions OIDC provider. An account can hold only one per issuer, so set it to false if `aws iam list-open-id-connect-providers --profile vivavere` already lists token.actions.githubusercontent.com (the account bootstrap or another stack made it); the existing one is then looked up instead. Left at true against an account that has one, the apply fails with EntityAlreadyExists and changes nothing else about the provider."
  type        = bool
  default     = true
}

# --- Booking inquiries (inquiry.tf, ses.tf, alarms.tf) -----------------------

variable "inquiry_from_local_part" {
  description = "The part before the @ of the address inquiry mail is sent from; the domain is always domain_name. The function's role may send as this one address and no other. Create the same address on Migadu as a mailbox or an alias of the contact mailbox: SES forwards bounce notices to it, and a visitor may reply to it."
  type        = string
  default     = "bookings"

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?$", var.inquiry_from_local_part))
    error_message = "inquiry_from_local_part is only the part before the @, such as bookings: lower-case letters, digits, dots, hyphens and underscores, starting and ending with a letter or digit."
  }
}

variable "inquiry_from_name" {
  description = "The display name on inquiry mail, shown beside the from address."
  type        = string
  default     = "Viva Vere"

  validation {
    condition     = can(regex("^[^\\r\\n\"<>@,;:\\\\]{1,60}$", var.inquiry_from_name)) && trimspace(var.inquiry_from_name) == var.inquiry_from_name
    error_message = "inquiry_from_name must be 1 to 60 characters with no line break, quote, angle bracket, backslash or address punctuation (@ , ; :), and no space at either end: it is written into a mail header."
  }
}

variable "inquiry_owner_email" {
  description = "Where each inquiry is delivered. Null means contact@<domain_name>; there is no other default because this repo is public and a real address belongs in the operator's tfvars. An address on the domain also works while the account is still in the SES sandbox, since the whole domain is a verified identity; an address elsewhere receives nothing until AWS grants production access (README.md § Booking inquiries)."
  type        = string
  default     = null

  validation {
    condition     = var.inquiry_owner_email == null || can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.inquiry_owner_email))
    error_message = "inquiry_owner_email must be an email address."
  }

  validation {
    condition     = var.inquiry_owner_email == null || !can(regex("(?i)@example\\.(com|org|net)$", var.inquiry_owner_email))
    error_message = "inquiry_owner_email still holds the example placeholder; replace it with a real address, or remove it to use contact@<domain_name>."
  }
}

variable "inquiry_timeout_seconds" {
  description = "How long the inquiry function may run. It makes two DynamoDB writes and two SES sends, normally well under a second in all; 10 leaves room for a slow SES call without holding a visitor's browser for long. CloudFront waits 5 seconds longer than this for the answer (site.tf)."
  type        = number
  default     = 10

  validation {
    condition     = var.inquiry_timeout_seconds >= 3 && var.inquiry_timeout_seconds <= 30 && floor(var.inquiry_timeout_seconds) == var.inquiry_timeout_seconds
    error_message = "inquiry_timeout_seconds must be a whole number from 3 to 30: under 3 a cold SES call can time out, and over 30 a visitor has given up."
  }
}

variable "inquiry_memory_mb" {
  description = "Memory for the inquiry function, in MB. Lambda gives CPU in proportion, so this also sets how fast a cold start is; 256 starts the Node.js runtime and the AWS SDK comfortably, and at a handful of invocations a day the price difference between sizes is nothing."
  type        = number
  default     = 256

  validation {
    condition     = var.inquiry_memory_mb >= 128 && var.inquiry_memory_mb <= 1024 && floor(var.inquiry_memory_mb) == var.inquiry_memory_mb
    error_message = "inquiry_memory_mb must be a whole number from 128 (Lambda's minimum) to 1024; a form handler that needs more has a bug."
  }
}

variable "inquiry_log_retention_days" {
  description = "Days CloudWatch keeps the inquiry function's log lines. They hold event names and error names, never what a visitor typed, and 30 days is long enough to look into a missed inquiry."
  type        = number
  default     = 30

  validation {
    condition     = contains([1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731], var.inquiry_log_retention_days)
    error_message = "inquiry_log_retention_days must be a retention CloudWatch Logs offers, at most two years: 1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545 or 731."
  }
}

variable "inquiry_reserved_concurrency" {
  description = "Copies of the inquiry function that may run at once, reserved out of the account's concurrency limit. Null, the default, reserves nothing and the function shares the account's pool. That is the default because Lambda keeps a minimum of 100 unreserved in every account, and a new account's whole limit is often 10, so reserving any number there fails the apply with a limit error. Once the account's limit has been raised (Service Quotas, Lambda, Concurrent executions), a small number such as 2 caps what a flood can run at once. 0 stops the function entirely: every request is throttled, which is the off switch."
  type        = number
  default     = null

  validation {
    condition     = var.inquiry_reserved_concurrency == null ? true : var.inquiry_reserved_concurrency >= 0 && var.inquiry_reserved_concurrency <= 100 && floor(var.inquiry_reserved_concurrency) == var.inquiry_reserved_concurrency
    error_message = "inquiry_reserved_concurrency must be null (no reservation) or a whole number from 0 to 100."
  }
}

variable "inquiry_rate_ip_max" {
  description = "Inquiries one visitor address may make per window (inquiry_rate_ip_window_seconds) before the form answers 429. An IPv6 address is counted as its /64."
  type        = number
  default     = 5

  validation {
    condition     = var.inquiry_rate_ip_max >= 1 && floor(var.inquiry_rate_ip_max) == var.inquiry_rate_ip_max
    error_message = "inquiry_rate_ip_max must be a whole number, at least 1."
  }
}

variable "inquiry_rate_ip_window_seconds" {
  description = "Length of the per-address rate-limit window, in seconds."
  type        = number
  default     = 3600

  validation {
    condition     = var.inquiry_rate_ip_window_seconds >= 60 && var.inquiry_rate_ip_window_seconds <= 86400 && floor(var.inquiry_rate_ip_window_seconds) == var.inquiry_rate_ip_window_seconds
    error_message = "inquiry_rate_ip_window_seconds must be a whole number from 60 (a minute) to 86400 (a day)."
  }
}

variable "inquiry_rate_ip_daily_max" {
  description = "Inquiries one visitor address may make per UTC day, whatever the hourly window allows. It must stay well under inquiry_rate_global_daily_max: without it, one address at the hourly rate could spend the whole daily cap alone and close the form to everyone."
  type        = number
  default     = 10

  validation {
    condition     = var.inquiry_rate_ip_daily_max >= 1 && var.inquiry_rate_ip_daily_max <= 1000 && floor(var.inquiry_rate_ip_daily_max) == var.inquiry_rate_ip_daily_max
    error_message = "inquiry_rate_ip_daily_max must be a whole number from 1 to 1000."
  }
}

variable "inquiry_rate_email_daily_max" {
  description = "Confirmation emails one address may receive per UTC day. Anyone can type someone else's address into the form, so this is what stops it being used to send a stranger mail over and over (and their spam complaints from costing the account its right to send). Past it the owner still gets the inquiry; only the confirmation is skipped."
  type        = number
  default     = 2

  validation {
    condition     = var.inquiry_rate_email_daily_max >= 1 && var.inquiry_rate_email_daily_max <= 100 && floor(var.inquiry_rate_email_daily_max) == var.inquiry_rate_email_daily_max
    error_message = "inquiry_rate_email_daily_max must be a whole number from 1 to 100."
  }
}

variable "inquiry_rate_global_daily_max" {
  description = "Inquiries accepted per UTC day from all visitors together. This is the ceiling on what a flood from many addresses can make the form send: two emails per inquiry, so 100 is at most 200 emails a day, which is also the SES sandbox's daily quota. Reaching it raises an alarm."
  type        = number
  default     = 100

  validation {
    condition     = var.inquiry_rate_global_daily_max >= 1 && var.inquiry_rate_global_daily_max <= 10000 && floor(var.inquiry_rate_global_daily_max) == var.inquiry_rate_global_daily_max
    error_message = "inquiry_rate_global_daily_max must be a whole number from 1 to 10000; the point of it is to be small."
  }
}
