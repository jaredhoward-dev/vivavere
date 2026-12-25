# Plan-only tests for the booking-inquiry backend (inquiry.tf, ses.tf,
# alarms.tf and the /api/* behavior in site.tf) against mocked AWS providers:
# no credentials, no state. They pin what `terraform validate` cannot see: who
# may invoke the function and what it may do, what CloudFront forwards to it,
# that SES's DNS records sit beside Migadu's without touching them, and what
# each alarm fires on.
#
# `override_during = plan` makes the mocks hand out their made-up computed
# values (ARNs, IDs) at plan time, so the policies built from them can be read
# here. The `random` and `archive` providers are the real ones: they need no
# credentials.

mock_provider "aws" {
  override_during = plan

  mock_resource "aws_s3_bucket" {
    defaults = {
      arn = "arn:aws:s3:::mock-site-bucket"
    }
  }

  mock_resource "aws_cloudfront_distribution" {
    defaults = {
      arn            = "arn:aws:cloudfront::000000000000:distribution/EMOCKDIST"
      domain_name    = "dmock.cloudfront.net"
      hosted_zone_id = "ZMOCKCLOUDFRONT"
    }
  }

  mock_resource "aws_iam_openid_connect_provider" {
    defaults = {
      arn = "arn:aws:iam::000000000000:oidc-provider/created-by-this-module"
    }
  }

  mock_resource "aws_lambda_function" {
    defaults = {
      arn = "arn:aws:lambda:us-east-1:000000000000:function:mock-inquiry"
    }
  }

  mock_resource "aws_lambda_function_url" {
    defaults = {
      url_id = "mockurlid"
    }
  }

  mock_resource "aws_cloudwatch_log_group" {
    defaults = {
      arn = "arn:aws:logs:us-east-1:000000000000:log-group:mock-inquiry-logs"
    }
  }

  mock_resource "aws_dynamodb_table" {
    defaults = {
      arn = "arn:aws:dynamodb:us-east-1:000000000000:table/mock-rate-table"
    }
  }

  mock_resource "aws_sesv2_email_identity" {
    defaults = {
      arn = "arn:aws:ses:us-east-1:000000000000:identity/mock-domain"
      # Easy DKIM's three tokens, which the CNAMEs are built from.
      dkim_signing_attributes = {
        tokens = ["mocktokena", "mocktokenb", "mocktokenc"]
      }
    }
  }

  mock_resource "aws_sesv2_configuration_set" {
    defaults = {
      arn = "arn:aws:ses:us-east-1:000000000000:configuration-set/mock-set"
    }
  }

  mock_resource "aws_sns_topic" {
    defaults = {
      arn = "arn:aws:sns:us-east-1:000000000000:mock-alarms"
    }
  }
}

mock_provider "aws" {
  alias           = "us_east_1"
  override_during = plan

  mock_resource "aws_acm_certificate" {
    defaults = {
      arn = "arn:aws:acm:us-east-1:000000000000:certificate/mock"
      domain_validation_options = [
        {
          domain_name           = "vivavere.com"
          resource_record_name  = "_apex.vivavere.com."
          resource_record_type  = "CNAME"
          resource_record_value = "_apex.acm-validations.aws."
        },
        {
          domain_name           = "www.vivavere.com"
          resource_record_name  = "_www.www.vivavere.com."
          resource_record_type  = "CNAME"
          resource_record_value = "_www.acm-validations.aws."
        },
      ]
    }
  }
}

override_data {
  target = data.aws_route53_zone.platform
  values = {
    zone_id      = "Z0000000000000000000"
    name_servers = ["ns-2.example.org", "ns-1.example.net"]
  }
}

override_data {
  target = data.aws_caller_identity.current
  values = {
    account_id = "000000000000"
  }
}

# Each of the pairs below gets its own ID, which is how a test can tell which
# of the two a behavior or an origin was given.
override_resource {
  target          = aws_cloudfront_origin_access_control.site
  override_during = plan
  values = {
    id = "EMOCKS3OAC"
  }
}

override_resource {
  target          = aws_cloudfront_origin_access_control.inquiry
  override_during = plan
  values = {
    id = "EMOCKLAMBDAOAC"
  }
}

override_resource {
  target          = aws_cloudfront_response_headers_policy.site
  override_during = plan
  values = {
    id = "mock-site-headers-policy"
  }
}

override_resource {
  target          = aws_cloudfront_response_headers_policy.inquiry_api
  override_during = plan
  values = {
    id = "mock-api-headers-policy"
  }
}

# The two CloudFront Functions: the pages' and the API's. Attaching the wrong
# one to a behavior is the mistake the tests below must be able to see.
override_resource {
  target          = aws_cloudfront_function.viewer_request
  override_during = plan
  values = {
    arn = "arn:aws:cloudfront::000000000000:function/mock-pages-viewer-request"
  }
}

override_resource {
  target          = aws_cloudfront_function.inquiry_api_viewer_request
  override_during = plan
  values = {
    arn = "arn:aws:cloudfront::000000000000:function/mock-api-viewer-request"
  }
}

override_resource {
  target          = aws_iam_role.site_deploy
  override_during = plan
  values = {
    id = "mock-deploy-role"
  }
}

override_resource {
  target          = aws_iam_role.inquiry
  override_during = plan
  values = {
    id = "mock-function-role"
    # The function resource checks that its role is an ARN.
    arn = "arn:aws:iam::000000000000:role/mock-function-role"
  }
}

