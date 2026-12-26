# Plan-only tests for the website hosting (site.tf) against mocked AWS
# providers: no credentials, no state. They pin what `terraform validate`
# cannot see: that the bucket stays private, which names the distribution and
# certificate answer for, and who may assume the deploy role.
#
# `override_during = plan` makes the mocks hand out their made-up computed
# values (ARNs, IDs) at plan time instead of "known after apply", so the
# policies built from them can be read here.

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

  mock_resource "aws_cloudfront_origin_access_control" {
    defaults = {
      id = "EMOCKOAC"
    }
  }

  mock_resource "aws_cloudfront_response_headers_policy" {
    defaults = {
      id = "mock-headers-policy"
    }
  }

  mock_resource "aws_cloudfront_function" {
    defaults = {
      arn = "arn:aws:cloudfront::000000000000:function/mock-viewer-request"
    }
  }

  mock_resource "aws_iam_openid_connect_provider" {
    defaults = {
      arn = "arn:aws:iam::000000000000:oidc-provider/created-by-this-module"
    }
  }

  mock_data "aws_iam_openid_connect_provider" {
    defaults = {
      arn = "arn:aws:iam::000000000000:oidc-provider/already-in-the-account"
    }
  }

  # A certificate requested through the default provider would get this ARN.
  mock_resource "aws_acm_certificate" {
    defaults = {
      arn = "arn:aws:acm:wrong-region:000000000000:certificate/mock"
    }
  }
}

# The two provider instances hand out different certificate ARNs, which is how
# a test can tell which of them a resource was planned through.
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

variables {
  budget_alert_emails = ["ops@vivavere.com"]
}

run "bucket_is_private" {
  command = plan

  assert {
    condition     = aws_s3_bucket.site.bucket == "vivavere-prod-site-000000000000"
    error_message = "The bucket name must be <project>-<environment>-site-<account-id>, with the account ID taken from the caller."
  }

  assert {
    condition = alltrue([
      aws_s3_bucket_public_access_block.site.block_public_acls,
      aws_s3_bucket_public_access_block.site.block_public_policy,
      aws_s3_bucket_public_access_block.site.ignore_public_acls,
      aws_s3_bucket_public_access_block.site.restrict_public_buckets,
    ])
    error_message = "All four Block Public Access settings must be on."
  }

  assert {
    condition     = aws_s3_bucket_ownership_controls.site.rule[0].object_ownership == "BucketOwnerEnforced"
    error_message = "ACLs must be disabled (bucket owner enforced)."
  }

  assert {
    condition     = aws_s3_bucket_versioning.site.versioning_configuration[0].status == "Enabled"
    error_message = "Versioning must be on: it is what makes a bad deploy recoverable."
  }

  assert {
    condition     = aws_s3_bucket_lifecycle_configuration.site.rule[0].noncurrent_version_expiration[0].noncurrent_days == 30
    error_message = "Old object versions must expire, after 30 days by default."
  }

  assert {
    condition     = one(aws_s3_bucket_server_side_encryption_configuration.site.rule).apply_server_side_encryption_by_default[0].sse_algorithm == "AES256"
    error_message = "The bucket must be encrypted with SSE-S3."
  }
}

run "bucket_is_readable_only_by_this_distribution" {
  command = plan

  assert {
    condition     = length([for s in jsondecode(aws_s3_bucket_policy.site.policy).Statement : s if s.Effect == "Allow"]) == 1
    error_message = "The bucket policy must grant exactly one thing."
  }

  assert {
    condition = one([for s in jsondecode(aws_s3_bucket_policy.site.policy).Statement : s if s.Effect == "Allow"]) == {
      Sid       = "CloudFrontReadViaOAC"
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "arn:aws:s3:::mock-site-bucket/*"
      Condition = {
        StringEquals = { "AWS:SourceArn" = "arn:aws:cloudfront::000000000000:distribution/EMOCKDIST" }
      }
    }
    error_message = "The only grant must be s3:GetObject to CloudFront, conditioned on this distribution's ARN."
  }

  assert {
    condition     = one([for o in aws_cloudfront_distribution.site.origin : o if o.origin_id == "s3-site"]).origin_access_control_id == "EMOCKOAC"
    error_message = "The distribution must reach the bucket through the Origin Access Control."
  }

  assert {
    condition     = aws_cloudfront_origin_access_control.site.signing_behavior == "always" && aws_cloudfront_origin_access_control.site.origin_access_control_origin_type == "s3"
    error_message = "The Origin Access Control must sign every S3 request."
  }
}

