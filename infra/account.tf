# Account-wide guardrails. Neither belongs to the website or the mail setup:
# they hold for everything in the account, including what is added later.

# S3 Block Public Access for the whole account. Each bucket here already sets
# its own four blocks; this is the same rule one level up, so a bucket created
# later (by this stack, another one, or by hand) cannot be made public by an
# ACL or a bucket policy, whatever its own settings say.
#
# Nothing in the account serves S3 publicly: CloudFront reads the site bucket
# through origin access control, which is a signed service request, not public
# access, so this changes nothing for the website.
resource "aws_s3_account_public_access_block" "account" {
  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = true
  restrict_public_buckets = true
}

# IAM Access Analyzer, external access. It reads the resource policies in this
# account and region (buckets, roles, KMS keys, functions, topics and the
# like) and raises a finding for each one that lets a principal outside the
# account in. External access analyzers are free.
#
# Expect findings for the roles that are meant to be assumed from outside:
# the single sign-on role, the organization's access role and the GitHub
# deploy roles. Read them once in the console (IAM > Access Analyzer) and
# archive the intended ones; anything that appears after that is news.
#
# One external access analyzer per account and region. It is regional: this
# one covers var.aws_region, where everything here lives, plus global
# resources such as IAM roles.
resource "aws_accessanalyzer_analyzer" "external_access" {
  analyzer_name = "${var.project}-${var.environment}-external-access"
  type          = "ACCOUNT"
}
