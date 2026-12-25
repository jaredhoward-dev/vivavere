# Alarms for the booking-inquiry backend (inquiry.tf, ses.tf), mailed through
# one SNS topic to the addresses that already get the budget alerts.
#
# An inquiry that fails must not fail silently: the visitor has been told
# "sent", and the owner is waiting on mail that will not come. Most failures
# are caught inside the function and answered politely, so Lambda's own error
# count stays at zero for them; the function logs a named event instead, and a
# metric filter turns each name into something an alarm can watch.
#
# Eleven alarms and seven custom metrics. CloudWatch's always-free allowance
# is ten of each per account, and this account has no others, so the metrics
# cost nothing and the alarms about 0.10 USD a month, the price of the one
# past the allowance. A custom metric past the tenth is 0.30 USD. Every
# alarm treats missing data as not breaching:
# with a handful of inquiries a day most periods have no data at all, and that
# is the healthy state, not an unknown one.

# --- Topic -------------------------------------------------------------------

# Not encrypted. CloudWatch alarms cannot publish to a topic under the
# AWS-managed `alias/aws/sns` key, whose key policy cannot be changed to admit
# them, so encrypting means a customer-managed key at 1 USD a month, a tenth
# of this account's budget. What it would protect is alarm text: an alarm's
# name, its description and a number. No inquiry, address or log line goes
# through the topic, and SNS keeps nothing once a message is delivered.
# Trivy wants every topic encrypted; the reasons above are why not.
#trivy:ignore:AWS-0095
resource "aws_sns_topic" "alarms" {
  name = "${var.project}-${var.environment}-alarms"
}

# One subscription per address. Each address gets a confirmation email from
# AWS after the first apply and receives nothing until its link is followed
# (README.md § Booking inquiries).
resource "aws_sns_topic_subscription" "alarms_email" {
  for_each = toset(var.budget_alert_emails)

  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = each.value
}

# Who may publish: CloudWatch, for an alarm in this account and region.
# Without the conditions any account's alarm could be pointed at the topic.
# Setting a policy replaces the default one, which is fine: nothing else
# publishes here, and the account's own administrators are still authorized
# by their IAM permissions.
resource "aws_sns_topic_policy" "alarms" {
  arn = aws_sns_topic.alarms.arn

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "CloudWatchAlarmsInThisAccount"
        Effect    = "Allow"
        Principal = { Service = "cloudwatch.amazonaws.com" }
        Action    = "sns:Publish"
        Resource  = aws_sns_topic.alarms.arn
        Condition = {
          StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id }
          ArnLike      = { "aws:SourceArn" = "arn:aws:cloudwatch:${var.aws_region}:${data.aws_caller_identity.current.account_id}:alarm:*" }
        }
      },
    ]
  })
}

# --- The function itself -----------------------------------------------------

# Lambda's own metrics, free. `Errors` counts invocations that threw or timed
# out. The function catches everything inside its handler (and logs
# `inquiry.error`, below), so an error here is a timeout, a crash while
# loading, or running out of memory, and at this volume one is worth a look.
resource "aws_cloudwatch_metric_alarm" "inquiry_errors" {
  alarm_name          = "${local.inquiry_name}-errors"
  alarm_description   = "The inquiry function timed out or crashed outside its own error handling (a failed load, out of memory). The visitor saw an error and their inquiry may not have been delivered. Read the function's log group for the timeout or init error line."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]

  dimensions = {
    FunctionName = aws_lambda_function.inquiry.function_name
  }
}

resource "aws_cloudwatch_metric_alarm" "inquiry_throttles" {
  alarm_name          = "${local.inquiry_name}-throttles"
  alarm_description   = "Lambda refused to run the inquiry function: more requests at once than its reserved concurrency (inquiry_reserved_concurrency) or the account's limit allows. A flood, most likely; visitors in that moment saw an error."
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]

  dimensions = {
    FunctionName = aws_lambda_function.inquiry.function_name
  }
}

# --- Events the function logs ------------------------------------------------

