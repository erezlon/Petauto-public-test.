variable "environment" {
  description = "Deployment environment name (e.g. staging, prod)."
  type        = string
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,15}$", var.environment))
    error_message = "Lowercase letters, digits and dashes."
  }
}

variable "region" {
  description = "AWS region. Israel (Tel Aviv) keeps personal and medical data in-country (flag F8)."
  type        = string
  default     = "il-central-1"
}

variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "api_domain" {
  description = "Public hostname of the API, e.g. api.petauto.co.il."
  type        = string
}

variable "acm_certificate_arn" {
  description = "ACM certificate (in var.region) for api_domain."
  type        = string
}

variable "app_base_url" {
  description = "Front-end URL used in e-mail links."
  type        = string
}

variable "cors_origins" {
  description = "Browser origins allowed to call the API and upload to S3."
  type        = list(string)
}

variable "mail_from_domain" {
  description = "Domain verified in SES for sending (DKIM records must be added to DNS)."
  type        = string
}

variable "mail_from_address" {
  type    = string
  default = "no-reply"
}

variable "image_tag" {
  description = "Image tag in the ECR repository to deploy (immutable tags, e.g. a git SHA)."
  type        = string
}

variable "api_desired_count" {
  type    = number
  default = 2
}

variable "api_cpu" {
  type    = number
  default = 512
}

variable "api_memory" {
  type    = number
  default = 1024
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "db_allocated_storage_gb" {
  type    = number
  default = 50
}

variable "db_multi_az" {
  description = "Defaults to true in prod."
  type        = bool
  default     = null
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.small"
}

variable "log_retention_days" {
  description = "Logs are PII-redacted; kept a year for incident investigation."
  type        = number
  default     = 365
}

variable "audit_anchor_retention_days" {
  description = "Object Lock (compliance mode) retention for audit chain anchors. 7 years by default; confirm with counsel."
  type        = number
  default     = 2555
}

variable "alarm_email" {
  description = "Where CloudWatch alarms are sent."
  type        = string
}

variable "enable_growth_apollo" {
  description = "Mount the isolated Apollo lead-enrichment module (needs the apollo secret)."
  type        = bool
  default     = false
}

variable "allow_live_payments" {
  description = "Allow live Stripe keys. Keep false until flags F1/F2 are cleared."
  type        = bool
  default     = false
}
