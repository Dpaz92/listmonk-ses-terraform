# SES SMTP credentials for Listmonk. SMTP needs an IAM user (it cannot use a role),
# so the user can only send raw e-mail, only from the verified domain, and only
# through this configuration set.
resource "aws_iam_user" "smtp" {
  name = "${var.name}-smtp"
}

data "aws_iam_policy_document" "smtp" {
  statement {
    actions = ["ses:SendRawEmail"]
    resources = [
      aws_sesv2_email_identity.domain.arn,
      aws_sesv2_configuration_set.this.arn,
    ]
    condition {
      test     = "StringLike"
      variable = "ses:FromAddress"
      values   = ["*@${var.domain}"]
    }
  }
}

resource "aws_iam_user_policy" "smtp" {
  user   = aws_iam_user.smtp.name
  policy = data.aws_iam_policy_document.smtp.json
}

# Note: the secret is also kept in Terraform state. Use an encrypted remote backend
# with restricted access, and rotate by tainting this resource.
resource "aws_iam_access_key" "smtp" {
  user = aws_iam_user.smtp.name
}

resource "aws_ssm_parameter" "smtp_username" {
  name   = "${local.ssm_prefix}/ses/smtp-username"
  type   = "SecureString"
  key_id = aws_kms_key.this.arn
  value  = aws_iam_access_key.smtp.id
}

resource "aws_ssm_parameter" "smtp_password" {
  name   = "${local.ssm_prefix}/ses/smtp-password"
  type   = "SecureString"
  key_id = aws_kms_key.this.arn
  value  = aws_iam_access_key.smtp.ses_smtp_password_v4
}