# The function writes one JSON object per line, such as
# `{"event":"inquiry.owner_send_failed",...}`, with console.log.
#
# Each pattern is the event name as a quoted term, not a JSON selector
# (`{ $.event = "..." }`). The function logs in Lambda's JSON format
# (inquiry.tf), which wraps every line the code writes in a record of its
# own and puts the line in that record's `message` field. The code hands
# console.log one string (`JSON.stringify(...)`), and a string stays a
# string: what arrives is
#   {"timestamp":"...","level":"INFO","requestId":"...",
#    "message":"{\"event\":\"inquiry.owner_send_failed\", ...}"}
# (Lambda Developer Guide, "Using structured JSON logs with Node.js": only an
# object passed as the single argument is embedded as an object.)
# https://docs.aws.amazon.com/lambda/latest/dg/nodejs-logging.html#nodejs-logging-advanced-JSON
# The event name therefore sits inside a string value, not at `$.event`, and
# a selector on `$.event` never matches; `$.message.event` would not either,
# because `message` is not an object. A quoted term matches the name wherever
# it appears in the line, in either log format, and would go on matching if
# the code one day logged the object itself. The quotes are needed because
# the name contains a dot. No event name contains another (`inquiry.error`
# is not part of `inquiry.rate_store_error`), and the function logs nothing a
# visitor typed, so a line cannot match the wrong filter by accident.
locals {
  inquiry_metric_namespace = "${var.project}-${var.environment}/Inquiry"

  inquiry_log_alarms = {
    owner-send-failed = {
      event       = "inquiry.owner_send_failed"
      metric_name = "OwnerSendFailed"
      description = "SES refused the owner's copy of an inquiry, so that inquiry was not delivered; the visitor saw an error, not a confirmation. The log line's error names the cause: MessageRejected (the identity is not verified, or the account is in the SES sandbox and the owner address is not on the domain), AccessDenied (the role's grant or the From address), AccountSendingPausedException (reputation). Check the identity's DKIM status first."
    }
    confirmation-failed = {
      event       = "inquiry.confirmation_failed"
      metric_name = "ConfirmationFailed"
      description = "A visitor got no confirmation email. The owner still got the inquiry, and the form told the visitor so. Expected for every inquiry while the account is in the SES sandbox (request production access: README.md, Booking inquiries); after that, usually an address on the suppression list, a receiving server without TLS, or (error UnsupportedAddress) an address SES cannot write to."
    }
    global-cap = {
      event       = "inquiry.global_cap"
      metric_name = "GlobalCap"
      description = "The inquiry form reached its daily cap for all visitors together (inquiry_rate_global_daily_max) and is refusing inquiries until midnight UTC. Either someone is flooding the form from many addresses, or it is a very good day: check the owner's mailbox, and raise the cap if the inquiries are real."
    }
    rate-store-error = {
      event       = "inquiry.rate_store_error"
      metric_name = "RateStoreError"
      description = "The inquiry function could not update its rate-limit counters in DynamoDB. It lets inquiries through uncounted while this lasts, so the form has no rate limit. Check that the table exists, that the role's dynamodb:UpdateItem grant is intact, and the AWS Health dashboard for the region."
    }
    no-client-address = {
      event       = "inquiry.no_client_address"
      metric_name = "NoClientAddress"
      description = "An inquiry reached the function without the visitor's address, so every visitor is being counted as one and the per-visitor limit applies to the whole site (a handful of inquiries an hour for everyone). The CloudFront Function on /api/* sets the True-Client-IP header the function reads: check that it is still attached to that behaviour and that the header name matches api/src/clientAddress.ts."
    }
    unexpected-error = {
      event       = "inquiry.error"
      metric_name = "UnexpectedError"
      description = "The inquiry function caught an error it has no handling for and answered with a 503. A bug: the function turns it into a response, so Lambda's own error count stays at zero and this is the only signal. The log line carries the error's name."
    }
    misconfigured = {
      event       = "inquiry.misconfigured"
      metric_name = "Misconfigured"
      description = "The inquiry function's environment is missing or has an unusable setting, so it answers every inquiry with an error. The log line names the variables. Terraform sets them all, so someone changed the function by hand: apply infra/ again to restore them."
    }
  }
}

resource "aws_cloudwatch_log_metric_filter" "inquiry" {
  for_each = local.inquiry_log_alarms

  name           = "${local.inquiry_name}-${each.key}"
  log_group_name = aws_cloudwatch_log_group.inquiry.name
  pattern        = "\"${each.value.event}\""

  metric_transformation {
    name      = each.value.metric_name
    namespace = local.inquiry_metric_namespace
    value     = "1"
    unit      = "Count"
    # A line that does not match reports 0, so the metric has data whenever
    # the function ran and an alarm can return to OK by itself.
    default_value = "0"
  }
}

# One alarm per event, so the email says which thing happened. One occurrence
# in five minutes is enough: none of these is ever normal traffic.
resource "aws_cloudwatch_metric_alarm" "inquiry_log" {
  for_each = local.inquiry_log_alarms

  alarm_name          = "${local.inquiry_name}-${each.key}"
  alarm_description   = each.value.description
  namespace           = aws_cloudwatch_log_metric_filter.inquiry[each.key].metric_transformation[0].namespace
  metric_name         = aws_cloudwatch_log_metric_filter.inquiry[each.key].metric_transformation[0].name
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}

# --- SES reputation ----------------------------------------------------------

# The account's bounce and complaint rates (`AWS/SES`, no dimensions; free).
# AWS puts an account under review at a 5 % bounce rate or a 0.1 % complaint
# rate and can pause its sending, which would stop every inquiry. These fire
# at half of each, while there is still time to act. The rates are fractions,
# so 2.5 % is 0.025.
#
# The form is the risk: anyone can type someone else's address into it and
# have a confirmation sent there. The rate limits bound how often; these
# alarms say when it is happening anyway.
resource "aws_cloudwatch_metric_alarm" "ses_bounce_rate" {
  alarm_name          = "${local.inquiry_name}-ses-bounce-rate"
  alarm_description   = "The account's SES bounce rate is above 2.5 %. AWS reviews an account at 5 % and may pause sending, which stops the inquiry form's mail. Confirmations are going to addresses that do not exist: `aws sesv2 list-suppressed-destinations --reasons BOUNCE` lists them. If the form is being fed made-up addresses, lower the rate limits."
  namespace           = "AWS/SES"
  metric_name         = "Reputation.BounceRate"
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0.025
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}

resource "aws_cloudwatch_metric_alarm" "ses_complaint_rate" {
  alarm_name          = "${local.inquiry_name}-ses-complaint-rate"
  alarm_description   = "The account's SES complaint rate is above 0.05 %. AWS reviews an account at 0.1 % and may pause sending. Someone marked a confirmation as spam, most likely a person whose address was typed into the form by somebody else: `aws sesv2 list-suppressed-destinations --reasons COMPLAINT` lists the addresses."
  namespace           = "AWS/SES"
  metric_name         = "Reputation.ComplaintRate"
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0.0005
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}
