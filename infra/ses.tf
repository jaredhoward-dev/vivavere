# Outbound mail for the booking-inquiry form, through Amazon SES. The inquiry
# function (inquiry.tf) sends two messages per inquiry: a notification to the
# owner and a confirmation to the person who filled in the form.
#
#   Identity:   <domain>          Easy DKIM (RSA 2048), three CNAMEs
#   From:       bookings@<domain> the only address the function may send as
#   MAIL FROM:  send.<domain>     MX -> feedback-smtp.<region>.amazonses.com,
#                                 SPF include:amazonses.com
#
# The domain already has mail: mailboxes on Migadu, with the records in
# email.tf. SES is added beside them without touching one of them:
#
#   - The apex SPF stays "Migadu only". SPF is checked against the envelope
#     sender (the MAIL FROM), and SES's is `send.<domain>`, which carries its
#     own SPF below. Widening the apex SPF would authorize SES to send as the
#     mailboxes for nothing.
#   - There is one DMARC record, email.tf's `_dmarc`, and it covers this mail
#     too: a second TXT at that name is not a second policy, it is two records
#     in one answer, which receivers treat as no policy at all. SES mail passes
#     it twice over: DKIM signs with d=<domain>, and the MAIL FROM is a
#     subdomain of the From domain, which DMARC's default relaxed alignment
#     accepts.
#     Raising var.dmarc_policy to `quarantine` or `reject` therefore does not
#     touch this mail: DMARC asks for one aligned pass, and the DKIM one is an
#     exact match of the From domain, so it would hold under strict alignment
#     (`adkim=s`) too. Only the SPF pass depends on relaxed alignment
#     (`send.<domain>` is not `<domain>`), and email.tf's record sets neither
#     `adkim` nor `aspf`. The one way to break it is to send before DKIM has
#     verified, which SES refuses anyway.
#   - No name and type is used twice. The DKIM CNAMEs sit at
#     `<token>._domainkey`, beside Migadu's `key1`..`key3._domainkey`, under
#     names SES generates (32 random characters). `send.<domain>` holds
#     nothing else, so its MX and TXT are the only records there; the apex MX
#     (inbound mail, Migadu) is a different name.
#
# The function sends with the SES v2 API through its own role, so no SMTP
# password exists anywhere.
#
# Not done here; by hand, once (README.md § Booking inquiries):
#   - Asking AWS for production access. A new account's SES is in the sandbox,
#     where it delivers only to verified identities. The whole domain is a
#     verified identity, so the owner notification works in the sandbox as long
#     as var.inquiry_owner_email is on the domain; the confirmation to the
#     visitor does not, and is refused (MessageRejected) until production
#     access is granted. The function logs each refusal as
#     `inquiry.confirmation_failed`, which alarms (alarms.tf).
#   - Checking that the identity verified (DKIM status SUCCESS) once the
#     CNAMEs resolve: minutes, usually.
#   - A `bookings@` mailbox or alias on Migadu. SES forwards bounce and
#     complaint notices to the From address, and a visitor may reply to their
#     confirmation; with no such address both are lost.

locals {
  ses_mail_from_domain = "send.${var.domain_name}"

  # The domain Easy DKIM CNAMEs point into. Most regions, us-east-1 among
  # them, share `dkim.amazonses.com`; the regions below have their own. A
  # wrong target leaves the identity pending for ever, so the region is looked
  # up rather than the common value assumed. The list is the "DKIM domains"
  # table of the AWS General Reference as of 2026-12; a region AWS opens
  # later is missing from it until someone adds it:
  # https://docs.aws.amazon.com/general/latest/gr/ses.html#ses_dkim_domains
  ses_regional_dkim_regions = [
    "af-south-1", "ap-east-2", "ap-northeast-3", "ap-south-2", "ap-southeast-3",
    "ap-southeast-4", "ap-southeast-5", "ap-southeast-6", "ap-southeast-7",
    "ca-west-1", "eu-central-2", "eu-south-1", "eu-south-2", "il-central-1",
    "me-central-1", "mx-central-1", "us-gov-east-1",
  ]
  ses_dkim_domain = contains(local.ses_regional_dkim_regions, var.aws_region) ? "dkim.${var.aws_region}.amazonses.com" : "dkim.amazonses.com"
}

# --- Configuration set -------------------------------------------------------

