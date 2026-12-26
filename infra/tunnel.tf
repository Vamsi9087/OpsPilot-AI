# Only the local K3s API. No shell, arbitrary ports or remote hosts.
resource "aws_ssm_document" "k3s" {
  name            = "${local.name}-k3s"
  document_type   = "Session"
  document_format = "JSON"
  content = jsonencode({
    schemaVersion = "1.0"
    sessionType   = "Port"
    parameters = {
      localPortNumber = { type = "String", allowedPattern = "^6443$" }
      portNumber      = { type = "String", allowedPattern = "^6443$" }
    }
    properties = {
      portNumber      = "6443"
      localPortNumber = "{{ localPortNumber }}"
      type            = "LocalPortForwarding"
    }
  })
}

resource "aws_iam_role" "tunnel" {
  for_each = toset(["dev-setup", "dev-health"])
  name     = "${local.name}-${trimprefix(each.key, "dev-")}-tunnel"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = data.aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = { StringEquals = {
        "${local.issuer}:aud" = "sts.amazonaws.com"
        "${local.issuer}:sub" = "repo:${replace(var.github_repository, "/", "@165000233/")}@1508360041:environment:${each.key}"
      } }
    }]
  })
}

resource "aws_iam_role_policy" "tunnel" {
  for_each = aws_iam_role.tunnel
  role     = each.value.id
  name     = "PrivateK3sPort"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Action    = "ssm:StartSession"
        Resource  = aws_instance.node.arn
        Condition = { BoolIfExists = { "ssm:SessionDocumentAccessCheck" = "true" } }
      },
      {
        Effect   = "Allow"
        Action   = "ssm:StartSession"
        Resource = aws_ssm_document.k3s.arn
      },
      {
        Effect   = "Allow"
        Action   = ["ssmmessages:OpenDataChannel", "ssm:TerminateSession"]
        Resource = "arn:aws:ssm:ap-south-1:${var.account_id}:session/$${aws:userid}-*"
      }
    ]
  })
}

output "tunnel_roles" {
  value = { for env, role in aws_iam_role.tunnel : env => role.arn }
}
