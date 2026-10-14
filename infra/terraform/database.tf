# ── PostgreSQL 16 + PostGIS (RDS) ───────────────────────────────────────────
resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.isolated[*].id
}

resource "aws_db_parameter_group" "pg16" {
  name   = "${local.name}-pg16"
  family = "postgres16"
  parameter {
    name  = "rds.force_ssl" # TLS only; the app verifies the server (sslmode=verify-full)
    value = "1"
  }
  parameter {
    name  = "log_min_duration_statement"
    value = "1000"
  }
}

resource "aws_db_instance" "main" {
  identifier            = local.name
  engine                = "postgres"
  engine_version        = "16"
  instance_class        = var.db_instance_class
  allocated_storage     = var.db_allocated_storage_gb
  max_allocated_storage = var.db_allocated_storage_gb * 4
  storage_type          = "gp3"
  storage_encrypted     = true
  kms_key_id            = aws_kms_key.data.arn
  db_name               = "petauto"
  username              = "petauto_owner" # migrations only; the app uses petauto_app
  # The master password lives in Secrets Manager, managed and rotated by RDS.
  manage_master_user_password   = true
  master_user_secret_kms_key_id = aws_kms_key.data.arn

  multi_az                        = coalesce(var.db_multi_az, local.is_prod)
  db_subnet_group_name            = aws_db_subnet_group.main.name
  vpc_security_group_ids          = [aws_security_group.db.id]
  parameter_group_name            = aws_db_parameter_group.pg16.name
  publicly_accessible             = false
  backup_retention_period         = local.is_prod ? 30 : 7
  copy_tags_to_snapshot           = true
  deletion_protection             = local.is_prod
  skip_final_snapshot             = !local.is_prod
  final_snapshot_identifier       = local.is_prod ? "${local.name}-final" : null
  performance_insights_enabled    = true
  performance_insights_kms_key_id = aws_kms_key.data.arn
  auto_minor_version_upgrade      = true
  enabled_cloudwatch_logs_exports = ["postgresql"]
  # Passwords from Secrets Manager today; IAM auth is enabled for future use.
  iam_database_authentication_enabled = true
  monitoring_interval                 = 60
  monitoring_role_arn                 = aws_iam_role.rds_monitoring.arn
}

# The runtime role's password: generated here, stored in Secrets Manager,
# set on the role by the migration task (scripts/migrate.mjs).
resource "random_password" "app_db" {
  length  = 40
  special = false
}

resource "aws_secretsmanager_secret" "app_db" {
  #checkov:skip=CKV2_AWS_57:Rotated by re-running Terraform + the migration task (sets the role password); see docs/deploy.md.
  name       = "${local.name}/app-db"
  kms_key_id = aws_kms_key.data.arn
}

resource "aws_secretsmanager_secret_version" "app_db" {
  secret_id = aws_secretsmanager_secret.app_db.id
  secret_string = jsonencode({
    username = "petauto_app"
    password = random_password.app_db.result
    url      = "postgresql://petauto_app:${random_password.app_db.result}@${aws_db_instance.main.address}:5432/petauto?sslmode=verify-full"
  })
}

# ── Valkey (Redis-compatible): shared rate-limit counters ────────────────────
resource "aws_elasticache_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.isolated[*].id
}

resource "random_password" "redis_auth" {
  length  = 48
  special = false
}

resource "aws_elasticache_replication_group" "main" {
  #checkov:skip=CKV2_AWS_50:Multi-AZ failover is enabled in prod (local.is_prod); single node elsewhere to save cost.
  replication_group_id       = local.name
  description                = "PetAuto shared rate limits"
  engine                     = "valkey"
  engine_version             = "8.0"
  node_type                  = var.redis_node_type
  num_cache_clusters         = local.is_prod ? 2 : 1
  automatic_failover_enabled = local.is_prod
  multi_az_enabled           = local.is_prod
  subnet_group_name          = aws_elasticache_subnet_group.main.name
  security_group_ids         = [aws_security_group.redis.id]
  at_rest_encryption_enabled = true
  kms_key_id                 = aws_kms_key.data.arn
  transit_encryption_enabled = true
  auth_token                 = random_password.redis_auth.result
  port                       = 6379
}

resource "aws_secretsmanager_secret" "redis" {
  #checkov:skip=CKV2_AWS_57:Rotated with the ElastiCache auth token via Terraform; see docs/deploy.md.
  name       = "${local.name}/redis"
  kms_key_id = aws_kms_key.data.arn
}

resource "aws_secretsmanager_secret_version" "redis" {
  secret_id = aws_secretsmanager_secret.redis.id
  secret_string = jsonencode({
    url = "rediss://:${random_password.redis_auth.result}@${aws_elasticache_replication_group.main.primary_endpoint_address}:6379"
  })
}

# ── Secrets whose values are set out of band (never in Terraform or git) ────
#   aws secretsmanager put-secret-value --secret-id petauto-<env>/jwt --secret-string '{"private_key":"...","public_key":"..."}'
resource "aws_secretsmanager_secret" "external" {
  #checkov:skip=CKV2_AWS_57:Third-party keys (Stripe, Apollo) and JWT signing keys are rotated by runbook, not Lambda; see docs/deploy.md.
  for_each   = toset(["jwt", "stripe", "apollo"])
  name       = "${local.name}/${each.key}"
  kms_key_id = aws_kms_key.data.arn
}

# ── Container registry ──────────────────────────────────────────────────────
resource "aws_ecr_repository" "api" {
  name                 = local.name
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration {
    encryption_type = "KMS"
    kms_key         = aws_kms_key.data.arn
  }
}

resource "aws_ecr_lifecycle_policy" "api" {
  repository = aws_ecr_repository.api.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 50 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 50 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_iam_role" "rds_monitoring" {
  name = "${local.name}-rds-monitoring"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "monitoring.rds.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy_attachment" "rds_monitoring" {
  role       = aws_iam_role.rds_monitoring.name
  policy_arn = "arn:${data.aws_partition.current.partition}:iam::aws:policy/service-role/AmazonRDSEnhancedMonitoringRole"
}
