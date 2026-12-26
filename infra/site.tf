# Static hosting for the vivavere.com website: a private S3 bucket behind a
# CloudFront distribution, with a GitHub Actions role that publishes to it.
#
# The site is a fully prerendered SvelteKit build (adapter-static,
# `trailingSlash: 'always'`): plain files, every page at `<path>/index.html`,
# plus a `404.html`. The pages are storage, a CDN and DNS:
#
#   viewer -> Route 53 alias -> CloudFront (TLS, headers, redirects) -> S3
#
# One thing does run server-side: the booking-inquiry form posts to
# `/api/inquiry` on this same hostname, and the distribution sends `/api/*` to
# a Lambda function instead of the bucket (the second origin and the ordered
# behavior below; everything else about it is in inquiry.tf).
#
# The bucket is never public. CloudFront reads it through Origin Access
# Control, and the bucket policy names this one distribution.
#
# Publishing is not Terraform's job. The deploy workflow builds the site on a
# published GitHub Release, syncs it into the bucket and invalidates the
# distribution, using the role at the bottom of this file (README.md § Website
# hosting).

data "aws_caller_identity" "current" {}

locals {
  site_apex      = var.domain_name
  site_www       = "www.${var.domain_name}"
  site_hostnames = [local.site_apex, local.site_www]

  # S3 bucket names are global, so the name needs something unique to this
  # account. The account ID is the estate's convention (the state bucket is
  # `<project>-tfstate-<account-id>`), but it must not be committed to this
  # public repo, so it is read from the credentials at plan time rather than
  # written here. That keeps the name deterministic: the same in every plan,
  # and known before the bucket exists.
  site_bucket_name = "${var.project}-${var.environment}-site-${data.aws_caller_identity.current.account_id}"

  # One CloudFront resource name for the function, the access control and the
  # headers policy. They are account-global, hence the environment.
  site_name = "${var.project}-${var.environment}-site"

  site_origin_id = "s3-site"

  # The CSP, one directive per line so each can carry its reason. The site is
  # first-party only (fonts are self-hosted, no analytics, no embeds), so no
  # directive names another host.
  site_content_security_policy = join("; ", [
    # Anything not listed below (media, workers, manifests) may only come from
    # the site itself.
    "default-src 'self'",
    # Scripts: the site's own bundles, plus inline. 'unsafe-inline' is here
    # because SvelteKit starts each prerendered page with a small inline
    # <script> whose content differs per page, so one header for every page
    # cannot list their hashes. This header is the outer bound, not the whole
    # story: a page may also carry its own <meta> policy naming the hashes of
    # its inline scripts (SvelteKit's `csp` option writes one). A browser
    # enforces every policy it is given, so such a page is held to the
    # narrower of the two. No eval and no other host, either way.
    "script-src 'self' 'unsafe-inline'",
    # Styles: the site's stylesheets, plus inline `style` attributes. Two
    # things need them: the `style="display: contents"` wrapper in
    # src/app.html, and SvelteKit's route announcer, the visually hidden
    # element that tells screen readers a navigation happened. Attributes
    # cannot be hashed, so this one cannot be tightened.
    "style-src 'self' 'unsafe-inline'",
    # Images from the site only. The build inlines none as `data:` URIs; if
    # one ever does, the browser blocks it and reports it in the console.
    "img-src 'self'",
    # Fonts are self-hosted.
    "font-src 'self'",
    # fetch/XHR: SvelteKit's client router loads page data from the site.
    "connect-src 'self'",
    # No plugins, ever.
    "object-src 'none'",
    # An injected <base> tag cannot repoint relative URLs off the site.
    "base-uri 'self'",
    # Forms may only post back to the site.
    "form-action 'self'",
    # Nobody may frame the site. The modern form of X-Frame-Options: DENY,
    # which is also sent for older browsers.
    "frame-ancestors 'none'",
    # Any stray http:// subresource is fetched over https instead.
    "upgrade-insecure-requests",
  ])
}

# --- Bucket ------------------------------------------------------------------