variables {
  budget_alert_emails = ["ops@vivavere.com", "owner@vivavere.com"]
}

run "function_shape" {
  command = plan

  assert {
    condition     = aws_lambda_function.inquiry.function_name == "vivavere-prod-inquiry"
    error_message = "The function must be named <project>-<environment>-inquiry: the deploy workflow ships to that name."
  }

  assert {
    condition     = aws_lambda_function.inquiry.runtime == "nodejs24.x" && aws_lambda_function.inquiry.architectures == tolist(["arm64"]) && aws_lambda_function.inquiry.handler == "index.handler"
    error_message = "The function must run index.handler on nodejs24.x, arm64: that is what the deployed bundle is built for."
  }

  assert {
    condition     = aws_lambda_function.inquiry.timeout == 10 && aws_lambda_function.inquiry.memory_size == 256
    error_message = "By default the function gets 10 seconds and 256 MB."
  }

  assert {
    # Null here is "argument not set"; the real provider then sends -1, which
    # is Lambda's "no reservation".
    condition     = aws_lambda_function.inquiry.reserved_concurrent_executions == null
    error_message = "By default no concurrency may be reserved: a new account cannot spare any."
  }

  assert {
    condition     = aws_lambda_function.inquiry.logging_config[0].log_format == "JSON" && aws_lambda_function.inquiry.logging_config[0].application_log_level == "INFO" && aws_lambda_function.inquiry.logging_config[0].log_group == "/aws/lambda/vivavere-prod-inquiry"
    error_message = "The function must log JSON at INFO to its own log group: the log alarms read console.log lines there."
  }

  assert {
    condition     = aws_cloudwatch_log_group.inquiry.name == "/aws/lambda/vivavere-prod-inquiry" && aws_cloudwatch_log_group.inquiry.retention_in_days == 30
    error_message = "The log group must be the function's own, kept 30 days by default."
  }

  assert {
    condition     = data.archive_file.inquiry_stub.source != null && strcontains(one(data.archive_file.inquiry_stub.source).content, "statusCode: 503") && one(data.archive_file.inquiry_stub.source).filename == "index.mjs"
    error_message = "The placeholder must be an index.mjs that answers 503."
  }
}

run "function_environment" {
  command = plan

  assert {
    condition     = nonsensitive(aws_lambda_function.inquiry.environment[0].variables["INQUIRY_FROM_ADDRESS"]) == "bookings@vivavere.com"
    error_message = "By default inquiry mail is sent from bookings@<domain>."
  }

  assert {
    condition     = nonsensitive(aws_lambda_function.inquiry.environment[0].variables["INQUIRY_OWNER_ADDRESS"]) == "contact@vivavere.com"
    error_message = "With no inquiry_owner_email, inquiries go to contact@<domain>."
  }

  assert {
    condition     = nonsensitive(aws_lambda_function.inquiry.environment[0].variables["INQUIRY_FROM_NAME"]) == "Viva Vere" && nonsensitive(aws_lambda_function.inquiry.environment[0].variables["SITE_ORIGIN"]) == "https://vivavere.com"
    error_message = "The from name and the site origin must be set."
  }

  assert {
    condition     = nonsensitive(aws_lambda_function.inquiry.environment[0].variables["SES_CONFIGURATION_SET"]) == "vivavere-prod-inquiry" && nonsensitive(aws_lambda_function.inquiry.environment[0].variables["RATE_TABLE"]) == "vivavere-prod-inquiry-rate"
    error_message = "The function must be told the configuration set and the rate table by name."
  }

  assert {
    condition = [
      nonsensitive(aws_lambda_function.inquiry.environment[0].variables["RATE_IP_MAX"]),
      nonsensitive(aws_lambda_function.inquiry.environment[0].variables["RATE_IP_WINDOW_SECONDS"]),
      nonsensitive(aws_lambda_function.inquiry.environment[0].variables["RATE_GLOBAL_DAILY_MAX"]),
    ] == ["5", "3600", "100"]
    error_message = "The default limits are 5 per address per hour and 100 a day."
  }

  assert {
    condition = toset(keys(nonsensitive(aws_lambda_function.inquiry.environment[0].variables))) == toset([
      "INQUIRY_FROM_ADDRESS",
      "INQUIRY_FROM_NAME",
      "INQUIRY_OWNER_ADDRESS",
      "RATE_EMAIL_DAILY_MAX",
      "RATE_GLOBAL_DAILY_MAX",
      "RATE_IP_DAILY_MAX",
      "RATE_IP_MAX",
      "RATE_IP_WINDOW_SECONDS",
      "RATE_KEY_SALT",
      "RATE_TABLE",
      "SES_CONFIGURATION_SET",
      "SITE_ORIGIN",
    ])
    error_message = "The function's environment must hold exactly the twelve variables its code reads."
  }

  assert {
    condition     = random_password.inquiry_rate_salt.length >= 32
    error_message = "The salt must be long enough that it cannot be guessed."
  }
}