# Every send names this set (the function's SES_CONFIGURATION_SET), which is
# where the delivery rules live.
#
# No event destination: per-event SES metrics are billed as custom CloudWatch
# metrics, and nothing would read them. The reputation alarms (alarms.tf) use
# the account-level `Reputation.*` metrics, which are free.
resource "aws_sesv2_configuration_set" "inquiry" {
  configuration_set_name = local.inquiry_name

  delivery_options {
    # An inquiry carries a person's name, contact details and message.
    # REQUIRE refuses to hand it to a receiving server that cannot do TLS
    # rather than send it in the clear; such a send fails and is logged.
    tls_policy = "REQUIRE"
  }

  reputation_options {
    reputation_metrics_enabled = true
  }

  sending_options {
    sending_enabled = true
  }

  # An address that hard-bounces or complains goes on the account's
  # suppression list and is not mailed again, which is what protects the
  # account's right to send. Taking an address off the list is the operator's
  # job (`aws sesv2 delete-suppressed-destination`); the function cannot.
  suppression_options {
    suppressed_reasons = ["BOUNCE", "COMPLAINT"]
  }
}

# --- Domain identity and Easy DKIM -------------------------------------------

resource "aws_sesv2_email_identity" "domain" {
  email_identity         = var.domain_name
  configuration_set_name = aws_sesv2_configuration_set.inquiry.configuration_set_name

  dkim_signing_attributes {
    next_signing_key_length = "RSA_2048_BIT"
  }
}

# Easy DKIM always issues three tokens, so the count is fixed and the set of
# records is known at plan time although the tokens are not.
resource "aws_route53_record" "ses_dkim" {
  count = 3

  zone_id = data.aws_route53_zone.platform.zone_id
  name    = "${aws_sesv2_email_identity.domain.dkim_signing_attributes[0].tokens[count.index]}._domainkey.${var.domain_name}"
  type    = "CNAME"
  ttl     = 300
  records = ["${aws_sesv2_email_identity.domain.dkim_signing_attributes[0].tokens[count.index]}.${local.ses_dkim_domain}"]
}

# --- Custom MAIL FROM --------------------------------------------------------

# Without this the envelope sender is an amazonses.com address, and SPF,
# though it passes, does not align with the From domain. With it, bounces
# return to `send.<domain>` (the MX, which is SES's own feedback endpoint) and
# SPF aligns.
resource "aws_sesv2_email_identity_mail_from_attributes" "domain" {
  email_identity   = aws_sesv2_email_identity.domain.email_identity
  mail_from_domain = local.ses_mail_from_domain

  # If the MX below ever goes missing, SES falls back to its own amazonses.com
  # envelope instead of refusing every send. DKIM still aligns, so DMARC still
  # passes.
  behavior_on_mx_failure = "USE_DEFAULT_VALUE"
}

resource "aws_route53_record" "ses_mail_from_mx" {
  zone_id = data.aws_route53_zone.platform.zone_id
  name    = local.ses_mail_from_domain
  type    = "MX"
  ttl     = 300
  records = ["10 feedback-smtp.${var.aws_region}.amazonses.com"]
}

# Fails hard, like the apex: SES is the only sender that uses this envelope
# domain.
resource "aws_route53_record" "ses_mail_from_spf" {
  zone_id = data.aws_route53_zone.platform.zone_id
  name    = local.ses_mail_from_domain
  type    = "TXT"
  ttl     = 300
  records = ["v=spf1 include:amazonses.com -all"]
}

# --- The function's right to send --------------------------------------------

# SES v2 authorizes a send against the sending identity and the configuration
# set the message names: exactly those two ARNs, and only with the From
# address the function is configured with. Any other From on the domain
# (contact@, a mailbox's owner) is refused by IAM, whatever the code asks for.
#
# The function sends as `"<name>" <address>`. `ses:FromAddress` is the address
# alone; the name is a separate key, `ses:FromDisplayName`, left unrestricted
# because var.inquiry_from_name is free text and no permission hangs on it
# (SES Developer Guide, "Restricting Email Addresses"):
# https://docs.aws.amazon.com/ses/latest/dg/control-user-access.html#iam-and-ses-restrict-addresses
#
# While the account is in the sandbox SES also authorizes against the
# recipient's verified identity. For an owner address on the domain that is
# the same identity as the sender's, so this policy covers it; an owner
# address elsewhere fails in the sandbox and works after production access.
#
# Not granted: anything that reads or edits the suppression list, identities
# or account settings.
resource "aws_iam_role_policy" "inquiry_ses_send" {
  name = "send-inquiry-mail"
  role = aws_iam_role.inquiry.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "SendAsTheInquiryAddressOnly"
        Effect = "Allow"
        Action = "ses:SendEmail"
        Resource = [
          aws_sesv2_email_identity.domain.arn,
          aws_sesv2_configuration_set.inquiry.arn,
        ]
        Condition = {
          StringEquals = { "ses:FromAddress" = local.inquiry_from_address }
        }
      },
    ]
  })
}
