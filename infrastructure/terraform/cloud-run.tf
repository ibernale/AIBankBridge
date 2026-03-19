# Cloud Run service for BankBridge MCP Runtime

resource "google_artifact_registry_repository" "repo" {
  location      = var.region
  repository_id = "bankbridge-${var.environment}"
  format        = "DOCKER"
}

resource "google_cloud_run_v2_service" "runtime" {
  name     = "bankbridge-runtime-${var.environment}"
  location = var.region

  # Ingress: via load balancer only (required for Cloud Armor WAF to apply)
  # Traffic not going through the LB is blocked at the Cloud Run level.
  ingress = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"

  template {
    # Attach the dedicated runtime service account (not the default compute SA)
    service_account = google_service_account.runtime.email

    scaling {
      min_instance_count = var.environment == "prod" ? 2 : 0
      max_instance_count = var.environment == "prod" ? 10 : 3
    }

    vpc_access {
      connector = google_vpc_access_connector.connector.id
      egress    = "PRIVATE_RANGES_ONLY"
    }

    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.repository_id}/runtime:latest"

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }

      env {
        name  = "PORT"
        value = "8080"
      }

      env {
        name  = "LOG_LEVEL"
        value = var.environment == "prod" ? "info" : "debug"
      }

      env {
        name  = "NODE_ENV"
        value = var.environment == "prod" ? "production" : "development"
      }

      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.db_url.secret_id
            version = "latest"
          }
        }
      }

      # REDIS_URL expected by ioredis (redis://<host>:<port>)
      # REDIS_HOST and REDIS_PORT are also set for compatibility with other libs.
      env {
        name  = "REDIS_URL"
        value = "redis://${google_redis_instance.redis.host}:${google_redis_instance.redis.port}"
      }

      env {
        name  = "REDIS_HOST"
        value = google_redis_instance.redis.host
      }

      env {
        name  = "REDIS_PORT"
        value = tostring(google_redis_instance.redis.port)
      }

      env {
        name = "ANTHROPIC_API_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.anthropic_key.secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "BANKBRIDGE_API_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.api_key.secret_id
            version = "latest"
          }
        }
      }

      startup_probe {
        http_get {
          path = "/health"
        }
        initial_delay_seconds = 5
        period_seconds        = 5
        failure_threshold     = 3
      }

      liveness_probe {
        http_get {
          path = "/health"
        }
        period_seconds = 15
      }
    }

    timeout = "300s" # 5 min for LLM-heavy operations
  }

  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = 100
  }

  # Depend on IAM bindings so the SA roles are in place before Cloud Run starts
  depends_on = [
    google_secret_manager_secret_iam_member.runtime_anthropic,
    google_secret_manager_secret_iam_member.runtime_api_key,
    google_secret_manager_secret_iam_member.runtime_db_url,
  ]
}

# IAM: Allow the load balancer + authenticated callers to invoke Cloud Run.
# The LB sends traffic via the serverless NEG (no allUsers needed).
# The CICD SA needs invoker to run smoke tests in deploy.yml.
resource "google_cloud_run_v2_service_iam_member" "cicd_invoker" {
  project  = var.project_id
  location = google_cloud_run_v2_service.runtime.location
  name     = google_cloud_run_v2_service.runtime.name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.cicd.email}"
}

# Grant the dedicated runtime SA access to its secrets
resource "google_secret_manager_secret_iam_member" "runtime_anthropic" {
  secret_id = google_secret_manager_secret.anthropic_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime.email}"
}

resource "google_secret_manager_secret_iam_member" "runtime_api_key" {
  secret_id = google_secret_manager_secret.api_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime.email}"
}

resource "google_secret_manager_secret_iam_member" "runtime_db_url" {
  secret_id = google_secret_manager_secret.db_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime.email}"
}

# Output
output "runtime_url" {
  value       = google_cloud_run_v2_service.runtime.uri
  description = "Direct Cloud Run URL (use the LB URL in production)"
}