run "function_role_is_least_privilege" {
  command = plan

  assert {
    condition = jsondecode(aws_iam_role.inquiry.assume_role_policy).Statement == [
      {
        Sid       = "LambdaInThisAccount"
        Effect    = "Allow"
        Principal = { Service = "lambda.amazonaws.com" }
        Action    = "sts:AssumeRole"
        Condition = {
          StringEquals = { "aws:SourceAccount" = "000000000000" }
        }
      },
    ]
    error_message = "Only the Lambda service, working for this account, may assume the function's role."
  }

  assert {
    condition = jsondecode(aws_iam_role_policy.inquiry_logs.policy).Statement == [
      {
        Sid      = "OwnLogGroup"
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "arn:aws:logs:us-east-1:000000000000:log-group:mock-inquiry-logs:*"
      },
    ]
    error_message = "The function may write to its own log group and nothing else."
  }

  assert {
    condition = jsondecode(aws_iam_role_policy.inquiry_rate_table.policy).Statement == [
      {
        Sid      = "IncrementCounters"
        Effect   = "Allow"
        Action   = "dynamodb:UpdateItem"
        Resource = "arn:aws:dynamodb:us-east-1:000000000000:table/mock-rate-table"
      },
    ]
    error_message = "The function may only UpdateItem, and only on the rate table."
  }

  # The from address in the IAM condition is the one the function is told to
  # use. If the two ever differ, SES refuses every send.
  assert {
    condition = jsondecode(aws_iam_role_policy.inquiry_ses_send.policy).Statement == [
      {
        Sid    = "SendAsTheInquiryAddressOnly"
        Effect = "Allow"
        Action = "ses:SendEmail"
        Resource = [
          "arn:aws:ses:us-east-1:000000000000:identity/mock-domain",
          "arn:aws:ses:us-east-1:000000000000:configuration-set/mock-set",
        ]
        Condition = {
          StringEquals = { "ses:FromAddress" = "bookings@vivavere.com" }
        }
      },
    ]
    error_message = "The function may send only through this identity and configuration set, and only as bookings@<domain>."
  }

  assert {
    condition     = jsondecode(aws_iam_role_policy.inquiry_ses_send.policy).Statement[0].Condition.StringEquals["ses:FromAddress"] == nonsensitive(aws_lambda_function.inquiry.environment[0].variables["INQUIRY_FROM_ADDRESS"])
    error_message = "The IAM condition's from address must equal the function's INQUIRY_FROM_ADDRESS."
  }

  # The deploy role's grants must never land on the function's role, nor the
  # function's on the deploy role.
  assert {
    condition     = toset([aws_iam_role_policy.inquiry_logs.role, aws_iam_role_policy.inquiry_rate_table.role, aws_iam_role_policy.inquiry_ses_send.role]) == toset(["mock-function-role"])
    error_message = "The function's three policies must all be on the function's own role."
  }

  assert {
    condition = alltrue([
      for p in [aws_iam_role_policy.inquiry_logs, aws_iam_role_policy.inquiry_rate_table, aws_iam_role_policy.inquiry_ses_send] :
      !strcontains(replace(p.policy, ":*\"", ""), "*")
    ])
    error_message = "No policy on the function's role may contain a wildcard, apart from the log streams of its own group."
  }
}

run "from_address_follows_the_variables" {
  command = plan

  variables {
    inquiry_from_local_part = "hello"
    inquiry_owner_email     = "owner@gmail.com"
  }

  assert {
    condition     = nonsensitive(aws_lambda_function.inquiry.environment[0].variables["INQUIRY_FROM_ADDRESS"]) == "hello@vivavere.com"
    error_message = "The from address must be built from inquiry_from_local_part and the domain."
  }

  assert {
    condition     = jsondecode(aws_iam_role_policy.inquiry_ses_send.policy).Statement[0].Condition.StringEquals["ses:FromAddress"] == "hello@vivavere.com"
    error_message = "The IAM condition must follow the from address."
  }

  assert {
    condition     = nonsensitive(aws_lambda_function.inquiry.environment[0].variables["INQUIRY_OWNER_ADDRESS"]) == "owner@gmail.com"
    error_message = "inquiry_owner_email must replace the contact@ default."
  }
}

run "function_url_admits_only_this_distribution" {
  command = plan

  assert {
    condition     = aws_lambda_function_url.inquiry.authorization_type == "AWS_IAM"
    error_message = "The Function URL must require IAM auth: with NONE anyone on the internet could invoke it directly."
  }

  assert {
    condition     = length(aws_lambda_function_url.inquiry.cors) == 0
    error_message = "The Function URL must have no CORS block: the browser only ever calls the site's own origin."
  }

  assert {
    condition     = aws_cloudfront_origin_access_control.inquiry.origin_access_control_origin_type == "lambda" && aws_cloudfront_origin_access_control.inquiry.signing_behavior == "always" && aws_cloudfront_origin_access_control.inquiry.signing_protocol == "sigv4"
    error_message = "The function's Origin Access Control must sign every request with SigV4."
  }

  assert {
    condition = {
      for p in [aws_lambda_permission.inquiry_cloudfront_url, aws_lambda_permission.inquiry_cloudfront_invoke] :
      p.action => "${p.principal} ${p.source_arn} ${p.function_name}"
      } == {
      "lambda:InvokeFunctionUrl" = "cloudfront.amazonaws.com arn:aws:cloudfront::000000000000:distribution/EMOCKDIST vivavere-prod-inquiry"
      "lambda:InvokeFunction"    = "cloudfront.amazonaws.com arn:aws:cloudfront::000000000000:distribution/EMOCKDIST vivavere-prod-inquiry"
    }
    error_message = "CloudFront must hold both invoke permissions on the function, each limited to this distribution."
  }

  assert {
    condition     = aws_lambda_permission.inquiry_cloudfront_url.function_url_auth_type == "AWS_IAM"
    error_message = "The URL permission must be for the AWS_IAM auth type."
  }
}