resource "aws_s3_bucket" "site" {
  bucket = local.site_bucket_name
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket = aws_s3_bucket.site.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# ACLs off: the bucket policy is the only access control there is.
resource "aws_s3_bucket_ownership_controls" "site" {
  bucket = aws_s3_bucket.site.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

# SSE-S3, not a KMS key: the content is a public website, and CloudFront would
# need a key policy grant to read KMS-encrypted objects.
# Trivy wants a customer-managed KMS key here; the reasons above are why not.
#trivy:ignore:AWS-0132
resource "aws_s3_bucket_server_side_encryption_configuration" "site" {
  bucket = aws_s3_bucket.site.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# Versioning is the safety net under a deploy: a sync that deletes or
# overwrites the wrong thing leaves the previous objects recoverable. The
# normal rollback is to redeploy an older release (README.md § Website hosting).
resource "aws_s3_bucket_versioning" "site" {
  bucket = aws_s3_bucket.site.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "site" {
  # A lifecycle rule on noncurrent versions is refused until versioning is on.
  depends_on = [aws_s3_bucket_versioning.site]

  bucket = aws_s3_bucket.site.id

  rule {
    id     = "expire-old-deploys"
    status = "Enabled"

    # Whole bucket.
    filter {}

    # Every deploy replaces the hashed bundles, so old versions pile up
    # without this.
    noncurrent_version_expiration {
      noncurrent_days = var.site_noncurrent_version_days
    }

    # A deleted file leaves a delete marker; once its old versions have
    # expired the marker is all that is left, and this removes it.
    expiration {
      expired_object_delete_marker = true
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

# jsonencode rather than an aws_iam_policy_document data source, here and for
# the role below, so the plan-only tests can read the policy: a mocked data
# source returns a made-up string.
resource "aws_s3_bucket_policy" "site" {
  # Block Public Access must be in place before a policy is evaluated against it.
  depends_on = [aws_s3_bucket_public_access_block.site]

  bucket = aws_s3_bucket.site.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        # The CloudFront service may read objects, but only when the request
        # is made on behalf of this distribution. Without the condition, any
        # distribution in any account could be pointed at the bucket.
        Sid       = "CloudFrontReadViaOAC"
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource  = "${aws_s3_bucket.site.arn}/*"
        Condition = {
          StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.site.arn }
        }
      },
      {
        Sid       = "DenyInsecureTransport"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [aws_s3_bucket.site.arn, "${aws_s3_bucket.site.arn}/*"]
        Condition = {
          Bool = { "aws:SecureTransport" = "false" }
        }
      },
    ]
  })
}

# --- Certificate -------------------------------------------------------------

# CAA: which certificate authorities may issue for vivavere.com and every name
# under it. Amazon is the only one that should (ACM, for the certificate
# below), and nothing here uses a wildcard, so wildcards are refused outright.
# A CA checks this record at issuance and at each renewal, so it has to exist
# before the certificate is requested and stay for as long as ACM renews it.
#
# The mail provider's hostnames are not affected: the autoconfig name is a
# CNAME into their zone, and a CA follows the CNAME to their own CAA policy.
# Adding any other CA-issued certificate on this domain means adding its
# issuer here first.
resource "aws_route53_record" "caa" {
  zone_id = data.aws_route53_zone.platform.zone_id
  name    = var.domain_name
  type    = "CAA"
  ttl     = 300
  records = [
    "0 issue \"amazon.com\"",
    "0 issuewild \";\"",
  ]
}

# CloudFront only accepts certificates from us-east-1, whatever var.aws_region
# is, so the certificate and its validation use the pinned alias.
resource "aws_acm_certificate" "site" {
  provider = aws.us_east_1

  # Requested only once the CAA record is in place.
  depends_on = [aws_route53_record.caa]

  domain_name               = local.site_apex
  subject_alternative_names = [local.site_www]
  validation_method         = "DNS"

  # A replacement certificate is issued before the old one is detached from
  # the distribution; the other order would fail, as an in-use certificate
  # cannot be deleted.
  lifecycle {
    create_before_destroy = true
  }
}

# One validation CNAME per hostname, in the zone the registration created.
# Keyed by the hostnames (known up front) rather than by the certificate's
# validation options (known only after it is requested), so the set of records
# is fixed at plan time. ACM keeps using these records to renew, so they stay.
resource "aws_route53_record" "site_cert_validation" {
  for_each = toset(local.site_hostnames)

  zone_id = data.aws_route53_zone.platform.zone_id
  name    = one([for o in aws_acm_certificate.site.domain_validation_options : o.resource_record_name if o.domain_name == each.key])
  type    = one([for o in aws_acm_certificate.site.domain_validation_options : o.resource_record_type if o.domain_name == each.key])
  ttl     = 300
  records = [one([for o in aws_acm_certificate.site.domain_validation_options : o.resource_record_value if o.domain_name == each.key])]
}

# Waits until ACM has seen the records and issued the certificate (minutes on
# a healthy zone), so the distribution is never created with a pending one.
resource "aws_acm_certificate_validation" "site" {
  provider = aws.us_east_1

  certificate_arn         = aws_acm_certificate.site.arn
  validation_record_fqdns = [for r in aws_route53_record.site_cert_validation : r.fqdn]
}

# --- CloudFront --------------------------------------------------------------

# Origin Access Control: CloudFront signs every origin request with SigV4, and
# the bucket policy above accepts only requests signed for this distribution.
# It replaces the older Origin Access Identity.
resource "aws_cloudfront_origin_access_control" "site" {
  name                              = local.site_name
  description                       = "Site bucket, read by the ${var.domain_name} distribution only."
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# www -> apex and directory-index handling; the logic and its reasons are in
# the function file. `publish` puts it straight on the LIVE stage, which is
# the only stage a distribution can use.
resource "aws_cloudfront_function" "viewer_request" {
  name    = "${local.site_name}-viewer-request"
  runtime = "cloudfront-js-2.0"
  comment = "www to apex redirect and directory index rewrite for ${var.domain_name}"
  publish = true
  code    = file("${path.module}/functions/viewer-request.js")
}

# AWS's managed policy for static content: long TTLs, nothing but the path in
# the cache key (no cookies, headers or query strings), gzip and Brotli.
# Looked up by name so the policy's purpose is readable here.
data "aws_cloudfront_cache_policy" "caching_optimized" {
  name = "Managed-CachingOptimized"
}

resource "aws_cloudfront_response_headers_policy" "site" {
  name    = "${local.site_name}-security-headers"
  comment = "Security headers for ${var.domain_name}"

  # `override = true` throughout: S3 sends none of these, and if an object
  # ever carried one as metadata, this policy should still win.
  security_headers_config {
    # A year of HTTPS-only. Not `includeSubDomains` and not `preload`: that
    # would bind every present and future name under the domain (the
    # mail-client autoconfig host is a CNAME to Migadu, not ours to serve),
    # and the preload list takes months to leave.
    strict_transport_security {
      access_control_max_age_sec = 31536000
      include_subdomains         = false
      preload                    = false
      override                   = true
    }

    # X-Content-Type-Options: nosniff. The browser trusts the Content-Type the
    # deploy set and does not guess.
    content_type_options {
      override = true
    }

    frame_options {
      frame_option = "DENY"
      override     = true
    }

    # Other sites learn that a visitor came from vivavere.com, not which page.
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }

    content_security_policy {
      content_security_policy = local.site_content_security_policy
      override                = true
    }
  }
}

# No WAF: a web ACL with one rule costs 6 USD a month before any traffic,
# against a 10 USD budget for the whole account. The pages are static files
# from a private bucket with nothing to attack. The one backend, the inquiry
# function behind /api/*, defends itself instead: it is unreachable except
# through this distribution, it counts requests per visitor address and per
# day before it sends anything, and its alarms (alarms.tf) report a flood.
# Revisit if the API ever holds a login or data worth guessing at.
#trivy:ignore:AWS-0011
resource "aws_cloudfront_distribution" "site" {
  enabled         = true
  is_ipv6_enabled = true
  comment         = "${var.domain_name} website"
  aliases         = local.site_hostnames
  http_version    = "http2and3"

  # North America and Europe edges only, the cheapest class. Visitors
  # elsewhere are still served, from the nearest of those.
  price_class = "PriceClass_100"

  # The viewer-request function already maps `/` to `/index.html`; this keeps
  # the root working if the function is ever detached.
  default_root_object = "index.html"

  origin {
    origin_id = local.site_origin_id
    # The regional REST endpoint, not the S3 website endpoint: only the REST
    # endpoint supports Origin Access Control and a private bucket.
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }

  # The inquiry function (inquiry.tf), through its Function URL.
  origin {
    origin_id = local.inquiry_origin_id
    # `url_id` is the URL's stable host label:
    # https://<url_id>.lambda-url.<region>.on.aws/
    domain_name              = "${aws_lambda_function_url.inquiry.url_id}.lambda-url.${var.aws_region}.on.aws"
    origin_access_control_id = aws_cloudfront_origin_access_control.inquiry.id

    custom_origin_config {
      # A Function URL answers on HTTPS only, and a signed request must not
      # travel in the clear. The HTTP port is required by the block and unused.
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
      http_port              = 80
      https_port             = 443

      # How long CloudFront waits for the answer. A little longer than the
      # function may run: its timeout does not count a cold start, and the
      # function's own error is a better answer than CloudFront's 504.
      origin_read_timeout = var.inquiry_timeout_seconds + 5
    }
  }

  default_cache_behavior {
    target_origin_id       = local.site_origin_id
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true

    cache_policy_id            = data.aws_cloudfront_cache_policy.caching_optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.viewer_request.arn
    }
  }

  # /api/* goes to the inquiry function. The path is passed on unchanged, so
  # the function sees `/api/inquiry`.
  ordered_cache_behavior {
    path_pattern     = "/api/*"
    target_origin_id = local.inquiry_origin_id

    # Refused over http, not redirected: a browser follows a redirect of a
    # POST with a GET, which would lose the form quietly.
    viewer_protocol_policy = "https-only"

    # CloudFront offers GET/HEAD, GET/HEAD/OPTIONS, or all seven; POST comes
    # only with all seven. The function answers 405 to the ones it does not
    # take. Nothing is cached whatever `cached_methods` says (the cache policy
    # has a zero TTL); the argument is required.
    allowed_methods = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods  = ["GET", "HEAD"]
    compress        = true

    cache_policy_id            = local.cloudfront_caching_disabled_policy_id
    origin_request_policy_id   = local.cloudfront_all_viewer_except_host_policy_id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.inquiry_api.id

    # The API's own function (inquiry.tf), which only writes the visitor's
    # address into a header for the rate limit. It must stay attached: without
    # it a visitor could write that header themselves.
    #
    # Not the pages' viewer-request function, on purpose. That one would
    # answer `POST /api/inquiry` with a redirect to `/api/inquiry/`, and a
    # request on www with a redirect to the apex, and a redirected POST
    # arrives as a GET. So the API answers on both hostnames as it is asked.
    # That is harmless: no page is served from www to post from there, and
    # the inquiry function checks the Origin header itself.
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.inquiry_api_viewer_request.arn
    }
  }

  # A missing object comes back from S3 as 403, not 404: CloudFront has no
  # s3:ListBucket on the bucket, and S3 will not confirm to such a caller that
  # a key does not exist. Both are turned into the site's own 404 page with a
  # real 404 status. The short TTL keeps a page published a minute ago from
  # being reported missing for long.
  #
  # These apply to every behavior, /api/* included: CloudFront has no
  # per-behavior error pages. A 403 or 404 from the inquiry function would
  # reach the form as the HTML 404 page, not as JSON, so the API's contract
  # never uses those two codes (it answers 400, 405, 429 and 5xx). Do not add
  # one. The case that remains is Lambda's own 403, when a request fails the
  # signature check (a POST without a correct x-amz-content-sha256, or the
  # access control detached): the caller gets the 404 page. Accepted: only a
  # broken client or a misconfiguration sees it, and the form treats any
  # non-JSON answer as a failure.
  dynamic "custom_error_response" {
    for_each = toset([403, 404])
    content {
      error_code            = custom_error_response.value
      response_code         = 404
      response_page_path    = "/404.html"
      error_caching_min_ttl = 60
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    # From the validation resource, not the certificate, so the distribution
    # waits for the certificate to be issued.
    acm_certificate_arn      = aws_acm_certificate_validation.site.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}

# --- DNS ---------------------------------------------------------------------

# Alias A and AAAA for the apex and www. An alias is Route 53's answer to "no
# CNAME at the apex", and queries to a CloudFront alias are not billed.
#
# These share the apex with email.tf's MX and TXT records. Route 53 keys a
# record set by name and type, so A/AAAA sit beside MX/TXT without conflict,
# and nothing else in this module creates a record at `www` (a CNAME there
# would be the one thing that collides).
resource "aws_route53_record" "site_alias" {
  for_each = {
    for pair in setproduct(local.site_hostnames, ["A", "AAAA"]) :
    "${pair[0]}/${pair[1]}" => { name = pair[0], type = pair[1] }
  }

  zone_id = data.aws_route53_zone.platform.zone_id
  name    = each.value.name
  type    = each.value.type

  alias {
    name    = aws_cloudfront_distribution.site.domain_name
    zone_id = aws_cloudfront_distribution.site.hosted_zone_id
    # CloudFront alias targets do not support health evaluation.
    evaluate_target_health = false
  }
}

# --- Deploy role (GitHub Actions OIDC) ---------------------------------------

# GitHub Actions signs a short-lived token for each job; AWS trusts GitHub's
# issuer and hands out temporary credentials for the role below. No access key
# is stored anywhere.
#
# An account can hold only one provider per issuer URL, and the estate's
# account bootstrap or another stack may already have made it, hence the
# switch. No thumbprint: IAM verifies GitHub's issuer against its own trust
# store and no longer needs one.
resource "aws_iam_openid_connect_provider" "github" {
  count = var.create_github_oidc_provider ? 1 : 0

  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_openid_connect_provider" "github" {
  count = var.create_github_oidc_provider ? 0 : 1

  url = "https://token.actions.githubusercontent.com"
}

locals {
  github_oidc_provider_arn = one(concat(
    aws_iam_openid_connect_provider.github[*].arn,
    data.aws_iam_openid_connect_provider.github[*].arn,
  ))

  github_owner = split("/", var.github_repository)[0]
  github_repo  = split("/", var.github_repository)[1]

  # The token's `sub` claim, which is what the role's trust is pinned to.
  #
  # Format: this repository issues GitHub's immutable subject, which carries
  # the owner's and the repository's numeric IDs next to their names:
  #   repo:<owner>@<owner-id>/<repo>@<repo-id>:<context>
  # (the default for repositories created, renamed or transferred after
  # 2026-07-15). The IDs are what make it safe: a name can be released and
  # re-registered by someone else, an ID cannot.
  #
  # Context: a job that names an environment gets `environment:<name>`, and
  # that replaces the ref. Trusting the environment is the tightest choice for
  # a workflow that runs on both `release: published` and `workflow_dispatch`:
  # those two arrive with different refs (a tag, a branch), so trusting refs
  # would need a wildcard such as `ref:refs/tags/*`, which any tag pushed by
  # anyone with write access satisfies. With the environment there is one
  # exact string, and the environment's own rules in the repository settings
  # (allowed branches and tags, required reviewers) decide who may use it.
  github_deploy_subject = "repo:${local.github_owner}@${var.github_repository_owner_id}/${local.github_repo}@${var.github_repository_id}:environment:${var.github_deploy_environment}"
}

resource "aws_iam_role" "site_deploy" {
  name        = "${local.site_name}-deploy"
  description = "Assumed by the ${var.github_repository} deploy workflow to publish the ${var.domain_name} website and ship its inquiry function."

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "GitHubActionsDeploy"
        Effect    = "Allow"
        Principal = { Federated = local.github_oidc_provider_arn }
        Action    = "sts:AssumeRoleWithWebIdentity"
        Condition = {
          # StringEquals on both, no wildcards: the audience is the one the
          # official AWS credentials action requests, and the subject is this
          # repository's one deploy environment.
          StringEquals = {
            "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
            "token.actions.githubusercontent.com:sub" = local.github_deploy_subject
          }
        }
      },
    ]
  })
}

# What publishing the pages needs and nothing more: list the bucket (sync
# compares against it), write and delete objects, and invalidate this one
# distribution. No s3:GetObject: a sync that uploads never reads objects back.
# The role's other policy, for shipping the inquiry function's code, is in
# inquiry.tf.
resource "aws_iam_role_policy" "site_deploy" {
  name = "publish-site"
  role = aws_iam_role.site_deploy.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ListSiteBucket"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.site.arn
      },
      {
        Sid      = "WriteSiteObjects"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:DeleteObject"]
        Resource = "${aws_s3_bucket.site.arn}/*"
      },
      {
        Sid      = "InvalidateSiteDistribution"
        Effect   = "Allow"
        Action   = "cloudfront:CreateInvalidation"
        Resource = aws_cloudfront_distribution.site.arn
      },
    ]
  })
}
