variable "name" {
  description = "Prefix for every resource."
  type        = string
  default     = "listmonk-ses"
}

variable "region" {
  description = "AWS region for SES and everything else. SES must be available there."
  type        = string
  default     = "eu-west-1"
}

variable "domain" {
  description = "Sending domain, e.g. example.com. Must be a hosted zone in Route 53."
  type        = string
}

variable "route53_zone_id" {
  description = "Route 53 hosted zone that serves var.domain."
  type        = string
}

variable "mail_from_subdomain" {
  description = "Subdomain used as custom MAIL FROM (envelope sender), so SPF aligns with the domain."
  type        = string
  default     = "bounce"
}

variable "manage_dmarc_record" {
  description = "Create the _dmarc TXT record. Set to false if the domain already has one."
  type        = bool
  default     = true
}

variable "dmarc_policy" {
  description = "DMARC policy: start with none, move to quarantine/reject once reports look clean."
  type        = string
  default     = "quarantine"

  validation {
    condition     = contains(["none", "quarantine", "reject"], var.dmarc_policy)
    error_message = "dmarc_policy must be none, quarantine or reject."
  }
}

variable "dmarc_report_email" {
  description = "Optional address for DMARC aggregate reports (rua). Empty means no reports."
  type        = string
  default     = ""
}

variable "listmonk_subdomain" {
  description = "Listmonk is served at https://<listmonk_subdomain>.<domain>."
  type        = string
  default     = "lists"
}

variable "listmonk_version" {
  description = "Listmonk Docker image tag."
  type        = string
  default     = "v4.1.0"
}

variable "instance_type" {
  description = "EC2 instance type for Listmonk (arm64)."
  type        = string
  default     = "t4g.small"
}

variable "acme_email" {
  description = "Contact e-mail for Let's Encrypt certificates (used by Caddy)."
  type        = string
}

variable "vpc_cidr" {
  type    = string
  default = "10.30.0.0/16"
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "snapshot_retention_days" {
  description = "Daily EBS snapshots of the Listmonk volume are kept this many days."
  type        = number
  default     = 14
}

variable "github_repository" {
  description = "owner/repo allowed to deploy the webhook code via OIDC. Empty disables it."
  type        = string
  default     = ""
}

variable "listmonk_api_user" {
  description = "Name of the Listmonk API user the webhook authenticates as (created in Listmonk > Users)."
  type        = string
  default     = "ses-webhook"
}
