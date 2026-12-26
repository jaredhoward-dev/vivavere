output "zone_id" {
  description = "Route 53 hosted zone ID of vivavere.com, for records another stack adds."
  value       = data.aws_route53_zone.platform.zone_id
}

output "name_servers" {
  description = "The zone's name servers — what the registration delegates to."
  value       = data.aws_route53_zone.platform.name_servers
}

# The four below are what the deploy workflow needs to publish the pages.
# They are set by hand as GitHub Actions secrets and variables on the
# repository's release environment (README.md § Website hosting).

output "site_bucket_name" {
  description = "S3 bucket the deploy workflow syncs the built site into."
  value       = aws_s3_bucket.site.bucket
}

output "site_distribution_id" {
  description = "CloudFront distribution ID, for the invalidation a deploy ends with."
  value       = aws_cloudfront_distribution.site.id
}

output "site_distribution_domain_name" {
  description = "The distribution's own *.cloudfront.net name. The site answers on vivavere.com; this is for checking the distribution directly."
  value       = aws_cloudfront_distribution.site.domain_name
}

output "site_deploy_role_arn" {
  description = "IAM role the deploy workflow assumes through GitHub OIDC."
  value       = aws_iam_role.site_deploy.arn
}

# --- Booking inquiries -------------------------------------------------------

# The fifth value the deploy workflow needs, set by hand like the four above:
# the GitHub Actions variable `INQUIRY_FUNCTION_NAME` (README.md § Booking
# inquiries).
output "inquiry_function_name" {
  description = "Name of the inquiry function, which the deploy workflow ships code to."
  value       = aws_lambda_function.inquiry.function_name
}

output "inquiry_from_address" {
  description = "The address inquiry mail is sent from. It needs a mailbox or alias on Migadu, for bounce notices and replies."
  value       = local.inquiry_from_address
}

output "ses_dkim_records" {
  description = "The three Easy DKIM CNAMEs this module created for SES, name to target. SES verifies the domain once it can resolve them."
  value       = { for r in aws_route53_record.ses_dkim : r.name => one(r.records) }
}

output "ses_mail_from_domain" {
  description = "The envelope (MAIL FROM) subdomain SES sends with. It holds an MX and an SPF TXT record, both created here."
  value       = aws_sesv2_email_identity_mail_from_attributes.domain.mail_from_domain
}

# The two below are read when Terraform last refreshed, not live: right after
# the first apply they say PENDING and false. Refresh
# (`terraform apply -refresh-only`) or ask SES directly (README.md § Booking
# inquiries) once the records have had a few minutes.
output "ses_dkim_status" {
  description = "SES's DKIM status for the domain as of the last refresh: PENDING until SES has seen the CNAMEs, then SUCCESS. Anything else after an hour means a record is wrong."
  value       = aws_sesv2_email_identity.domain.dkim_signing_attributes[0].status
}

output "ses_verified_for_sending" {
  description = "Whether SES will send for the domain, as of the last refresh. False until DKIM succeeds."
  value       = aws_sesv2_email_identity.domain.verified_for_sending_status
}
