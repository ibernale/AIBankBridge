# Runbook: High Error Rate Alert

**Alert condition:** Error rate exceeds 1% over 5-minute window
**Severity:** P1

## Quick Diagnosis

```bash
# 1. Check Cloud Run error logs (last 10 min)
gcloud logging read "resource.type=cloud_run_revision AND severity>=ERROR AND timestamp>=\"$(date -u -d '10 minutes ago' +%Y-%m-%dT%H:%M:%SZ)\"" --limit=50

# 2. Check per-tool/bank error distribution
curl -s http://localhost:4000/mcp/metrics | jq '.tools[] | select(.errorCount > 0)'

# 3. Check SLO status
curl -s http://localhost:4000/api/observability/slo | jq '.slo'

# 4. Check if specific bank is failing
curl -s http://localhost:4000/mcp/tools/list_accounts/health | jq '.'
```

## Common Causes & Fixes

### 1. Bank API Timeout
**Symptoms:** Errors concentrated on single bank, timeout errors in logs
**Fix:** Check bank health endpoint. If bank is down, disable in registry. Traffic auto-routes.

### 2. Database Connection Pool Exhaustion
**Symptoms:** "too many connections" errors, all endpoints affected
**Fix:** Check pool status. Restart pods if needed: `gcloud run services update bankbridge-runtime --max-instances=5`

### 3. Invalid Credentials
**Symptoms:** 401/403 from bank APIs, token refresh failures
**Fix:** Verify credentials in Secret Manager. Rotate if expired.

### 4. Bad Deployment
**Symptoms:** Errors started after recent deployment
**Fix:** Rollback immediately. See [deployment-rollback.md](./deployment-rollback.md).

### 5. Rate Limiting by Bank
**Symptoms:** 429 responses from bank APIs
**Fix:** Check rate limiter state. Reduce request volume or contact bank for limit increase.

## Resolution Checklist
- [ ] Error rate back below 1%
- [ ] SLO error budget not exhausted
- [ ] All bank health checks passing
- [ ] Alert auto-resolved