run "api_behavior" {
  command = plan

  assert {
    condition     = length(aws_cloudfront_distribution.site.ordered_cache_behavior) == 1 && aws_cloudfront_distribution.site.ordered_cache_behavior[0].path_pattern == "/api/*"
    error_message = "The distribution must have exactly one ordered behavior, for /api/*."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.ordered_cache_behavior[0].target_origin_id == "lambda-inquiry"
    error_message = "/api/* must go to the inquiry function's origin."
  }

  assert {
    condition = {
      for o in aws_cloudfront_distribution.site.origin :
      o.origin_id => "${o.domain_name} ${o.origin_access_control_id}" if o.origin_id == "lambda-inquiry"
      } == {
      "lambda-inquiry" = "mockurlid.lambda-url.us-east-1.on.aws EMOCKLAMBDAOAC"
    }
    error_message = "The function's origin must be its Function URL host, signed through the Lambda Origin Access Control."
  }

  assert {
    condition     = one(one([for o in aws_cloudfront_distribution.site.origin : o if o.origin_id == "lambda-inquiry"]).custom_origin_config).origin_protocol_policy == "https-only"
    error_message = "CloudFront must reach the Function URL over HTTPS only."
  }

  assert {
    condition     = one(one([for o in aws_cloudfront_distribution.site.origin : o if o.origin_id == "lambda-inquiry"]).custom_origin_config).origin_read_timeout == 15
    error_message = "CloudFront must wait 5 seconds longer than the function's timeout."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.ordered_cache_behavior[0].viewer_protocol_policy == "https-only"
    error_message = "The API must refuse plain http: a redirect would turn a POST into a GET."
  }

  assert {
    condition     = contains(aws_cloudfront_distribution.site.ordered_cache_behavior[0].allowed_methods, "POST")
    error_message = "The API behavior must allow POST."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.ordered_cache_behavior[0].cached_methods == toset(["GET", "HEAD"])
    error_message = "The API behavior must not list OPTIONS as a cached method."
  }

  assert {
    condition     = one(one([for o in aws_cloudfront_distribution.site.origin : o if o.origin_id == "lambda-inquiry"]).custom_origin_config).origin_ssl_protocols == toset(["TLSv1.2"])
    error_message = "CloudFront must speak TLS 1.2 to the Function URL, nothing older."
  }

  assert {
    condition     = length(one([for o in aws_cloudfront_distribution.site.origin : o if o.origin_id == "lambda-inquiry"]).custom_header) == 0 && length(one([for o in aws_cloudfront_distribution.site.origin : o if o.origin_id == "lambda-inquiry"]).origin_shield) == 0
    error_message = "The function's origin takes no custom header and no Origin Shield."
  }

  assert {
    # The managed CachingDisabled policy's ID, the same in every account.
    condition     = aws_cloudfront_distribution.site.ordered_cache_behavior[0].cache_policy_id == "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
    error_message = "The API behavior must use the managed CachingDisabled policy: a cached answer would be served to another visitor."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.ordered_cache_behavior[0].compress
    error_message = "API responses must be compressed."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.ordered_cache_behavior[0].response_headers_policy_id == "mock-api-headers-policy"
    error_message = "The API behavior must use its own response headers policy, not the pages'."
  }

  # The pages are untouched by the second origin and behavior.
  assert {
    condition     = aws_cloudfront_distribution.site.default_cache_behavior[0].target_origin_id == "s3-site" && aws_cloudfront_distribution.site.default_cache_behavior[0].response_headers_policy_id == "mock-site-headers-policy"
    error_message = "The default behavior must still serve the bucket, with the site's headers policy."
  }

  assert {
    condition     = one([for o in aws_cloudfront_distribution.site.origin : o if o.origin_id == "s3-site"]).origin_access_control_id == "EMOCKS3OAC"
    error_message = "The bucket's origin must keep its own S3 Origin Access Control."
  }

  assert {
    condition = [
      for f in aws_cloudfront_distribution.site.default_cache_behavior[0].function_association : "${f.event_type} ${f.function_arn}"
    ] == ["viewer-request arn:aws:cloudfront::000000000000:function/mock-pages-viewer-request"]
    error_message = "The default behavior must keep the pages' viewer-request function, and only that."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.default_cache_behavior[0].origin_request_policy_id == null || aws_cloudfront_distribution.site.default_cache_behavior[0].origin_request_policy_id == ""
    error_message = "The pages take no origin request policy: nothing of the viewer's request goes to the bucket."
  }
}

