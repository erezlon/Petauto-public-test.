resource "aws_sns_topic" "alarms" {
  name              = "${local.name}-alarms"
  kms_master_key_id = aws_kms_key.data.id
}

resource "aws_sns_topic_subscription" "alarms_email" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

# Any error-level log line from a job (pino level 50+) counts as a failure.
resource "aws_cloudwatch_log_metric_filter" "job_errors" {
  name           = "${local.name}-job-errors"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "{ $.level >= 50 }"
  metric_transformation {
    name      = "ErrorLogs"
    namespace = "PetAuto/${var.environment}"
    value     = "1"
  }
}

locals {
  alarms = {
    api_5xx = {
      namespace  = "AWS/ApplicationELB"
      metric     = "HTTPCode_Target_5XX_Count"
      dimensions = { LoadBalancer = aws_lb.api.arn_suffix }
      threshold  = 10
      statistic  = "Sum"
    }
    unhealthy_targets = {
      namespace  = "AWS/ApplicationELB"
      metric     = "UnHealthyHostCount"
      dimensions = { LoadBalancer = aws_lb.api.arn_suffix, TargetGroup = aws_lb_target_group.api.arn_suffix }
      threshold  = 0
      statistic  = "Maximum"
    }
    error_logs = {
      namespace  = "PetAuto/${var.environment}"
      metric     = "ErrorLogs"
      dimensions = {}
      threshold  = 0
      statistic  = "Sum"
    }
    db_free_storage_low = {
      namespace  = "AWS/RDS"
      metric     = "FreeStorageSpace"
      dimensions = { DBInstanceIdentifier = aws_db_instance.main.identifier }
      threshold  = 5 * 1024 * 1024 * 1024
      statistic  = "Minimum"
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "main" {
  for_each            = local.alarms
  alarm_name          = "${local.name}-${each.key}"
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  statistic           = each.value.statistic
  period              = 300
  evaluation_periods  = 1
  threshold           = each.value.threshold
  comparison_operator = each.key == "db_free_storage_low" ? "LessThanThreshold" : "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}