run "caa_allows_only_amazon" {
  command = plan

  assert {
    condition     = aws_route53_record.caa.name == "vivavere.com" && aws_route53_record.caa.type == "CAA"
    error_message = "The CAA record must sit on the apex, where it covers every name under the domain."
  }

  assert {
    condition     = aws_route53_record.caa.records == toset(["0 issue \"amazon.com\"", "0 issuewild \";\""])
    error_message = "CAA must name Amazon as the only issuer and refuse wildcard certificates."
  }
}

run "certificate_is_us_east_1_for_both_names" {
  command = plan

  assert {
    condition     = aws_acm_certificate.site.arn == "arn:aws:acm:us-east-1:000000000000:certificate/mock"
    error_message = "The certificate must be requested through the aws.us_east_1 provider: CloudFront accepts no other region."
  }

  assert {
    condition     = aws_acm_certificate.site.domain_name == "vivavere.com" && aws_acm_certificate.site.subject_alternative_names == toset(["www.vivavere.com"])
    error_message = "The certificate must cover the apex and www."
  }

  assert {
    condition     = aws_acm_certificate.site.validation_method == "DNS"
    error_message = "The certificate must be DNS-validated."
  }

  assert {
    condition     = { for k, r in aws_route53_record.site_cert_validation : k => r.name } == { "vivavere.com" = "_apex.vivavere.com.", "www.vivavere.com" = "_www.www.vivavere.com." }
    error_message = "Each hostname must get its own validation record."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.viewer_certificate[0].acm_certificate_arn == "arn:aws:acm:us-east-1:000000000000:certificate/mock"
    error_message = "The distribution must serve the us-east-1 certificate."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.viewer_certificate[0].minimum_protocol_version == "TLSv1.2_2021" && aws_cloudfront_distribution.site.viewer_certificate[0].ssl_support_method == "sni-only"
    error_message = "Viewers must be held to TLS 1.2 (2021 policy) over SNI."
  }
}

run "distribution_serves_apex_and_www" {
  command = plan

  assert {
    condition     = aws_cloudfront_distribution.site.aliases == toset(["vivavere.com", "www.vivavere.com"])
    error_message = "The distribution's aliases must be exactly the apex and www."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.http_version == "http2and3" && aws_cloudfront_distribution.site.is_ipv6_enabled && aws_cloudfront_distribution.site.price_class == "PriceClass_100"
    error_message = "The distribution must offer HTTP/2 and HTTP/3 and IPv6, in price class 100."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.default_cache_behavior[0].viewer_protocol_policy == "redirect-to-https" && aws_cloudfront_distribution.site.default_cache_behavior[0].compress
    error_message = "HTTP must redirect to HTTPS, and responses must be compressed."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.default_cache_behavior[0].response_headers_policy_id == "mock-headers-policy"
    error_message = "The security headers policy must be attached to the default behavior."
  }

  assert {
    condition = { for r in aws_cloudfront_distribution.site.custom_error_response : r.error_code => "${r.response_code} ${r.response_page_path}" } == {
      "403" = "404 /404.html"
      "404" = "404 /404.html"
    }
    error_message = "S3's 403 and 404 must both become the site's 404 page with status 404."
  }
}