# What reaches the function, and how it learns who is asking (inquiry.tf has
# the AWS pages this follows).
run "api_origin_request_and_viewer_address" {
  command = plan

  assert {
    # The managed AllViewerExceptHostHeader policy's ID, the same in every
    # account. Any policy that forwards the viewer's Host breaks a Function
    # URL; a list of headers is the arrangement AWS's pages do not confirm.
    condition     = aws_cloudfront_distribution.site.ordered_cache_behavior[0].origin_request_policy_id == "b689b0a8-53d0-40ab-baf2-68738e2966ac"
    error_message = "The API behavior must use the managed AllViewerExceptHostHeader origin request policy."
  }

  # Without the function a visitor could write True-Client-IP themselves and
  # pick a fresh rate-limit key for every request.
  assert {
    condition = [
      for f in aws_cloudfront_distribution.site.ordered_cache_behavior[0].function_association : "${f.event_type} ${f.function_arn}"
    ] == ["viewer-request arn:aws:cloudfront::000000000000:function/mock-api-viewer-request"]
    error_message = "The API behavior must run the API's own function at viewer-request, and no other: the pages' function would redirect a POST."
  }

  assert {
    condition     = length(aws_cloudfront_distribution.site.ordered_cache_behavior[0].lambda_function_association) == 0
    error_message = "No Lambda@Edge function may be attached to the API behavior."
  }

  assert {
    condition     = aws_cloudfront_function.inquiry_api_viewer_request.runtime == "cloudfront-js-2.0" && aws_cloudfront_function.inquiry_api_viewer_request.publish && aws_cloudfront_function.inquiry_api_viewer_request.name == "vivavere-prod-inquiry-api-viewer-request"
    error_message = "The API's function must be published on the cloudfront-js-2.0 runtime under the inquiry name."
  }

  assert {
    condition     = aws_cloudfront_function.inquiry_api_viewer_request.code == file("functions/api-viewer-request.js")
    error_message = "The API's function must be the tested file, functions/api-viewer-request.js."
  }

  # The two properties the rate limit rests on, read from the code that is
  # deployed: the address comes from the connection, and the header is
  # assigned outright. (functions/api-viewer-request.test.mjs runs it.)
  assert {
    condition     = strcontains(aws_cloudfront_function.inquiry_api_viewer_request.code, "request.headers['true-client-ip'] = { value: event.viewer.ip };")
    error_message = "The API's function must set true-client-ip from event.viewer.ip by assignment."
  }

  assert {
    condition     = aws_cloudfront_function.viewer_request.code != aws_cloudfront_function.inquiry_api_viewer_request.code && !strcontains(aws_cloudfront_function.inquiry_api_viewer_request.code, "statusCode")
    error_message = "The API's function must never answer with a response of its own: a redirect turns a POST into a GET."
  }
}

run "api_security_headers" {
  command = plan

  assert {
    condition     = aws_cloudfront_response_headers_policy.inquiry_api.security_headers_config[0].strict_transport_security[0].access_control_max_age_sec == 31536000 && aws_cloudfront_response_headers_policy.inquiry_api.security_headers_config[0].strict_transport_security[0].override
    error_message = "The API must send a year of HSTS."
  }

  assert {
    condition     = length(aws_cloudfront_response_headers_policy.inquiry_api.security_headers_config[0].content_type_options) == 1
    error_message = "The API must send X-Content-Type-Options: nosniff."
  }

  assert {
    condition     = aws_cloudfront_response_headers_policy.inquiry_api.security_headers_config[0].referrer_policy[0].referrer_policy == "no-referrer"
    error_message = "The API's referrer policy must be no-referrer."
  }

  assert {
    condition     = contains(split("; ", aws_cloudfront_response_headers_policy.inquiry_api.security_headers_config[0].content_security_policy[0].content_security_policy), "default-src 'none'")
    error_message = "The API's CSP must allow nothing."
  }

  assert {
    condition     = aws_cloudfront_response_headers_policy.inquiry_api.security_headers_config[0].frame_options[0].frame_option == "DENY"
    error_message = "The API must not be framed."
  }
}

# The API's contract never answers 403 or 404 because of these: they would
# come back as the site's HTML 404 page (site.tf).
run "error_pages_still_apply_to_every_behavior" {
  command = plan

  assert {
    condition     = toset([for r in aws_cloudfront_distribution.site.custom_error_response : r.error_code]) == toset([403, 404])
    error_message = "Only 403 and 404 may be swapped for an error page; any other code would hide the API's JSON errors."
  }
}

run "ses_identity_and_records" {
  command = plan

  assert {
    condition     = aws_sesv2_email_identity.domain.email_identity == "vivavere.com" && aws_sesv2_email_identity.domain.dkim_signing_attributes[0].next_signing_key_length == "RSA_2048_BIT"
    error_message = "The SES identity must be the whole domain, signed with a 2048-bit Easy DKIM key."
  }

  assert {
    condition     = aws_sesv2_email_identity.domain.configuration_set_name == "vivavere-prod-inquiry"
    error_message = "The identity's default configuration set must be the inquiry one."
  }

  assert {
    condition     = aws_sesv2_configuration_set.inquiry.delivery_options[0].tls_policy == "REQUIRE"
    error_message = "Inquiry mail must be refused to a server that cannot do TLS."
  }

  assert {
    condition     = aws_sesv2_configuration_set.inquiry.suppression_options[0].suppressed_reasons == tolist(["BOUNCE", "COMPLAINT"]) && aws_sesv2_configuration_set.inquiry.reputation_options[0].reputation_metrics_enabled
    error_message = "Bounces and complaints must be suppressed, and reputation metrics on."
  }

  assert {
    condition     = length(aws_route53_record.ses_dkim) == 3
    error_message = "Easy DKIM needs three CNAMEs."
  }

  assert {
    condition = alltrue([
      for i, r in aws_route53_record.ses_dkim :
      r.type == "CNAME" && r.zone_id == "Z0000000000000000000" && r.name == "${aws_sesv2_email_identity.domain.dkim_signing_attributes[0].tokens[i]}._domainkey.vivavere.com" && r.records == toset(["${aws_sesv2_email_identity.domain.dkim_signing_attributes[0].tokens[i]}.dkim.amazonses.com"])
    ])
    error_message = "Each DKIM record must be <token>._domainkey.<domain> in the domain's zone, pointing at <token>.dkim.amazonses.com."
  }

  assert {
    condition     = aws_sesv2_email_identity_mail_from_attributes.domain.mail_from_domain == "send.vivavere.com" && aws_sesv2_email_identity_mail_from_attributes.domain.behavior_on_mx_failure == "USE_DEFAULT_VALUE"
    error_message = "The MAIL FROM domain must be send.<domain>, falling back to SES's own if its MX is missing."
  }

  assert {
    condition     = aws_route53_record.ses_mail_from_mx.name == "send.vivavere.com" && aws_route53_record.ses_mail_from_mx.type == "MX" && aws_route53_record.ses_mail_from_mx.zone_id == "Z0000000000000000000" && aws_route53_record.ses_mail_from_mx.records == toset(["10 feedback-smtp.us-east-1.amazonses.com"])
    error_message = "send.<domain> must have an MX to SES's feedback endpoint for the region, in the domain's zone."
  }

  assert {
    condition     = aws_route53_record.ses_mail_from_spf.name == "send.vivavere.com" && aws_route53_record.ses_mail_from_spf.type == "TXT" && aws_route53_record.ses_mail_from_spf.zone_id == "Z0000000000000000000" && aws_route53_record.ses_mail_from_spf.records == toset(["v=spf1 include:amazonses.com -all"])
    error_message = "send.<domain> must carry an SPF record that authorizes SES alone."
  }
}

