terraform {
  required_version = ">= 1.5"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.0"
    }
  }

  # Remote state — stored in GCS for team collaboration and CI/CD.
  # PRE-REQUISITE: Create the bucket BEFORE running `terraform init`:
  #   gcloud storage buckets create gs://bankbridge-terraform-state \
  #     --location=us-central1 --uniform-bucket-level-access \
  #     --public-access-prevention
  #   gcloud storage buckets update gs://bankbridge-terraform-state --versioning
  backend "gcs" {
    bucket = "bankbridge-terraform-state"
    prefix = "runtime"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

# --- Networking ---

resource "google_compute_network" "vpc" {
  name                    = "bankbridge-vpc-${var.environment}"
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "subnet" {
  name          = "bankbridge-subnet-${var.environment}"
  ip_cidr_range = "10.0.0.0/24"
  region        = var.region
  network       = google_compute_network.vpc.id

  private_ip_google_access = true
}

# VPC connector for Cloud Run to access Cloud SQL and Memorystore
resource "google_vpc_access_connector" "connector" {
  name          = "bankbridge-vpc-${var.environment}"
  region        = var.region
  ip_cidr_range = "10.8.0.0/28"
  network       = google_compute_network.vpc.name
}

# --- Secret Manager ---

resource "google_secret_manager_secret" "db_password" {
  secret_id = "bankbridge-db-password-${var.environment}"
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "db_password" {
  secret      = google_secret_manager_secret.db_password.id
  secret_data = var.db_password
}

resource "google_secret_manager_secret" "anthropic_key" {
  secret_id = "bankbridge-anthropic-key-${var.environment}"
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "anthropic_key" {
  secret      = google_secret_manager_secret.anthropic_key.id
  secret_data = var.anthropic_api_key
}

resource "google_secret_manager_secret" "api_key" {
  secret_id = "bankbridge-api-key-${var.environment}"
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "api_key" {
  secret      = google_secret_manager_secret.api_key.id
  secret_data = var.bankbridge_api_key
}

# DATABASE_URL — stored in Secret Manager, not as plaintext env var
resource "google_secret_manager_secret" "db_url" {
  secret_id = "bankbridge-db-url-${var.environment}"
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "db_url" {
  secret      = google_secret_manager_secret.db_url.id
  secret_data = "postgresql://bankbridge:${var.db_password}@${google_sql_database_instance.postgres.private_ip_address}:5432/bankbridge"
}
