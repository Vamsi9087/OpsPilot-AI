variable "host_size" {
  type    = string
  default = "t3a.large"
  validation {
    condition     = contains(["t3a.medium", "t3a.large", "t3a.xlarge"], var.host_size)
    error_message = "Select t3a.medium, t3a.large or t3a.xlarge."
  }
}
variable "budget_email" {
  type = string
  validation {
    condition     = can(regex("^[^@ ]+@[^@ ]+[.][^@ ]+$", var.budget_email))
    error_message = "Supply a budget notification address."
  }
}
variable "monthly_usd" {
  type = number
  validation {
    condition     = var.monthly_usd > 0
    error_message = "Enter a positive monthly USD limit."
  }
}
resource "aws_budgets_budget" "dev" {
  name         = local.name
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  dynamic "notification" {
    for_each = { ACTUAL = 80, FORECASTED = 100 }
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      notification_type          = notification.key
      subscriber_email_addresses = [var.budget_email]
    }
  }
}
resource "aws_scheduler_schedule_group" "dev" {
  name = local.name
}
resource "aws_iam_role" "stop" {
  name = "${local.name}-stop"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "scheduler.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = { StringEquals = {
        "aws:SourceAccount" = var.account_id
        "aws:SourceArn"     = aws_scheduler_schedule_group.dev.arn
      } }
    }]
  })
}
resource "aws_iam_role_policy" "stop" {
  role = aws_iam_role.stop.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "ec2:StopInstances", Resource = aws_instance.node.arn }]
  })
}
resource "aws_scheduler_schedule" "stop" {
  depends_on                   = [aws_iam_role_policy.stop]
  name                         = "${local.name}-stop"
  group_name                   = aws_scheduler_schedule_group.dev.name
  schedule_expression          = "cron(0 20 * * ? *)"
  schedule_expression_timezone = "Asia/Kolkata"
  flexible_time_window {
    mode = "OFF"
  }
  target {
    arn      = "arn:aws:scheduler:::aws-sdk:ec2:stopInstances"
    role_arn = aws_iam_role.stop.arn
    input    = jsonencode({ InstanceIds = [aws_instance.node.id] })
    retry_policy {
      maximum_event_age_in_seconds = 900
      maximum_retry_attempts       = 3
    }
  }
}
resource "aws_ecr_lifecycle_policy" "dev" {
  repository = aws_ecr_repository.app.name
  policy = jsonencode({ rules = [{
    rulePriority = 1
    selection    = { tagStatus = "untagged", countType = "sinceImagePushed", countUnit = "days", countNumber = 14 }
    action       = { type = "expire" }
  }] })
}