run "ses_leaves_the_migadu_records_alone" {
  command = plan

  variables {
    migadu_verification_token = "abc123xy"
    dmarc_report_email        = "contact@vivavere.com"
  }

  # SES is authorized through its own envelope subdomain, never the apex.
  assert {
    condition     = aws_route53_record.apex_txt.records == toset(["v=spf1 include:spf.migadu.com -all", "hosted-email-verify=abc123xy"])
    error_message = "The apex TXT must still be Migadu's SPF and ownership token, with no mention of SES."
  }

  assert {
    condition     = aws_route53_record.migadu_mx.records == toset(["10 aspmx1.migadu.com", "20 aspmx2.migadu.com"])
    error_message = "Inbound mail must still go to Migadu."
  }

  assert {
    condition     = aws_route53_record.dmarc.records == toset(["v=DMARC1; p=none; rua=mailto:contact@vivavere.com;"])
    error_message = "The one DMARC record must be unchanged."
  }

  # Two TXT records at _dmarc are read as no policy at all.
  assert {
    condition = alltrue([
      for r in concat(aws_route53_record.ses_dkim, [aws_route53_record.ses_mail_from_mx, aws_route53_record.ses_mail_from_spf]) :
      !startswith(r.name, "_dmarc.")
    ])
    error_message = "ses.tf must not create a DMARC record: email.tf's is the only one the domain may have."
  }

  # Route 53 keys a record set by name and type.
  assert {
    condition = length(setintersection(
      toset([for r in concat(aws_route53_record.ses_dkim, [aws_route53_record.ses_mail_from_mx, aws_route53_record.ses_mail_from_spf]) : "${r.name}/${r.type}"]),
      toset([for r in concat(values(aws_route53_record.migadu_dkim), values(aws_route53_record.migadu_srv), [aws_route53_record.migadu_mx, aws_route53_record.apex_txt, aws_route53_record.migadu_autoconfig, aws_route53_record.dmarc]) : "${r.name}/${r.type}"]),
    )) == 0
    error_message = "No SES record may share a name and type with a Migadu record."
  }

  assert {
    condition = alltrue([
      for r in concat(aws_route53_record.ses_dkim, [aws_route53_record.ses_mail_from_mx, aws_route53_record.ses_mail_from_spf]) :
      !contains(["vivavere.com", "www.vivavere.com"], r.name)
    ])
    error_message = "No SES record may sit at the apex or at www."
  }
}

# An opt-in region has its own DKIM domain; the shared one would leave the
# identity pending for ever.
run "ses_records_follow_the_region" {
  command = plan

  variables {
    aws_region = "af-south-1"
  }

  assert {
    condition = alltrue([
      for r in aws_route53_record.ses_dkim : endswith(one(r.records), ".dkim.af-south-1.amazonses.com")
    ])
    error_message = "In a region with its own DKIM domain the CNAMEs must point there."
  }

  assert {
    condition     = aws_route53_record.ses_mail_from_mx.records == toset(["10 feedback-smtp.af-south-1.amazonses.com"])
    error_message = "The MAIL FROM MX must name the region's feedback endpoint."
  }
}

run "rate_table" {
  command = plan

  assert {
    condition     = aws_dynamodb_table.inquiry_rate.name == "vivavere-prod-inquiry-rate" && aws_dynamodb_table.inquiry_rate.billing_mode == "PAY_PER_REQUEST"
    error_message = "The rate table must be <project>-<environment>-inquiry-rate, billed on demand."
  }

  assert {
    condition     = aws_dynamodb_table.inquiry_rate.hash_key == "pk" && aws_dynamodb_table.inquiry_rate.range_key == null && [for a in aws_dynamodb_table.inquiry_rate.attribute : "${a.name}:${a.type}"] == ["pk:S"]
    error_message = "The table's key must be the string `pk` alone: the function writes no other key."
  }

  assert {
    condition     = aws_dynamodb_table.inquiry_rate.ttl[0].attribute_name == "expiresAt" && aws_dynamodb_table.inquiry_rate.ttl[0].enabled
    error_message = "TTL must be on, on `expiresAt`: nothing else ever deletes a counter."
  }

  assert {
    condition     = aws_dynamodb_table.inquiry_rate.deletion_protection_enabled
    error_message = "The table must be protected against deletion."
  }

  assert {
    condition     = !aws_dynamodb_table.inquiry_rate.point_in_time_recovery[0].enabled
    error_message = "Point-in-time recovery is off on purpose: the table holds only short-lived counters."
  }
}

