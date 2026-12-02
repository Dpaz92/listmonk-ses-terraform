data "archive_file" "webhook" {
  type        = "zip"
  source_file = "${path.module}/../app/dist/index.mjs"
  output_path = "${path.module}/build/webhook.zip"
}

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "webhook" {
  name               = "${var.name}-webhook"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_cloudwatch_log_group" "webhook" {
  name              = "/aws/lambda/${var.name}-webhook"
  retention_in_days = var.log_retention_days
}

# Least privilege: write its own logs, read one parameter, use the key only through
# SSM, and send failed events to its own dead-letter queue.
data "aws_iam_policy_document" "webhook" {
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.webhook.arn}:*"]
  }

  statement {
    actions   = ["ssm:GetParameter"]
    resources = [aws_ssm_parameter.api_token.arn]
  }

  statement {
    actions   = ["kms:Decrypt"]
    resources = [aws_kms_key.this.arn]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${var.region}.amazonaws.com"]
    }
  }

  statement {
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.webhook_dlq.arn]
  }
}

resource "aws_iam_role_policy" "webhook" {
  role   = aws_iam_role.webhook.id
  policy = data.aws_iam_policy_document.webhook.json
}

resource "aws_lambda_function" "webhook" {
  function_name    = "${var.name}-webhook"
  role             = aws_iam_role.webhook.arn
  runtime          = "nodejs20.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = data.archive_file.webhook.output_path
  source_code_hash = data.archive_file.webhook.output_base64sha256
  memory_size      = 128
  timeout          = 15

  # A burst of bounces should not overload a small Listmonk instance.
  reserved_concurrent_executions = 2

  environment {
    variables = {
      LISTMONK_URL             = "https://${local.listmonk_fqdn}"
      LISTMONK_API_USER        = var.listmonk_api_user
      LISTMONK_TOKEN_PARAMETER = aws_ssm_parameter.api_token.name
    }
  }

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.webhook.name
  }

  depends_on = [aws_iam_role_policy.webhook]
}

# SNS invokes Lambda asynchronously: Lambda retries twice, then keeps the event here.
resource "aws_sqs_queue" "webhook_dlq" {
  name                      = "${var.name}-webhook-dlq"
  message_retention_seconds = 1209600 # 14 days, the maximum
  sqs_managed_sse_enabled   = true
}

resource "aws_lambda_function_event_invoke_config" "webhook" {
  function_name                = aws_lambda_function.webhook.function_name
  maximum_retry_attempts       = 2
  maximum_event_age_in_seconds = 3600

  destination_config {
    on_failure {
      destination = aws_sqs_queue.webhook_dlq.arn
    }
  }
}

# Anything in the DLQ means bounces are not reaching Listmonk.
resource "aws_cloudwatch_metric_alarm" "webhook_dlq" {
  alarm_name          = "${var.name}-webhook-dlq-not-empty"
  alarm_description   = "SES bounce/complaint events failed to reach Listmonk. Inspect the DLQ and redrive."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.webhook_dlq.name }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
}
