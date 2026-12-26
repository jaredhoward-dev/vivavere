# The booking-inquiry form's backend: one Lambda function, reached only
# through the site's own CloudFront distribution.
#
#   browser -- POST /api/inquiry --> CloudFront (site.tf, the /api/* behavior)
#     -- SigV4-signed by an origin access control --> the Function URL
#       --> the function: rate limit (DynamoDB), then two emails (SES, ses.tf)
#
# The browser never learns the Function URL and could not use it: the URL's
# auth type is AWS_IAM, and the only principal allowed to invoke it is
# CloudFront acting for this one distribution. A request that skips CloudFront
# is refused by Lambda's front end before the function runs, so it is neither
# billed nor counted against the rate limit.
#
# Terraform owns the function's shape (role, memory, environment, URL), not
# its code. It is created with a placeholder that answers 503, and the deploy
# workflow ships the real bundle (`api/dist/inquiry.zip`) with
# `aws lambda update-function-code`, using the grant at the bottom of this
# file.
#
# What it costs: README.md § Booking inquiries.

locals {
  inquiry_name = "${var.project}-${var.environment}-inquiry"

  # The one address the function sends as (ses.tf pins the role to it), and
  # where the owner's copy goes. Null means the domain's contact mailbox: a
  # default written here would publish somebody's address in a public repo.
  inquiry_from_address  = "${var.inquiry_from_local_part}@${var.domain_name}"
  inquiry_owner_address = coalesce(var.inquiry_owner_email, "contact@${var.domain_name}")

  inquiry_origin_id = "lambda-inquiry"
}

# --- Rate-limit table --------------------------------------------------------

# Counters, nothing else: one item per visitor address per window (the key is
# a salted hash, never the address) and one per day for the global cap. Each
# carries `expiresAt`, and DynamoDB's TTL deletes it some time after that.
#
# On-demand billing: a handful of writes a day costs nothing measurable, and
# there is no capacity to size or to be throttled at.
#
# Encryption at rest is always on in DynamoDB. With no `server_side_encryption`
# block the key is the AWS-owned one, which is free; the block would only swap
# it for a KMS key in this account, billed per request, to protect salted
# hashes and small integers.
#
# No point-in-time recovery: there is nothing to recover. The oldest counter
# that matters is a day old, a restore lands in a new table that nothing reads,
# and losing every item only resets the limits early.
#
# Trivy wants recovery on (0024) and a customer-managed key (0025) for every
# table; the two paragraphs above are why not.
#trivy:ignore:AWS-0024
#trivy:ignore:AWS-0025
resource "aws_dynamodb_table" "inquiry_rate" {
  name         = "${local.inquiry_name}-rate"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"

  attribute {
    name = "pk"
    type = "S"
  }

  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }

  point_in_time_recovery {
    enabled = false
  }

  # The data is disposable but the table is not: while it is missing the
  # function cannot count, and lets inquiries through unlimited rather than
  # turn everyone away. So a destroy, or a rename that forces a replacement,
  # has to be made deliberate by turning this off first.
  deletion_protection_enabled = true
}

# The salt mixed into the hash of a visitor's address before it becomes a
# table key, so the table and the logs never hold an address and a hash cannot
# be reversed by trying every address. Generated once and kept only in the
# state (encrypted, this account) and the function's environment. Rotate with
# `terraform apply -replace=random_password.inquiry_rate_salt`: every counter
# in flight is orphaned, which resets the limits once.
resource "random_password" "inquiry_rate_salt" {
  length  = 48
  special = false
}

# --- Execution role ----------------------------------------------------------

resource "aws_iam_role" "inquiry" {
  name        = local.inquiry_name
  description = "Execution role of the ${var.domain_name} booking-inquiry function."

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        # The Lambda service, and only when it is working for this account:
        # without the condition the trust would rest on nobody else ever
        # persuading Lambda to assume this role for them.
        Sid       = "LambdaInThisAccount"
        Effect    = "Allow"
        Principal = { Service = "lambda.amazonaws.com" }
        Action    = "sts:AssumeRole"
        Condition = {
          StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id }
        }
      },
    ]
  })
}

# Its own log group and nothing else. Not the managed
# AWSLambdaBasicExecutionRole, which allows writing to every log group in the
# account and creating new ones. No logs:CreateLogGroup: Terraform makes the
# group, so its retention is set before the first line is written.
resource "aws_iam_role_policy" "inquiry_logs" {
  name = "write-own-logs"
  role = aws_iam_role.inquiry.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "OwnLogGroup"
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.inquiry.arn}:*"
      },
    ]
  })
}