run "deploy_role_may_ship_only_this_function" {
  command = plan

  assert {
    condition = jsondecode(aws_iam_role_policy.site_deploy_inquiry.policy).Statement == [
      {
        Sid    = "UpdateInquiryFunctionCode"
        Effect = "Allow"
        Action = [
          "lambda:UpdateFunctionCode",
          "lambda:GetFunction",
          "lambda:GetFunctionConfiguration",
        ]
        Resource = "arn:aws:lambda:us-east-1:000000000000:function:mock-inquiry"
      },
    ]
    error_message = "The deploy role may update and read this one function's code, and nothing else in Lambda."
  }

  assert {
    condition     = aws_iam_role_policy.site_deploy_inquiry.role == "mock-deploy-role" && aws_iam_role_policy.site_deploy.role == "mock-deploy-role"
    error_message = "The grant must be on the deploy role, beside its publishing policy."
  }

  assert {
    condition     = !strcontains(aws_iam_role_policy.site_deploy_inquiry.policy, "*") && !strcontains(aws_iam_role_policy.site_deploy_inquiry.policy, "UpdateFunctionConfiguration") && !strcontains(aws_iam_role_policy.site_deploy_inquiry.policy, "iam:")
    error_message = "The deploy role must not be able to change the function's configuration or role, and the grant must hold no wildcard."
  }
}

run "alarms" {
  command = plan

  assert {
    condition     = aws_cloudwatch_metric_alarm.inquiry_errors.namespace == "AWS/Lambda" && aws_cloudwatch_metric_alarm.inquiry_errors.metric_name == "Errors" && aws_cloudwatch_metric_alarm.inquiry_errors.comparison_operator == "GreaterThanThreshold" && aws_cloudwatch_metric_alarm.inquiry_errors.threshold == 0 && aws_cloudwatch_metric_alarm.inquiry_errors.dimensions == tomap({ FunctionName = "vivavere-prod-inquiry" })
    error_message = "Any error of the inquiry function must alarm."
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.inquiry_throttles.namespace == "AWS/Lambda" && aws_cloudwatch_metric_alarm.inquiry_throttles.metric_name == "Throttles" && aws_cloudwatch_metric_alarm.inquiry_throttles.comparison_operator == "GreaterThanThreshold" && aws_cloudwatch_metric_alarm.inquiry_throttles.threshold == 0 && aws_cloudwatch_metric_alarm.inquiry_throttles.dimensions == tomap({ FunctionName = "vivavere-prod-inquiry" })
    error_message = "Any throttle of the inquiry function must alarm."
  }

  # The names are the function's (api/src/log.ts); a renamed event would
  # leave its alarm watching nothing.
  assert {
    condition = { for k, f in aws_cloudwatch_log_metric_filter.inquiry : k => f.pattern } == {
      "owner-send-failed"   = "\"inquiry.owner_send_failed\""
      "confirmation-failed" = "\"inquiry.confirmation_failed\""
      "global-cap"          = "\"inquiry.global_cap\""
      "rate-store-error"    = "\"inquiry.rate_store_error\""
      "no-client-address"   = "\"inquiry.no_client_address\""
      "unexpected-error"    = "\"inquiry.error\""
      "misconfigured"       = "\"inquiry.misconfigured\""
    }
    error_message = "There must be one metric filter per alarmed event, each a quoted term: a JSON selector never matches under Lambda's JSON log format."
  }

  assert {
    condition = alltrue([
      for f in aws_cloudwatch_log_metric_filter.inquiry :
      f.log_group_name == "/aws/lambda/vivavere-prod-inquiry" && f.metric_transformation[0].value == "1" && f.metric_transformation[0].namespace == "vivavere-prod/Inquiry"
    ])
    error_message = "Every filter must read the function's log group and count one per matching line."
  }

  assert {
    condition = alltrue([
      for k, a in aws_cloudwatch_metric_alarm.inquiry_log :
      a.metric_name == aws_cloudwatch_log_metric_filter.inquiry[k].metric_transformation[0].name && a.namespace == "vivavere-prod/Inquiry" && a.statistic == "Sum" && a.comparison_operator == "GreaterThanOrEqualToThreshold" && a.threshold == 1
    ])
    error_message = "Each logged event must alarm on its first occurrence, on its own filter's metric."
  }

  assert {
    condition     = length(distinct([for f in aws_cloudwatch_log_metric_filter.inquiry : f.metric_transformation[0].name])) == 7
    error_message = "Each filter must write its own metric."
  }

  # AWS reviews an account at 5 % bounces and 0.1 % complaints.
  assert {
    condition     = aws_cloudwatch_metric_alarm.ses_bounce_rate.namespace == "AWS/SES" && aws_cloudwatch_metric_alarm.ses_bounce_rate.metric_name == "Reputation.BounceRate" && aws_cloudwatch_metric_alarm.ses_bounce_rate.threshold == 0.025 && aws_cloudwatch_metric_alarm.ses_bounce_rate.comparison_operator == "GreaterThanThreshold"
    error_message = "The bounce-rate alarm must fire above 2.5 %, half of where AWS reviews the account."
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.ses_complaint_rate.namespace == "AWS/SES" && aws_cloudwatch_metric_alarm.ses_complaint_rate.metric_name == "Reputation.ComplaintRate" && aws_cloudwatch_metric_alarm.ses_complaint_rate.threshold == 0.0005 && aws_cloudwatch_metric_alarm.ses_complaint_rate.comparison_operator == "GreaterThanThreshold"
    error_message = "The complaint-rate alarm must fire above 0.05 %, half of where AWS reviews the account."
  }

  assert {
    condition = alltrue([
      for a in concat(values(aws_cloudwatch_metric_alarm.inquiry_log), [aws_cloudwatch_metric_alarm.inquiry_errors, aws_cloudwatch_metric_alarm.inquiry_throttles, aws_cloudwatch_metric_alarm.ses_bounce_rate, aws_cloudwatch_metric_alarm.ses_complaint_rate]) :
      a.treat_missing_data == "notBreaching" && a.alarm_actions == toset(["arn:aws:sns:us-east-1:000000000000:mock-alarms"]) && length(a.alarm_description) <= 1024
    ])
    error_message = "Every alarm must treat missing data as not breaching, notify the alarms topic, and keep its description within CloudWatch's 1024 characters."
  }

  # CloudWatch's always-free allowance is ten alarms; the eleventh (a missing
  # visitor address, which silently turns the per-visitor limit into a limit
  # on the whole site) is worth its roughly 0.10 USD a month.
  assert {
    condition     = length(aws_cloudwatch_metric_alarm.inquiry_log) + 4 == 11
    error_message = "There are eleven alarms, one past the free allowance of ten. Adding another adds a monthly charge: say so in alarms.tf and the README."
  }
}

