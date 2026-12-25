output "zone_id" {
  description = "Route 53 hosted zone ID of vivavere.com, for records another stack adds."
  value       = data.aws_route53_zone.platform.zone_id
}

output "name_servers" {
  description = "The zone's name servers — what the registration delegates to."
  value       = data.aws_route53_zone.platform.name_servers
}

# The four below are what the deploy workflow needs. They are set by hand as
# GitHub Actions variables on the repository (README.md § Website hosting).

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
