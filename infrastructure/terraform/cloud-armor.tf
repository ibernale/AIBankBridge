# Cloud Armor WAF — DDoS protection + OWASP rules for BankBridge
# Attached to Cloud Run via serverless NEG + load balancer

resource "google_compute_security_policy" "bankbridge_waf" {
  name        = "bankbridge-waf-${var.environment}"
  description = "WAF policy for BankBridge API — OWASP Core Rule Set + rate limiting"
  project     = var.project_id

  # --- OWASP Core Rule Set (pre-configured WAF rules) ---

  # SQL Injection protection
  rule {
    action   = "deny(403)"
    priority = 1000
    match {
      expr {
        expression = "evaluatePreconfiguredExpr('sqli-v33-stable')"
      }
    }
    description = "Block SQL injection attacks (OWASP CRS)"
  }

  # Cross-Site Scripting (XSS) protection
  rule {
    action   = "deny(403)"
    priority = 1001
    match {
      expr {
        expression = "evaluatePreconfiguredExpr('xss-v33-stable')"
      }
    }
    description = "Block XSS attacks (OWASP CRS)"
  }

  # Local File Inclusion (LFI) protection
  rule {
    action   = "deny(403)"
    priority = 1002
    match {
      expr {
        expression = "evaluatePreconfiguredExpr('lfi-v33-stable')"
      }
    }
    description = "Block local file inclusion attacks"
  }

  # Remote File Inclusion (RFI) protection
  rule {
    action   = "deny(403)"
    priority = 1003
    match {
      expr {
        expression = "evaluatePreconfiguredExpr('rfi-v33-stable')"
      }
    }
    description = "Block remote file inclusion attacks"
  }

  # Protocol attack protection
  rule {
    action   = "deny(403)"
    priority = 1004
    match {
      expr {
        expression = "evaluatePreconfiguredExpr('protocolattack-v33-stable')"
      }
    }
    description = "Block protocol-level attacks"
  }

  # --- Rate limiting ---

  # Throttle per-IP: 1000 requests per minute
  rule {
    action   = "throttle"
    priority = 2000
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      rate_limit_threshold {
        count        = 1000
        interval_sec = 60
      }
      enforce_on_key = "IP"
    }
    description = "Rate limit: 1000 req/min per IP"
  }

  # Stricter rate limit for auth endpoints
  rule {
    action   = "throttle"
    priority = 2001
    match {
      expr {
        expression = "request.path.matches('/api/auth.*') || request.path.matches('/mcp/connectors/register')"
      }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      rate_limit_threshold {
        count        = 20
        interval_sec = 60
      }
      enforce_on_key = "IP"
    }
    description = "Strict rate limit for auth/registration: 20 req/min per IP"
  }

  # --- Default rule: allow all other traffic ---
  rule {
    action   = "allow"
    priority = 2147483647
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    description = "Default: allow"
  }
}