# One action on one table. A counter is a single atomic UpdateItem (`ADD` one,
# set `expiresAt` if the item is new, return the new count), so the function
# never reads before it writes and needs no GetItem; reading first would also
# let two concurrent requests both see the old count. No Scan, Query, Delete
# or Batch*: expired items are TTL's to remove.
resource "aws_iam_role_policy" "inquiry_rate_table" {
  name = "count-in-rate-table"
  role = aws_iam_role.inquiry.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "IncrementCounters"
        Effect   = "Allow"
        Action   = "dynamodb:UpdateItem"
        Resource = aws_dynamodb_table.inquiry_rate.arn
      },
    ]
  })
}

# --- Function ----------------------------------------------------------------

# Named by Lambda's convention so the function writes here, and created by
# Terraform so the retention applies from the first line. The function logs
# event names and hashes, not the inquiry itself, but retention is still
# bounded: nothing here is worth keeping for ever.
#
# CloudWatch Logs always encrypts at rest with its own key. Trivy wants a
# customer-managed KMS key instead, at 1 USD a month, for lines that hold
# event names and error names.
#trivy:ignore:AWS-0017
resource "aws_cloudwatch_log_group" "inquiry" {
  name              = "/aws/lambda/${local.inquiry_name}"
  retention_in_days = var.inquiry_log_retention_days
}

# The placeholder the function is created with. Lambda cannot create a
# function without code, and Terraform runs before any deploy has. The file
# name matches the real bundle's, so the handler setting never changes.
# Written under .terraform/, which is gitignored.
data "archive_file" "inquiry_stub" {
  type        = "zip"
  output_path = "${path.module}/.terraform/inquiry_stub.zip"

  source {
    filename = "index.mjs"
    content  = <<-EOT
      export const handler = async () => ({
        statusCode: 503,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
        body: JSON.stringify({ error: "not_deployed" }),
      });
    EOT
  }
}

# No X-Ray tracing, which Trivy asks for: the function makes four calls to
# two services and names each failure in a log line, so a trace would add a
# permission and a second place to look without showing anything new.
#trivy:ignore:AWS-0066
resource "aws_lambda_function" "inquiry" {
  function_name = local.inquiry_name
  description   = "Booking inquiries from ${var.domain_name}: emails the owner and confirms to the sender."
  role          = aws_iam_role.inquiry.arn

  filename         = data.archive_file.inquiry_stub.output_path
  source_code_hash = data.archive_file.inquiry_stub.output_base64sha256

  handler = "index.handler"
  runtime = "nodejs24.x"
  # arm64: the bundle is plain JavaScript with no native modules, and Graviton
  # is about a fifth cheaper per millisecond.
  architectures = ["arm64"]

  memory_size = var.inquiry_memory_mb
  timeout     = var.inquiry_timeout_seconds

  # Null leaves the function in the account's shared pool (the provider sends
  # -1, "no reservation"). See the variable for why that is the default.
  reserved_concurrent_executions = var.inquiry_reserved_concurrency

  # JSON, so each line is one parseable record. The function writes its own
  # lines with console.log, which is INFO: the application level must stay at
  # INFO or lower, or the log alarms (alarms.tf) go silent. System lines at
  # WARN drop the START, END and REPORT lines Lambda adds to every invocation
  # (three for each line the function writes) and keep its warnings and
  # errors, a timeout or a failed init among them.
  logging_config {
    log_format            = "JSON"
    application_log_level = "INFO"
    system_log_level      = "WARN"
    log_group             = aws_cloudwatch_log_group.inquiry.name
  }

  environment {
    variables = {
      INQUIRY_FROM_ADDRESS  = local.inquiry_from_address
      INQUIRY_FROM_NAME     = var.inquiry_from_name
      INQUIRY_OWNER_ADDRESS = local.inquiry_owner_address
      SES_CONFIGURATION_SET = aws_sesv2_configuration_set.inquiry.configuration_set_name

      RATE_TABLE    = aws_dynamodb_table.inquiry_rate.name
      RATE_KEY_SALT = random_password.inquiry_rate_salt.result
      # Lambda environment values are strings.
      RATE_IP_MAX            = tostring(var.inquiry_rate_ip_max)
      RATE_IP_WINDOW_SECONDS = tostring(var.inquiry_rate_ip_window_seconds)
      RATE_IP_DAILY_MAX      = tostring(var.inquiry_rate_ip_daily_max)
      RATE_EMAIL_DAILY_MAX   = tostring(var.inquiry_rate_email_daily_max)
      RATE_GLOBAL_DAILY_MAX  = tostring(var.inquiry_rate_global_daily_max)

      # The site a form post must come from: the function checks the Origin
      # header against it. The canonical name, the apex; pages are never
      # served from www (the site redirects it), so no form posts from there.
      SITE_ORIGIN = "https://${var.domain_name}"
    }
  }

  # The log group and the right to write to it exist before the first
  # invocation can log.
  depends_on = [aws_cloudwatch_log_group.inquiry, aws_iam_role_policy.inquiry_logs]

  # The code belongs to the deploy workflow. Without this, every apply after
  # the first deploy would put the placeholder back.
  lifecycle {
    ignore_changes = [
      filename,
      source_code_hash,
    ]
  }
}

