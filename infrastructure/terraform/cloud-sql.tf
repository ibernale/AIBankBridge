# Cloud SQL PostgreSQL instance

resource "google_sql_database_instance" "postgres" {
  name             = "bankbridge-postgres-${var.environment}"
  database_version = "POSTGRES_16"
  region           = var.region

  settings {
    tier              = var.environment == "prod" ? "db-custom-2-4096" : "db-f1-micro"
    availability_type = var.environment == "prod" ? "REGIONAL" : "ZONAL"
    disk_size         = var.environment == "prod" ? 20 : 10
    disk_type         = "PD_SSD"

    ip_configuration {
      ipv4_enabled    = false
      private_network = google_compute_network.vpc.id
    }

    backup_configuration {
      enabled                        = var.environment == "prod"
      start_time                     = "03:00"
      point_in_time_recovery_enabled = var.environment == "prod"
    }

    database_flags {
      name  = "log_min_duration_statement"
      value = "1000" # Log queries > 1s
    }
  }

  deletion_protection = var.environment == "prod"
}

resource "google_sql_database" "bankbridge" {
  name     = "bankbridge"
  instance = google_sql_database_instance.postgres.name
}

resource "google_sql_user" "bankbridge" {
  name     = "bankbridge"
  instance = google_sql_database_instance.postgres.name
  password = var.db_password
}
