# Separate customer-managed keys per purpose, all with automatic rotation.

# Account administers the key; use is granted through IAM policies
# (e.g. the task role's encryption-context-bound grant in iam.tf).
locals {
  account_key_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "AccountAdministersAndDelegatesToIam"
      Effect    = "Allow"
      Principal = { AWS = "arn:${data.aws_partition.current.partition}:iam::${local.account_id}:root" }
      Action    = "kms:*"
      Resource  = "*"
    }]
  })
}

# Wraps the per-pet data keys for medical records. The task role may only use
# it with the app's encryption context (see iam.tf).
resource "aws_kms_key" "records" {
  description             = "${local.name}: medical-record data keys (envelope encryption)"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = local.account_key_policy
}

resource "aws_kms_alias" "records" {
  name          = "alias/${local.name}-records"
  target_key_id = aws_kms_key.records.key_id
}

# Storage at rest: S3, RDS, ElastiCache, Secrets Manager, ECR, SNS.
resource "aws_kms_key" "data" {
  description             = "${local.name}: data at rest"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = local.account_key_policy
}

resource "aws_kms_alias" "data" {
  name          = "alias/${local.name}-data"
  target_key_id = aws_kms_key.data.key_id
}

# CloudWatch Logs needs an explicit grant in the key policy.
resource "aws_kms_key" "logs" {
  description             = "${local.name}: CloudWatch Logs"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AccountAdmin"
        Effect    = "Allow"
        Principal = { AWS = "arn:${data.aws_partition.current.partition}:iam::${local.account_id}:root" }
        Action    = "kms:*"
        Resource  = "*"
      },
      {
        Sid       = "CloudWatchLogs"
        Effect    = "Allow"
        Principal = { Service = "logs.${var.region}.amazonaws.com" }
        Action    = ["kms:Encrypt*", "kms:Decrypt*", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:Describe*"]
        Resource  = "*"
        Condition = {
          ArnLike = { "kms:EncryptionContext:aws:logs:arn" = "arn:${data.aws_partition.current.partition}:logs:${var.region}:${local.account_id}:log-group:*" }
        }
      },
    ]
  })
}
