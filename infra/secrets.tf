locals {
  ssm_prefix = "/${var.name}"
}

resource "random_password" "db" {
  length  = 32
  special = false
}

resource "random_password" "admin" {
  length  = 24
  special = false
}

resource "aws_ssm_parameter" "db_password" {
  name   = "${local.ssm_prefix}/listmonk/db-password"
  type   = "SecureString"
  key_id = aws_kms_key.this.arn
  value  = random_password.db.result
}

resource "aws_ssm_parameter" "admin_password" {
  name   = "${local.ssm_prefix}/listmonk/admin-password"
  type   = "SecureString"
  key_id = aws_kms_key.this.arn
  value  = random_password.admin.result
}

# Filled in by hand after creating the API user in Listmonk (see README).
# Terraform creates the parameter and then leaves its value alone.
resource "aws_ssm_parameter" "api_token" {
  name   = "${local.ssm_prefix}/listmonk/api-token"
  type   = "SecureString"
  key_id = aws_kms_key.this.arn
  value  = "CHANGE_ME"

  lifecycle {
    ignore_changes = [value]
  }
}
