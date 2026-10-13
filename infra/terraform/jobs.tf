# Scheduled jobs run the API image with a different command
# (EventBridge Scheduler → ECS RunTask). Each job is idempotent and safe to
# overlap (rows are claimed with SKIP LOCKED or conditional updates).
locals {
  jobs = {
    privacy     = { schedule = "rate(15 minutes)", script = "dist/src/jobs/run-privacy-requests.js" }
    rewards     = { schedule = "rate(10 minutes)", script = "dist/src/jobs/run-rewards.js" }
    memberships = { schedule = "cron(15 3 * * ? *)", script = "dist/src/jobs/run-memberships.js" }
    maintenance = { schedule = "rate(1 hour)", script = "dist/src/jobs/run-maintenance.js" }
    audit       = { schedule = "cron(45 4 * * ? *)", script = "dist/src/jobs/verify-audit-chain.js" }
  }
}

resource "aws_scheduler_schedule" "job" {
  #checkov:skip=CKV_AWS_297:Schedule inputs hold only a script path, no data or secrets.
  for_each                     = local.jobs
  name                         = "${local.name}-${each.key}"
  schedule_expression          = each.value.schedule
  schedule_expression_timezone = "Asia/Jerusalem"
  flexible_time_window { mode = "OFF" }

  target {
    arn      = aws_ecs_cluster.main.arn
    role_arn = aws_iam_role.scheduler.arn
    ecs_parameters {
      task_definition_arn = aws_ecs_task_definition.api.arn
      launch_type         = "FARGATE"
      network_configuration {
        subnets          = aws_subnet.private[*].id
        security_groups  = [aws_security_group.ecs.id]
        assign_public_ip = false
      }
    }
    input = jsonencode({
      containerOverrides = [{
        name    = "api"
        command = [each.value.script]
      }]
    })
    retry_policy { maximum_retry_attempts = 0 } # the next run picks up anything missed
  }
}
