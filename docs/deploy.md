# Deploying PetAuto to AWS

Infrastructure is in `infra/terraform` (Terraform ≥ 1.10, AWS provider 6.68, region **il-central-1** for data residency). It passes `terraform validate` and a Checkov security scan (259 checks passed, 0 failed, 21 skipped, each with an inline reason). CI runs all three. **It has not been applied to a real AWS account yet**, so the first apply is the first real test.

## What gets created

- **Network**: a VPC with public subnets (ALB, NAT), private subnets (ECS tasks) and isolated subnets (RDS, Valkey) across 2 AZs. There's a NAT gateway per AZ in prod; VPC endpoints for S3, KMS, Secrets Manager, ECR and Logs; flow logs for rejected traffic. The VPC's default security group allows nothing.
- **Edge**: an ALB with TLS 1.3/1.2 only, HTTP redirected to HTTPS, and access logs. WAF in front of it has three AWS managed rule sets and per-IP rate limits (100 per 5 minutes on `/v1/auth/*`, 3,000 per 5 minutes overall); WAF logging redacts `Authorization` and cookies.
- **Compute**: ECS Fargate running the API with autoscaling and a deployment circuit breaker (automatic rollback). The task's root filesystem is read-only and it runs as a non-root user. Scheduled jobs run through EventBridge Scheduler in Asia/Jerusalem time:
  - privacy requests every 15 minutes;
  - rewards every 10 minutes;
  - memberships daily;
  - maintenance hourly;
  - audit verification daily.
- **Data**:
  - RDS PostgreSQL 16 with TLS enforced, KMS encryption, Multi-AZ and 30-day backups in prod, and deletion protection.
  - Valkey (Redis-compatible) for shared rate limits, with TLS, an auth token and encryption at rest.
  - S3 buckets for files (private, KMS-encrypted, versioned, TLS-only, access-logged), for audit anchors (**Object Lock in compliance mode**, 7 years) and for access logs.
- **Keys and secrets**: separate KMS keys for medical records, data at rest and logs, all rotating. The task may use the records key **only with the app's encryption context**. Secrets Manager holds the database, Redis, JWT, Stripe and Apollo secrets.
- **Malware scanning**: GuardDuty scans every upload. A bucket policy **refuses downloads of any upload not tagged `NO_THREATS_FOUND`**.
- **Mail**: an SES domain identity with DKIM, and a configuration set that suppresses bounces and complaints.
- **Monitoring**: alarms for 5xx responses, unhealthy targets, error-level logs (which is how job failures show up) and low DB storage, sent by e-mail through SNS.

## One-time setup

1. Create an encrypted, versioned S3 bucket for Terraform state, then:
   ```bash
   cd infra/terraform
   terraform init -backend-config="bucket=<state-bucket>" -backend-config="key=petauto/staging.tfstate"
   cp terraform.tfvars.example terraform.tfvars   # fill in
   terraform apply
   ```
   **The state contains generated passwords.** Restrict access to the state bucket accordingly.
2. Fill in the external secrets that `secrets_to_fill` lists (values never go in git or Terraform):
   ```bash
   aws secretsmanager put-secret-value --secret-id petauto-staging/jwt \
     --secret-string '{"private_key":"<PKCS#8 PEM>","public_key":"<SPKI PEM>"}'
   aws secretsmanager put-secret-value --secret-id petauto-staging/stripe \
     --secret-string '{"secret_key":"sk_test_...","webhook_secret":"whsec_..."}'
   ```
   Stripe test keys only, until flags F1 and F2 are cleared (`allow_live_payments = false`).
3. DNS:
   - point `api_domain` at `alb_dns_name`;
   - publish the `ses_dkim_records`;
   - request SES production access (new accounts start in the sandbox).
4. Subscribe the Stripe webhook to `https://<api_domain>/v1/webhooks/payments` for these events: `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `charge.dispute.created`, `account.updated`.
5. Confirm the SNS e-mail subscription for alarms.

## Every deploy

```bash
TAG=$(git rev-parse --short HEAD)
REPO=$(terraform -chdir=infra/terraform output -raw ecr_repository_url)
docker build -t $REPO:$TAG .                                   # API + jobs
docker build --target migrate -t $REPO:$TAG-migrate .          # migrations
docker push $REPO:$TAG && docker push $REPO:$TAG-migrate

terraform -chdir=infra/terraform apply -var image_tag=$TAG     # new task definitions

# Migrate BEFORE the new code serves traffic (migrations are additive):
aws ecs run-task --cluster <ecs_cluster> --launch-type FARGATE \
  --task-definition <migrate_task_definition> \
  --network-configuration "awsvpcConfiguration={subnets=[<private_subnet_ids>],securityGroups=[<ecs_security_group_id>]}"
# wait for exit code 0, then:
aws ecs update-service --cluster <ecs_cluster> --service api --force-new-deployment
```

The migration task connects as the RDS owner and runs:

1. `prisma migrate deploy`;
2. `infra/sql/app-role.sql`, which (re)creates the **least-privilege runtime role** and sets its password from Secrets Manager.

The API **never** holds owner credentials. The runtime role has no UPDATE, DELETE or TRUNCATE on `AuditLog` and `RewardEvent`, no DELETE on `Visit`, and no write access to migration history.

## Secret rotation (runbook)

| Secret            | How                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| RDS owner         | Rotated by RDS (managed master password). Nothing to do.                                                                       |
| App DB password   | `terraform apply -replace=random_password.app_db`, run the migration task (sets the new password), then redeploy the service.  |
| Valkey auth token | `terraform apply -replace=random_password.redis_auth`, then redeploy.                                                          |
| JWT keys          | Put the new pair in the secret and redeploy. Access tokens live 15 minutes, so users re-authenticate with their refresh token. |
| Stripe and Apollo | Roll the key in the vendor dashboard, update the secret, redeploy.                                                             |

## Known limitations

- **Never applied to a real AWS account.** Expect first-apply adjustments, for example GuardDuty Malware Protection availability in `il-central-1`.
- **Hebrew collation**: RDS creates the database with its default collation. For Hebrew-correct sorting, create it with `LOCALE_PROVIDER icu ICU_LOCALE 'he-IL'` before the first migration.
- **Image size**: the API image is about 785 MB, mostly the AWS SDK and Prisma. Slimming is possible later.
- **Region is opt-in**: `il-central-1` must be enabled on the AWS account.
