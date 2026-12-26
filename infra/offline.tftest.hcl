mock_provider "aws" {
  mock_data "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com" }
  }
  mock_data "aws_ssm_parameter" {
    defaults = { value = "ami-0123456789abcdef0" }
  }
}
variables {
  account_id        = "123456789012"
  github_repository = "example/dev"
  k3s_version       = "v1.32.1+k3s1"
  k3s_sha256        = { installer = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", binary = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }
  monthly_usd       = 20
  budget_email      = "test@example.com"
}
run "offline" {
  command = plan
  assert {
    condition = (
      jsondecode(aws_ssm_document.k3s.content).properties.portNumber == "6443" &&
      jsondecode(aws_ssm_document.k3s.content).sessionType == "Port" &&
      jsondecode(aws_ssm_document.k3s.content).parameters.portNumber.allowedPattern == "^6443$" &&
      length(aws_iam_role.tunnel) == 2 &&
      alltrue([for env, role in aws_iam_role.tunnel :
        jsondecode(role.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] == "repo:example@165000233/dev@1508360041:environment:${env}"
      ])
    )
    error_message = "Keep SSM limited to K3s and trust only the matching GitHub environment."
  }
  assert {
    condition     = aws_instance.node.ebs_optimized && aws_default_security_group.dev.tags.Name == "opspilot-dev-unused"
    error_message = "Check EBS optimization and default group ownership."
  }
  assert {
    condition     = aws_instance.node.instance_type == "t3a.large" && aws_instance.node.root_block_device[0].encrypted && length(aws_budgets_budget.dev.notification) == 2
    error_message = "Check size, encryption and budget alerts."
  }
}
run "reject_invalid_digest" {
  command = plan
  variables {
    k3s_sha256 = { installer = "bad", binary = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }
  }
  expect_failures = [var.k3s_sha256]
}
