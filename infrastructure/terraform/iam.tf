# IAM — Dedicated service account for the Cloud Run runtime
# Using a dedicated SA follows least-privilege: the runtime only gets
# the roles it actually needs (Secret Manager accessor, Cloud SQL client).
# The default compute SA gets broad project-level access — don't use it.

resource "google_service_account" "runtime" {
  account_id   = "bankbridge-runtime-${var.environment}"
  display_name = "BankBridge MCP Runtime (${var.environment})"
  description  = "Service account for bankbridge-runtime Cloud Run service"
}

# Cloud SQL Client — allows connecting to Cloud SQL via the proxy / private IP
resource "google_project_iam_member" "runtime_cloudsql_client" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.runtime.email}"
}

# Cloud Trace Agent — allows writing traces to Cloud Trace
resource "google_project_iam_member" "runtime_trace_agent" {
  project = var.project_id
  role    = "roles/cloudtrace.agent"
  member  = "serviceAccount:${google_service_account.runtime.email}"
}

# Cloud Monitoring Metric Writer — allows publishing custom metrics
resource "google_project_iam_member" "runtime_metric_writer" {
  project = var.project_id
  role    = "roles/monitoring.metricWriter"
  member  = "serviceAccount:${google_service_account.runtime.email}"
}

# Cloud Logging Log Writer — allows writing structured logs
resource "google_project_iam_member" "runtime_log_writer" {
  project = var.project_id
  role    = "roles/logging.logWriter"
  member  = "serviceAccount:${google_service_account.runtime.email}"
}

# Workload Identity (GitHub Actions CICD) ─────────────────────────────────────

# GitHub Actions service account — pushes images, deploys Cloud Run revisions
resource "google_service_account" "cicd" {
  account_id   = "bankbridge-cicd-${var.environment}"
  display_name = "BankBridge CICD (${var.environment})"
  description  = "Service account used by GitHub Actions to deploy BankBridge"
}

# Allow CICD to deploy Cloud Run revisions
resource "google_project_iam_member" "cicd_run_developer" {
  project = var.project_id
  role    = "roles/run.developer"
  member  = "serviceAccount:${google_service_account.cicd.email}"
}

# Allow CICD to push images to Artifact Registry
resource "google_project_iam_member" "cicd_artifact_registry_writer" {
  project = var.project_id
  role    = "roles/artifactregistry.writer"
  member  = "serviceAccount:${google_service_account.cicd.email}"
}

# Allow CICD to impersonate the runtime SA when deploying
resource "google_service_account_iam_member" "cicd_act_as_runtime" {
  service_account_id = google_service_account.runtime.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.cicd.email}"
}

# Workload Identity Federation — allows GitHub Actions to authenticate without
# storing a JSON key. Configure via:
#   gcloud iam workload-identity-pools create "github-actions" ...
#   gcloud iam workload-identity-pools providers create-oidc "github" ...
resource "google_service_account_iam_member" "cicd_workload_identity" {
  count              = var.github_repo != "" ? 1 : 0
  service_account_id = google_service_account.cicd.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${var.workload_identity_pool}/attribute.repository/${var.github_repo}"
}

# Outputs for CI/CD configuration
output "cicd_service_account_email" {
  value       = google_service_account.cicd.email
  description = "Set as GCP_SERVICE_ACCOUNT in GitHub Actions secrets"
}

output "runtime_service_account_email" {
  value       = google_service_account.runtime.email
  description = "Service account attached to Cloud Run"
}