run "viewer_request_function_is_the_committed_file" {
  command = plan

  assert {
    condition     = aws_cloudfront_function.viewer_request.code == file("functions/viewer-request.js")
    error_message = "The function's code must be functions/viewer-request.js, unmodified."
  }

  assert {
    condition     = aws_cloudfront_function.viewer_request.runtime == "cloudfront-js-2.0" && aws_cloudfront_function.viewer_request.publish
    error_message = "The function must be published on the cloudfront-js-2.0 runtime it was written for."
  }

  assert {
    condition = [for a in aws_cloudfront_distribution.site.default_cache_behavior[0].function_association : "${a.event_type} ${a.function_arn}"] == [
      "viewer-request arn:aws:cloudfront::000000000000:function/mock-viewer-request",
    ]
    error_message = "That function, and only it, must be attached at viewer-request."
  }

  assert {
    condition     = aws_cloudfront_function.viewer_request.arn == "arn:aws:cloudfront::000000000000:function/mock-viewer-request"
    error_message = "The attached ARN must be the viewer-request function's."
  }
}

run "security_headers" {
  command = plan

  assert {
    condition     = aws_cloudfront_response_headers_policy.site.security_headers_config[0].strict_transport_security[0].access_control_max_age_sec == 31536000
    error_message = "HSTS must be a year."
  }

  assert {
    condition     = aws_cloudfront_response_headers_policy.site.security_headers_config[0].frame_options[0].frame_option == "DENY"
    error_message = "Framing must be denied."
  }

  assert {
    condition     = length(aws_cloudfront_response_headers_policy.site.security_headers_config[0].content_type_options) == 1
    error_message = "X-Content-Type-Options: nosniff must be sent."
  }

  assert {
    condition     = aws_cloudfront_response_headers_policy.site.security_headers_config[0].referrer_policy[0].referrer_policy == "strict-origin-when-cross-origin"
    error_message = "The referrer policy must be strict-origin-when-cross-origin."
  }

  # First-party only: the policy may not name any host, scheme-wide source
  # (data: included) or eval.
  assert {
    condition     = !can(regex("https?:|data:|\\*|unsafe-eval|[a-z0-9-]+\\.[a-z]{2,}", aws_cloudfront_response_headers_policy.site.security_headers_config[0].content_security_policy[0].content_security_policy))
    error_message = "The CSP must not allow any third-party host, scheme-wide source, wildcard or eval."
  }

  assert {
    condition = alltrue([
      for directive in ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'"] :
      contains(split("; ", aws_cloudfront_response_headers_policy.site.security_headers_config[0].content_security_policy[0].content_security_policy), directive)
    ])
    error_message = "The CSP must keep its default-src, object-src, base-uri and frame-ancestors directives."
  }
}

run "alias_records_for_both_names_and_types" {
  command = plan

  assert {
    condition = toset(keys(aws_route53_record.site_alias)) == toset([
      "vivavere.com/A",
      "vivavere.com/AAAA",
      "www.vivavere.com/A",
      "www.vivavere.com/AAAA",
    ])
    error_message = "There must be an A and an AAAA alias for the apex and for www."
  }

  assert {
    condition = alltrue([
      for k, r in aws_route53_record.site_alias :
      "${r.name}/${r.type}" == k && r.alias[0].name == "dmock.cloudfront.net" && r.alias[0].zone_id == "ZMOCKCLOUDFRONT" && r.zone_id == "Z0000000000000000000"
    ])
    error_message = "Every alias record must sit in the domain's zone and point at the distribution."
  }

  # Route 53 keys a record set by name and type. The mail records share the
  # apex, so they must stay on other types.
  assert {
    condition     = !contains(["A", "AAAA", "CNAME"], aws_route53_record.migadu_mx.type) && !contains(["A", "AAAA", "CNAME"], aws_route53_record.apex_txt.type)
    error_message = "The apex mail records must not share a type with the site's alias records."
  }

  assert {
    condition = alltrue([
      for r in concat(values(aws_route53_record.migadu_dkim), values(aws_route53_record.migadu_srv), [aws_route53_record.migadu_autoconfig, aws_route53_record.dmarc]) :
      !contains(["vivavere.com", "www.vivavere.com"], r.name)
    ])
    error_message = "No other mail record may sit at the apex or at www, where a CNAME would collide with the site."
  }
}