# The URL CloudFront calls. AWS_IAM: only SigV4-signed requests from a
# principal the function's policy names get in, and the two permissions below
# name exactly one. No `cors` block: the browser calls the site's own origin,
# so every request is same-origin and there is nothing to allow.
resource "aws_lambda_function_url" "inquiry" {
  function_name      = aws_lambda_function.inquiry.function_name
  authorization_type = "AWS_IAM"
}

# --- CloudFront's access to the function -------------------------------------

# CloudFront signs every request it sends to the Function URL. `always`, not
# `no-override`: the API takes no Authorization header from a visitor, so
# there is never a viewer signature worth passing through instead.
resource "aws_cloudfront_origin_access_control" "inquiry" {
  name                              = local.inquiry_name
  description                       = "Inquiry function URL, invoked by the ${var.domain_name} distribution only."
  origin_access_control_origin_type = "lambda"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# The function's resource policy: the CloudFront service may invoke it, but
# only on behalf of this distribution. A Function URL needs both actions (the
# CloudFront Developer Guide, "Restrict access to an AWS Lambda function URL
# origin", gives these two statements); with only the first, every request is
# refused.
resource "aws_lambda_permission" "inquiry_cloudfront_url" {
  statement_id           = "AllowCloudFrontServicePrincipal"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.inquiry.function_name
  principal              = "cloudfront.amazonaws.com"
  source_arn             = aws_cloudfront_distribution.site.arn
  function_url_auth_type = "AWS_IAM"
}

resource "aws_lambda_permission" "inquiry_cloudfront_invoke" {
  statement_id  = "AllowCloudFrontServicePrincipalInvokeFunction"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.inquiry.function_name
  principal     = "cloudfront.amazonaws.com"
  source_arn    = aws_cloudfront_distribution.site.arn
}

# --- What the /api/* behavior forwards and returns ---------------------------

# AWS's managed CachingDisabled policy: nothing is cached and nothing is in a
# cache key, so one visitor's answer is never served to another.
#
# By ID, not looked up by name like the site's cache policy. A managed
# policy's ID is the same in every account and does not change (CloudFront
# Developer Guide, "Use managed cache policies"), and a literal is something
# the plan-only tests can read: a mocked lookup returns no ID at all, so a test
# could not tell this policy from a caching one. This is the setting that must
# not be got wrong.
locals {
  cloudfront_caching_disabled_policy_id = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
}

# What reaches the function: AWS's managed AllViewerExceptHostHeader origin
# request policy, which forwards every header, cookie and query string the
# visitor sent except Host. It is the policy AWS wrote for this origin:
#
#   "This policy is intended for use with Amazon API Gateway, AWS Lambda
#   function URL, and Lambda Web Function origins. These origins expect the
#   Host header to contain the origin domain name, not the domain name of the
#   CloudFront distribution. Forwarding the Host header from the viewer
#   request to these origins can prevent them from working."
#   https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-origin-request-policies.html#managed-origin-request-policy-all-viewer-except-host-header
#
# With the viewer's Host left out, CloudFront sends the origin's own name,
# which is the name the request is signed for.
#
# Of what it forwards, the function reads three headers:
#
#   x-amz-content-sha256  The SHA-256 of the body, which the form computes and
#                         sends: "your users must compute the SHA256 of the
#                         body and include the payload hash value of the
#                         request body in the x-amz-content-sha256 header when
#                         sending the request to CloudFront. Lambda doesn't
#                         support unsigned payloads."
#                         https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-lambda.html
#   Content-Type          The function accepts JSON only.
#   Origin                The function refuses a post from another site.
#
# and a fourth that the function below writes, True-Client-IP.
#
# Why not a policy of this module's own that lists just those headers. One
# was written first: a `whitelist` of Content-Type, Origin,
# x-amz-content-sha256 and the CloudFront-added CloudFront-Viewer-Address. It
# is tighter, and AWS's pages do not say it works. They say a viewer must
# send x-amz-content-sha256; they do not say whether an origin request policy
# may name it, nor whether CloudFront's signer still sees it when a list
# leaves the other viewer headers out. A policy CloudFront refuses fails the
# apply, and one that drops the hash fails every POST with Lambda's 403. The
# managed policy is the documented arrangement, so it is the one used. The
# cost is that cookies, the query string and every other viewer header reach
# the function too; it ignores them, and X-Forwarded-For above all
# (api/src/clientAddress.ts).
#
# By ID, like the cache policy above and for the same reasons; the ID is on
# the page quoted above.
locals {
  cloudfront_all_viewer_except_host_policy_id = "b689b0a8-53d0-40ab-baf2-68738e2966ac"
}

# Who is asking, for the rate limit. The managed policy passes on viewer
# headers, and a visitor can write any of those, so the address is put there
# by a CloudFront Function on the way in: it sets True-Client-IP from the
# connection CloudFront accepted, replacing whatever the request carried
# under that name. The code, the reasons and the two AWS pages it follows are
# in the function file. A header set at viewer-request is part of the viewer
# request from then on, so the policy above forwards it.
#
# CloudFront-Viewer-Address would be the same fact without a function, but
# the documented ways to ask for it are a header list (see above) or "all
# viewer headers and these CloudFront headers", which cannot leave Host out.
#
# `publish` puts it straight on the LIVE stage, the only stage a distribution
# can use. CloudFront Functions bill per invocation with 2 million a month
# always free (README.md § What it adds to the bill).
resource "aws_cloudfront_function" "inquiry_api_viewer_request" {
  name    = "${local.inquiry_name}-api-viewer-request"
  runtime = "cloudfront-js-2.0"
  comment = "Sets True-Client-IP from the connection for the ${var.domain_name} inquiry API"
  publish = true
  code    = file("${path.module}/functions/api-viewer-request.js")
}

# The site's policy (site.tf) is written for HTML. The API answers JSON, which
# loads nothing, so its policy allows nothing. The function sets the same
# headers on its own responses; this covers the ones it did not write, such
# as the Function URL's own errors.
resource "aws_cloudfront_response_headers_policy" "inquiry_api" {
  name    = "${local.inquiry_name}-api-security-headers"
  comment = "Security headers for the ${var.domain_name} inquiry API"

  security_headers_config {
    # The same HSTS as the site, for the same reasons: it is one hostname.
    strict_transport_security {
      access_control_max_age_sec = 31536000
      include_subdomains         = false
      preload                    = false
      override                   = true
    }

    content_type_options {
      override = true
    }

    frame_options {
      frame_option = "DENY"
      override     = true
    }

    # An API response is never a page a visitor navigates away from, so there
    # is no referrer worth sending.
    referrer_policy {
      referrer_policy = "no-referrer"
      override        = true
    }

    # If a response were ever rendered as a document, it could load and run
    # nothing, and nobody could frame it.
    content_security_policy {
      content_security_policy = "default-src 'none'; frame-ancestors 'none'"
      override                = true
    }
  }
}

# --- The deploy role's right to ship the code --------------------------------

# Added to the role the deploy workflow already assumes (site.tf), as its own
# policy so each grant can be read, and removed, on its own. Exactly what
# `aws lambda update-function-code` and the wait after it need, on this one
# function:
#   UpdateFunctionCode        uploads the zip.
#   GetFunctionConfiguration  `aws lambda wait function-updated` polls it
#   GetFunction               ... and its v2 form polls this one.
# No PublishVersion: the URL serves $LATEST and no versions or aliases are
# used. No UpdateFunctionConfiguration: the role, the environment and the
# timeout stay Terraform's.
#
# This is still the right to choose what runs with the function's role (send
# mail as the inquiry address, write counters). It is bounded by who can
# deploy: the release environment's rules, as for the site itself.
resource "aws_iam_role_policy" "site_deploy_inquiry" {
  name = "ship-inquiry-function"
  role = aws_iam_role.site_deploy.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "UpdateInquiryFunctionCode"
        Effect = "Allow"
        Action = [
          "lambda:UpdateFunctionCode",
          "lambda:GetFunction",
          "lambda:GetFunctionConfiguration",
        ]
        Resource = aws_lambda_function.inquiry.arn
      },
    ]
  })
}
