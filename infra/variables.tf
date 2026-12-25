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
  description = "Monthly AWS spend ceiling (USD) for the account-wide budget. The account holds one hosted zone (0.50 USD/month), a state bucket and the website's bucket and CloudFront distribution, which at a small site's traffic sit inside CloudFront's always-free allowance and cost cents (README.md § Website hosting); the domain's yearly renewal is billed separately by Route 53 Domains and lands as one spike, so 10 leaves room for it without hiding a runaway."
  type        = number
  default     = 10

  validation {
    condition     = var.monthly_budget_limit_usd > 0
    error_message = "monthly_budget_limit_usd must be positive — a zero budget alerts on the first cent and trains everyone to ignore it."
  }
}

variable "budget_alert_emails" {
  description = "Addresses that receive every budget notification. No default: this repo is public, so the real address lives only in the operator's tfvars (canonical copy in the private infra-secrets repo)."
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