run "deploy_role_trusts_only_this_repo_and_environment" {
  command = plan

  assert {
    condition = jsondecode(aws_iam_role.site_deploy.assume_role_policy).Statement == [
      {
        Sid       = "GitHubActionsDeploy"
        Effect    = "Allow"
        Principal = { Federated = "arn:aws:iam::000000000000:oidc-provider/created-by-this-module" }
        Action    = "sts:AssumeRoleWithWebIdentity"
        Condition = {
          StringEquals = {
            "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
            "token.actions.githubusercontent.com:sub" = "repo:jaredhoward-dev@357177875/vivavere@1400885769:environment:release"
          }
        }
      },
    ]
    error_message = "The trust policy must be one statement: GitHub's OIDC provider, the STS audience, and exactly this repository's release environment, matched with StringEquals."
  }

  assert {
    condition     = !strcontains(aws_iam_role.site_deploy.assume_role_policy, "*")
    error_message = "The trust policy must not contain a wildcard."
  }

  assert {
    condition     = length(aws_iam_openid_connect_provider.github) == 1 && length(data.aws_iam_openid_connect_provider.github) == 0
    error_message = "By default the module creates the GitHub OIDC provider."
  }

  assert {
    condition     = aws_iam_openid_connect_provider.github[0].url == "https://token.actions.githubusercontent.com" && aws_iam_openid_connect_provider.github[0].client_id_list == toset(["sts.amazonaws.com"])
    error_message = "The OIDC provider must be GitHub's issuer with the STS audience."
  }
}

run "deploy_role_uses_an_existing_oidc_provider" {
  command = plan

  variables {
    create_github_oidc_provider = false
  }

  assert {
    condition     = length(aws_iam_openid_connect_provider.github) == 0
    error_message = "With create_github_oidc_provider = false no provider may be created."
  }

  assert {
    condition     = jsondecode(aws_iam_role.site_deploy.assume_role_policy).Statement[0].Principal.Federated == "arn:aws:iam::000000000000:oidc-provider/already-in-the-account"
    error_message = "The role must then trust the provider already in the account."
  }
}

run "deploy_role_follows_the_repo_variables" {
  command = plan

  variables {
    github_repository          = "octo-org/octo-repo"
    github_repository_owner_id = "123456"
    github_repository_id       = "456789"
    github_deploy_environment  = "production"
  }

  assert {
    condition     = jsondecode(aws_iam_role.site_deploy.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] == "repo:octo-org@123456/octo-repo@456789:environment:production"
    error_message = "The subject must be built from the repository, its IDs and the environment."
  }
}

run "deploy_role_can_only_publish_this_site" {
  command = plan

  assert {
    condition = jsondecode(aws_iam_role_policy.site_deploy.policy).Statement == [
      {
        Sid      = "ListSiteBucket"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = "arn:aws:s3:::mock-site-bucket"
      },
      {
        Sid      = "WriteSiteObjects"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:DeleteObject"]
        Resource = "arn:aws:s3:::mock-site-bucket/*"
      },
      {
        Sid      = "InvalidateSiteDistribution"
        Effect   = "Allow"
        Action   = "cloudfront:CreateInvalidation"
        Resource = "arn:aws:cloudfront::000000000000:distribution/EMOCKDIST"
      },
    ]
    error_message = "The deploy role may list, put and delete in the site bucket and invalidate this distribution, and nothing else."
  }
}

run "rejects_wildcard_repository" {
  command = plan

  variables {
    github_repository = "jaredhoward-dev/*"
  }

  expect_failures = [var.github_repository]
}

run "rejects_wildcard_environment" {
  command = plan

  variables {
    github_deploy_environment = "*"
  }

  expect_failures = [var.github_deploy_environment]
}

run "rejects_non_numeric_repository_id" {
  command = plan

  variables {
    github_repository_id = "vivavere"
  }

  expect_failures = [var.github_repository_id]
}
