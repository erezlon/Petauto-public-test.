terraform {
  required_version = ">= 1.10"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.68" }
    random = { source = "hashicorp/random", version = "~> 3.9" }
  }
  # State holds generated secrets: keep it in an encrypted, versioned bucket.
  #   terraform init -backend-config="bucket=<state-bucket>" -backend-config="key=petauto/<env>.tfstate"
  backend "s3" {
    region       = "il-central-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project     = "petauto"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}
data "aws_availability_zones" "available" {
  #checkov:skip=CKV_AWS_394:Only the first two AZs (sorted) are used, so new AZs don't change the result.
  state = "available"
}

locals {
  name       = "petauto-${var.environment}"
  account_id = data.aws_caller_identity.current.account_id
  azs        = slice(data.aws_availability_zones.available.names, 0, 2)
  is_prod    = var.environment == "prod"
}
