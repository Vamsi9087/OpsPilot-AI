variable "github_repository" {
  type = string
  validation {
    condition     = can(regex("^[A-Za-z0-9-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "Use the exact GitHub owner/repository."
  }
}
variable "account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id))
    error_message = "Supply a 12-digit AWS account ID."
  }
}
variable "k3s_sha256" {
  type = object({ installer = string, binary = string })
  validation {
    condition     = alltrue([for digest in var.k3s_sha256 : can(regex("^[a-f0-9]{64}$", digest))])
    error_message = "Supply reviewed lowercase SHA-256 digests for install.sh and the amd64 binary."
  }
}
variable "k3s_version" {
  type = string
  validation {
    condition     = can(regex("^v1[.][0-9]+[.][0-9]+[+]k3s[0-9]+$", var.k3s_version))
    error_message = "Pin a K3s release tag."
  }
}
locals {
  name   = "opspilot-dev"
  issuer = "token.actions.githubusercontent.com"
}
provider "aws" {
  region              = "ap-south-1"
  allowed_account_ids = [var.account_id]
  default_tags {
    tags = { Project = "OpsPilot", Environment = "dev", ManagedBy = "Terraform", Owner = var.github_repository }
  }
}
resource "aws_vpc" "dev" {
  cidr_block           = "10.81.0.0/16"
  enable_dns_hostnames = true
  tags                 = { Name = local.name }
}
resource "aws_default_security_group" "dev" {
  vpc_id = aws_vpc.dev.id
  tags   = { Name = "opspilot-dev-unused" }
}
resource "aws_subnet" "dev" {
  vpc_id     = aws_vpc.dev.id
  cidr_block = "10.81.1.0/24"
}
resource "aws_internet_gateway" "dev" {
  vpc_id = aws_vpc.dev.id
}
resource "aws_route_table" "dev" {
  vpc_id = aws_vpc.dev.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.dev.id
  }
}
resource "aws_route_table_association" "dev" {
  subnet_id      = aws_subnet.dev.id
  route_table_id = aws_route_table.dev.id
}
resource "aws_security_group" "node" {
  description = "OpsPilot dev node with no inbound access"
  vpc_id      = aws_vpc.dev.id
  egress {
    description = "HTTPS for bootstrap, registry pulls, SSM and CloudWatch"
    protocol    = "tcp"
    from_port   = 443
    to_port     = 443
    cidr_blocks = ["0.0.0.0/0"]
  }
}
resource "aws_ecr_repository" "app" {
  name                 = local.name
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}
resource "aws_cloudwatch_log_group" "bootstrap" {
  name              = "/opspilot/dev/bootstrap"
  retention_in_days = 365
}
data "aws_iam_openid_connect_provider" "github" {
  url = "https://${local.issuer}"
}
resource "aws_iam_role" "publisher" {
  name = "${local.name}-publisher"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = data.aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = { StringEquals = {
        "${local.issuer}:aud" = "sts.amazonaws.com"
        "${local.issuer}:sub" = "repo:${var.github_repository}:environment:dev-publish"
      } }
    }]
  })
}
resource "aws_iam_role" "node" {
  name = "${local.name}-node"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}
resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.node.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}
locals {
  token = { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" }
  pull  = ["ecr:BatchCheckLayerAvailability", "ecr:GetDownloadUrlForLayer", "ecr:BatchGetImage"]
}
resource "aws_iam_role_policy" "publish" {
  role = aws_iam_role.publisher.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [local.token, {
      Effect   = "Allow"
      Resource = aws_ecr_repository.app.arn
      Action   = concat(local.pull, ["ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload", "ecr:PutImage"])
    }]
  })
}
resource "aws_iam_role_policy" "node" {
  role = aws_iam_role.node.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [local.token, {
      Effect   = "Allow"
      Resource = aws_ecr_repository.app.arn
      Action   = local.pull
      }, {
      Effect   = "Allow"
      Resource = "${aws_cloudwatch_log_group.bootstrap.arn}:*"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogStreams"]
    }]
  })
}
resource "aws_iam_instance_profile" "node" {
  role = aws_iam_role.node.name
}
data "aws_ssm_parameter" "linux" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}
resource "aws_instance" "node" {
  depends_on                  = [aws_route_table_association.dev, aws_iam_role_policy_attachment.ssm, aws_iam_role_policy.node]
  ami                         = data.aws_ssm_parameter.linux.value
  instance_type               = var.host_size
  ebs_optimized               = true
  subnet_id                   = aws_subnet.dev.id
  associate_public_ip_address = true
  vpc_security_group_ids      = [aws_security_group.node.id]
  iam_instance_profile        = aws_iam_instance_profile.node.name
  tags                        = { Name = local.name }
  credit_specification {
    cpu_credits = "standard"
  }
  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }
  root_block_device {
    tags                  = { Name = local.name, Project = "OpsPilot", Environment = "dev", ManagedBy = "Terraform", Owner = var.github_repository }
    delete_on_termination = true
    encrypted             = true
    volume_type           = "gp3"
    volume_size           = 50
  }
  user_data_replace_on_change = true
  user_data                   = <<-BOOT
    #!/bin/bash
    set -euo pipefail
    systemctl enable --now amazon-ssm-agent
    dnf install -y amazon-cloudwatch-agent
    cat >/etc/cw.json <<'JSON'
    {"logs":{"logs_collected":{"files":{"collect_list":[{"file_path":"/var/log/cloud-init-output.log","log_group_name":"${aws_cloudwatch_log_group.bootstrap.name}","log_stream_name":"{instance_id}"}]}}}}
    JSON
    /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s -c file:/etc/cw.json
    umask 077
    work=$(mktemp -d /run/opspilot.XXXXXXXX)
    trap 'rm -f "$work/install.sh" "$work/k3s"; rmdir "$work"' EXIT
    fetch() {
      curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 10 --max-time 300 "$1" -o "$work/$2"
      printf '%s  %s\n' "$3" "$work/$2" | sha256sum --check --strict -
    }
    fetch 'https://raw.githubusercontent.com/k3s-io/k3s/${var.k3s_version}/install.sh' install.sh '${var.k3s_sha256.installer}'
    fetch 'https://github.com/k3s-io/k3s/releases/download/${var.k3s_version}/k3s' k3s '${var.k3s_sha256.binary}'
    install -D -m 0755 "$work/k3s" /usr/local/bin/k3s
    umask 022
    INSTALL_K3S_SKIP_DOWNLOAD=true sh "$work/install.sh" server --write-kubeconfig-mode 600 --disable traefik --disable servicelb --secrets-encryption
    cat >/etc/systemd/system/opspilot-dashboard.service <<'UNIT'
    [Unit]
    Description=OpsPilot private dashboard bridge for SSM
    After=k3s.service
    Requires=k3s.service
    [Service]
    ExecStart=/usr/local/bin/k3s kubectl -n opspilot-dev port-forward --address=127.0.0.1 service/opspilot-dashboard 3000:3000
    Restart=always
    RestartSec=30
    NoNewPrivileges=true
    PrivateTmp=true
    ProtectSystem=strict
    Environment=HOME=/tmp
    [Install]
    WantedBy=multi-user.target
    UNIT
    systemctl daemon-reload
    systemctl enable --now opspilot-dashboard.service
  BOOT
}
output "instance_id" {
  value = aws_instance.node.id
}
output "repository_url" {
  value = aws_ecr_repository.app.repository_url
}
output "publisher_role" {
  value = aws_iam_role.publisher.arn
}
