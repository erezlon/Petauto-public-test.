locals {
  image         = "${aws_ecr_repository.api.repository_url}:${var.image_tag}"
  migrate_image = "${aws_ecr_repository.api.repository_url}:${var.image_tag}-migrate"

  # Non-secret configuration (see src/config/env.ts).
  api_environment = [for k, v in {
    NODE_ENV              = "production"
    PORT                  = "3000"
    LOG_LEVEL             = "info"
    TRUST_PROXY           = "1"
    APP_BASE_URL          = var.app_base_url
    CORS_ORIGINS          = join(",", var.cors_origins)
    KMS_MODE              = "aws"
    KMS_KEY_ID            = aws_kms_alias.records.name
    S3_BUCKET             = aws_s3_bucket.files.id
    S3_REGION             = var.region
    AUDIT_ANCHOR_BUCKET   = aws_s3_bucket.audit_anchors.id
    MAIL_PROVIDER         = "ses"
    MAIL_FROM             = "PetAuto <${var.mail_from_address}@${var.mail_from_domain}>"
    SES_CONFIGURATION_SET = aws_sesv2_configuration_set.main.configuration_set_name
    PAYMENTS_PROVIDER     = "stripe"
    ALLOW_LIVE_PAYMENTS   = tostring(var.allow_live_payments)
    GROWTH_APOLLO_ENABLED = tostring(var.enable_growth_apollo)
    ERASURE_RECORDS_MODE  = "retain" # flag F3: pending legal decision
  } : { name = k, value = v }]

  api_secrets = concat(
    [
      { name = "DATABASE_URL", valueFrom = "${aws_secretsmanager_secret.app_db.arn}:url::" },
      { name = "REDIS_URL", valueFrom = "${aws_secretsmanager_secret.redis.arn}:url::" },
      { name = "JWT_PRIVATE_KEY", valueFrom = "${aws_secretsmanager_secret.external["jwt"].arn}:private_key::" },
      { name = "JWT_PUBLIC_KEY", valueFrom = "${aws_secretsmanager_secret.external["jwt"].arn}:public_key::" },
      { name = "STRIPE_SECRET_KEY", valueFrom = "${aws_secretsmanager_secret.external["stripe"].arn}:secret_key::" },
      { name = "STRIPE_WEBHOOK_SECRET", valueFrom = "${aws_secretsmanager_secret.external["stripe"].arn}:webhook_secret::" },
    ],
    var.enable_growth_apollo ? [{ name = "APOLLO_API_KEY", valueFrom = "${aws_secretsmanager_secret.external["apollo"].arn}:api_key::" }] : [],
  )
}

resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enhanced"
  }
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/petauto/${var.environment}/api"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.logs.arn
}

resource "aws_cloudwatch_log_group" "jobs" {
  name              = "/petauto/${var.environment}/jobs"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.logs.arn
}

resource "aws_cloudwatch_log_group" "flow" {
  name              = "/petauto/${var.environment}/vpc-flow"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.logs.arn
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.api_cpu
  memory                   = var.api_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }
  container_definitions = jsonencode([{
    name                   = "api"
    image                  = local.image
    essential              = true
    readonlyRootFilesystem = true
    portMappings           = [{ containerPort = 3000, protocol = "tcp" }]
    environment            = local.api_environment
    secrets                = local.api_secrets
    stopTimeout            = 30 # matches the server's shutdown grace period
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.api.name
        "awslogs-region"        = var.region
        "awslogs-stream-prefix" = "api"
      }
    }
  }])
}

resource "aws_ecs_service" "api" {
  name                              = "api"
  cluster                           = aws_ecs_cluster.main.id
  task_definition                   = aws_ecs_task_definition.api.arn
  desired_count                     = var.api_desired_count
  launch_type                       = "FARGATE"
  health_check_grace_period_seconds = 30
  enable_execute_command            = false
  propagate_tags                    = "SERVICE"

  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.ecs.id]
    assign_public_ip = false
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 3000
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  depends_on = [aws_lb_listener.https]
  lifecycle { ignore_changes = [desired_count] } # owned by autoscaling
}

resource "aws_appautoscaling_target" "api" {
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.api.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.api_desired_count
  max_capacity       = var.api_desired_count * 4
}

resource "aws_appautoscaling_policy" "api_cpu" {
  name               = "${local.name}-cpu"
  service_namespace  = aws_appautoscaling_target.api.service_namespace
  resource_id        = aws_appautoscaling_target.api.resource_id
  scalable_dimension = aws_appautoscaling_target.api.scalable_dimension
  policy_type        = "TargetTrackingScaling"
  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

# One-off migration task, run by the deploy pipeline before updating the
# service:  aws ecs run-task --task-definition <family> ... (see docs/deploy.md)
resource "aws_ecs_task_definition" "migrate" {
  family                   = "${local.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  container_definitions = jsonencode([{
    name      = "migrate"
    image     = local.migrate_image
    essential = true
    environment = [
      { name = "DB_HOST", value = aws_db_instance.main.address },
      { name = "DB_NAME", value = "petauto" },
    ]
    secrets = [
      { name = "MIGRATOR_USERNAME", valueFrom = "${aws_db_instance.main.master_user_secret[0].secret_arn}:username::" },
      { name = "MIGRATOR_PASSWORD", valueFrom = "${aws_db_instance.main.master_user_secret[0].secret_arn}:password::" },
      { name = "APP_DB_PASSWORD", valueFrom = "${aws_secretsmanager_secret.app_db.arn}:password::" },
    ]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.jobs.name
        "awslogs-region"        = var.region
        "awslogs-stream-prefix" = "migrate"
      }
    }
  }])
}
