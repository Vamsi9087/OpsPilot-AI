terraform {
  required_version = ">= 1.10, < 2.0"
  backend "s3" {
    region       = "ap-south-1"
    key          = "opspilot/dev/terraform.tfstate"
    encrypt      = true
    use_lockfile = true
  }
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}
