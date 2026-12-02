output "listmonk_url" {
  value = "https://${local.listmonk_fqdn}"
}

output "listmonk_instance_id" {
  description = "Connect with: aws ssm start-session --target <id>"
  value       = aws_instance.listmonk.id
}

output "admin_password_parameter" {
  description = "SSM parameter holding the Listmonk admin password (user: admin)."
  value       = aws_ssm_parameter.admin_password.name
}

output "api_token_parameter" {
  description = "Put the Listmonk API token here after creating the API user."
  value       = aws_ssm_parameter.api_token.name
}

output "smtp" {
  description = "SMTP settings for Listmonk > Settings > SMTP. Credentials are in SSM."
  value = {
    host               = "email-smtp.${var.region}.amazonaws.com"
    port               = 587
    tls                = "STARTTLS"
    username_parameter = aws_ssm_parameter.smtp_username.name
    password_parameter = aws_ssm_parameter.smtp_password.name
    configuration_set  = aws_sesv2_configuration_set.this.configuration_set_name
  }
}

output "webhook_function_name" {
  value = aws_lambda_function.webhook.function_name
}

output "webhook_dlq_url" {
  value = aws_sqs_queue.webhook_dlq.url
}

output "github_deploy_role_arn" {
  value = try(aws_iam_role.github_deploy[0].arn, null)
}
