variable "project_id" {
  description = "GCP project ID"
  type        = string
}

variable "region" {
  description = "GCP region for Cloud Run, Cloud SQL, and Memorystore"
  type        = string
  default     = "us-central1"
}

variable "environment" {
  description = "Environment name — controls resource sizing and HA settings"
  type        = string
  default     = "dev"

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment must be one of: dev, staging, prod"
  }
}

# --- Secrets (sensitive) ---

variable "db_password" {
  description = "PostgreSQL password for the 'bankbridge' user"
  type        = string
  sensitive   = true
}

variable "anthropic_api_key" {
  description = "Anthropic API key for Claude LLM calls"
  type        = string
  sensitive   = true
}

variable "bankbridge_api_key" {
  description = "BankBridge API key used to authenticate incoming MCP requests"
  type        = string
  sensitive   = true
}

# --- Load Balancer / TLS ---

variable "domain" {
  description = <<-EOT
    Public domain for the HTTPS load balancer and Google-managed SSL certificate.
    Example: "api.bankbridge.example.com"
    Leave empty ("") to skip LB resource creation (dev / direct Cloud Run access).
  EOT
  type    = string
  default = ""
}

# --- Workload Identity (GitHub Actions CI/CD) ---

variable "workload_identity_pool" {
  description = <<-EOT
    Full resource name of the Workload Identity Pool used by GitHub Actions.
    Example: "projects/123456/locations/global/workloadIdentityPools/github-actions"
    Leave empty to skip the Workload Identity binding on the CICD service account.
  EOT
  type    = string
  default = ""
}

variable "github_repo" {
  description = <<-EOT
    GitHub repository in "owner/repo" format, used to scope the Workload Identity
    Federation binding so only this repo can impersonate the CICD service account.
    Example: "my-org/bankbridge"
    Leave empty to skip the binding.
  EOT
  type    = string
  default = ""
}