run "alarm_topic" {
  command = plan

  assert {
    condition     = { for k, s in aws_sns_topic_subscription.alarms_email : k => "${s.protocol} ${s.endpoint}" } == { "ops@vivavere.com" = "email ops@vivavere.com", "owner@vivavere.com" = "email owner@vivavere.com" }
    error_message = "Every budget_alert_emails address must be subscribed to the alarms topic by email."
  }

  assert {
    condition = jsondecode(aws_sns_topic_policy.alarms.policy).Statement == [
      {
        Sid       = "CloudWatchAlarmsInThisAccount"
        Effect    = "Allow"
        Principal = { Service = "cloudwatch.amazonaws.com" }
        Action    = "sns:Publish"
        Resource  = "arn:aws:sns:us-east-1:000000000000:mock-alarms"
        Condition = {
          StringEquals = { "aws:SourceAccount" = "000000000000" }
          ArnLike      = { "aws:SourceArn" = "arn:aws:cloudwatch:us-east-1:000000000000:alarm:*" }
        }
      },
    ]
    error_message = "Only CloudWatch alarms in this account and region may publish to the alarms topic."
  }
}

run "reserved_concurrency_is_passed_through" {
  command = plan

  variables {
    inquiry_reserved_concurrency = 2
    inquiry_timeout_seconds      = 20
  }

  assert {
    condition     = aws_lambda_function.inquiry.reserved_concurrent_executions == 2
    error_message = "inquiry_reserved_concurrency must set the function's reservation."
  }

  assert {
    condition     = aws_lambda_function.inquiry.timeout == 20 && one(one([for o in aws_cloudfront_distribution.site.origin : o if o.origin_id == "lambda-inquiry"]).custom_origin_config).origin_read_timeout == 25
    error_message = "CloudFront's read timeout must follow the function's timeout."
  }
}

run "rejects_whole_address_as_local_part" {
  command = plan

  variables {
    inquiry_from_local_part = "bookings@vivavere.com"
  }

  expect_failures = [var.inquiry_from_local_part]
}

run "rejects_from_name_with_a_line_break" {
  command = plan

  variables {
    inquiry_from_name = "Viva Vere\nBcc: someone@gmail.com"
  }

  expect_failures = [var.inquiry_from_name]
}

run "rejects_placeholder_owner_email" {
  command = plan

  variables {
    inquiry_owner_email = "owner@example.com"
  }

  expect_failures = [var.inquiry_owner_email]
}

run "rejects_owner_email_that_is_not_an_address" {
  command = plan

  variables {
    inquiry_owner_email = "the owner"
  }

  expect_failures = [var.inquiry_owner_email]
}

run "rejects_timeout_out_of_range" {
  command = plan

  variables {
    inquiry_timeout_seconds = 60
  }

  expect_failures = [var.inquiry_timeout_seconds]
}

run "rejects_memory_below_lambdas_minimum" {
  command = plan

  variables {
    inquiry_memory_mb = 64
  }

  expect_failures = [var.inquiry_memory_mb]
}

run "rejects_unsupported_log_retention" {
  command = plan

  variables {
    inquiry_log_retention_days = 45
  }

  expect_failures = [var.inquiry_log_retention_days]
}

run "rejects_negative_reserved_concurrency" {
  command = plan

  variables {
    inquiry_reserved_concurrency = -1
  }

  expect_failures = [var.inquiry_reserved_concurrency]
}

run "rejects_zero_rate_limits" {
  command = plan

  variables {
    inquiry_rate_ip_max            = 0
    inquiry_rate_ip_window_seconds = 5
    inquiry_rate_global_daily_max  = 0
  }

  expect_failures = [
    var.inquiry_rate_ip_max,
    var.inquiry_rate_ip_window_seconds,
    var.inquiry_rate_global_daily_max,
  ]
}
