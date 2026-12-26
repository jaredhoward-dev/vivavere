# Plan-only tests for the account-wide guardrails (account.tf) against mocked
# AWS providers: no credentials, no state.

mock_provider "aws" {}

mock_provider "aws" {
  alias = "us_east_1"
}

override_data {
  target = data.aws_route53_zone.platform
  values = {
    zone_id      = "Z0000000000000000000"
    name_servers = ["ns-2.example.org", "ns-1.example.net"]
  }
}

variables {
  budget_alert_emails = ["ops@vivavere.com"]
}

run "account_blocks_public_s3_access" {
  command = plan

  assert {
    condition = alltrue([
      aws_s3_account_public_access_block.account.block_public_acls,
      aws_s3_account_public_access_block.account.ignore_public_acls,
      aws_s3_account_public_access_block.account.block_public_policy,
      aws_s3_account_public_access_block.account.restrict_public_buckets,
    ])
    error_message = "All four account-level S3 public access blocks must be on."
  }
}

run "account_has_an_external_access_analyzer" {
  command = plan

  assert {
    condition     = aws_accessanalyzer_analyzer.external_access.type == "ACCOUNT"
    error_message = "The analyzer must be an external access analyzer scoped to this account."
  }

  assert {
    condition     = aws_accessanalyzer_analyzer.external_access.analyzer_name == "vivavere-prod-external-access"
    error_message = "The analyzer is named after the project and environment."
  }
}
