# Add the DKIM CNAME records from the `ses_dkim_records` output to DNS.
# New SES accounts start in the sandbox: request production access per region.
resource "aws_sesv2_email_identity" "domain" {
  email_identity = var.mail_from_domain
}

resource "aws_sesv2_configuration_set" "main" {
  configuration_set_name = local.name
  reputation_options { reputation_metrics_enabled = true }
  suppression_options { suppressed_reasons = ["BOUNCE", "COMPLAINT"] }
}
