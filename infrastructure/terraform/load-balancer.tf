# Global HTTPS Load Balancer + Cloud Armor for BankBridge
#
# Architecture:
#   Client → Global Forwarding Rule (HTTPS :443)
#          → Target HTTPS Proxy (SSL termination)
#          → URL Map
#          → Backend Service  ← Cloud Armor WAF policy attached here
#          → Serverless NEG (points to Cloud Run)
#          → Cloud Run (ingress=INTERNAL_LOAD_BALANCER)
#
# Cloud Armor rules defined in cloud-armor.tf are applied at the Backend Service
# level, so all traffic that reaches Cloud Run has already been filtered.
#
# CONDITIONAL: Resources are only created when var.domain is set.
# For local dev, leave domain="" to skip the LB and access Cloud Run directly.

locals {
  create_lb = var.domain != ""
}

# --- Serverless NEG (routes LB traffic to Cloud Run) ---

resource "google_compute_region_network_endpoint_group" "serverless_neg" {
  count                 = local.create_lb ? 1 : 0
  name                  = "bankbridge-neg-${var.environment}"
  network_endpoint_type = "SERVERLESS"
  region                = var.region

  cloud_run {
    service = google_cloud_run_v2_service.runtime.name
  }
}

# --- Backend Service (Cloud Armor attached here) ---

resource "google_compute_backend_service" "api" {
  count       = local.create_lb ? 1 : 0
  name        = "bankbridge-backend-${var.environment}"
  protocol    = "HTTPS"
  port_name   = "https"
  timeout_sec = 300 # match Cloud Run timeout

  backend {
    group = google_compute_region_network_endpoint_group.serverless_neg[0].id
  }

  # Attach the Cloud Armor WAF policy defined in cloud-armor.tf
  security_policy = google_compute_security_policy.bankbridge_waf.id

  # Enable Cloud CDN for static-ish responses (optional — adjust per endpoint)
  enable_cdn = false

  log_config {
    enable      = true
    sample_rate = 1.0
  }
}

# --- URL Map (simple: all traffic → api backend) ---

resource "google_compute_url_map" "api" {
  count           = local.create_lb ? 1 : 0
  name            = "bankbridge-urlmap-${var.environment}"
  default_service = google_compute_backend_service.api[0].id

  # Redirect HTTP → HTTPS (handled via separate http proxy below)
}

# --- Managed SSL Certificate ---

resource "google_compute_managed_ssl_certificate" "api" {
  count = local.create_lb ? 1 : 0
  name  = "bankbridge-cert-${var.environment}"

  managed {
    domains = [var.domain]
  }
}

# --- Target HTTPS Proxy (SSL termination) ---

resource "google_compute_target_https_proxy" "api" {
  count   = local.create_lb ? 1 : 0
  name    = "bankbridge-https-proxy-${var.environment}"
  url_map = google_compute_url_map.api[0].id

  ssl_certificates = [
    google_compute_managed_ssl_certificate.api[0].id,
  ]
}

# --- Global Forwarding Rule (public entry point) ---

resource "google_compute_global_forwarding_rule" "https" {
  count                 = local.create_lb ? 1 : 0
  name                  = "bankbridge-https-${var.environment}"
  target                = google_compute_target_https_proxy.api[0].id
  port_range            = "443"
  ip_protocol           = "TCP"
  load_balancing_scheme = "EXTERNAL_MANAGED"

  # Reserve a static IP to attach to DNS
  ip_address = google_compute_global_address.lb_ip[0].address
}

# --- HTTP → HTTPS redirect ---

resource "google_compute_url_map" "redirect" {
  count = local.create_lb ? 1 : 0
  name  = "bankbridge-http-redirect-${var.environment}"

  default_url_redirect {
    redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    https_redirect         = true
    strip_query            = false
  }
}

resource "google_compute_target_http_proxy" "redirect" {
  count   = local.create_lb ? 1 : 0
  name    = "bankbridge-http-redirect-proxy-${var.environment}"
  url_map = google_compute_url_map.redirect[0].id
}

resource "google_compute_global_forwarding_rule" "http_redirect" {
  count                 = local.create_lb ? 1 : 0
  name                  = "bankbridge-http-redirect-${var.environment}"
  target                = google_compute_target_http_proxy.redirect[0].id
  port_range            = "80"
  ip_protocol           = "TCP"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.lb_ip[0].address
}

# --- Static public IP (set this A record in your DNS provider) ---

resource "google_compute_global_address" "lb_ip" {
  count        = local.create_lb ? 1 : 0
  name         = "bankbridge-lb-ip-${var.environment}"
  address_type = "EXTERNAL"
  ip_version   = "IPV4"
}

# --- Outputs ---

output "load_balancer_ip" {
  value       = local.create_lb ? google_compute_global_address.lb_ip[0].address : null
  description = "Set this as an A record for var.domain in your DNS provider"
}

output "load_balancer_url" {
  value       = local.create_lb ? "https://${var.domain}" : null
  description = "Public HTTPS URL (available after DNS propagation and cert provisioning)"
}
