output "alb_dns_name" {
  description = "Point api_domain (CNAME/alias) here."
  value       = aws_lb.api.dns_name
}

output "ecr_repository_url" {
  value = aws_ecr_repository.api.repository_url
}

output "ecs_cluster" {
  value = aws_ecs_cluster.main.name
}

output "migrate_task_definition" {
  value = aws_ecs_task_definition.migrate.family
}

output "private_subnet_ids" {
  value = aws_subnet.private[*].id
}

output "ecs_security_group_id" {
  value = aws_security_group.ecs.id
}

output "secrets_to_fill" {
  description = "Set these values out of band before the first deploy."
  value       = { for k, s in aws_secretsmanager_secret.external : k => s.name }
}

output "ses_dkim_records" {
  description = "CNAME records to publish for SES DKIM."
  value       = [for t in aws_sesv2_email_identity.domain.dkim_signing_attributes[0].tokens : "${t}._domainkey.${var.mail_from_domain} CNAME ${t}.dkim.amazonses.com"]
}
