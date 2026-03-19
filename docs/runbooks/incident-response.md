# Incident Response Procedure

## Severity Levels

| Level | Definition | Response Time | Example |
|-------|-----------|---------------|---------|
| P0 | Service down, data loss, security breach | < 5 min | Database corruption, credential leak |
| P1 | Major feature broken, >1% error rate | < 15 min | Payment API failing, auth broken |
| P2 | Degraded performance, non-critical errors | < 1 hour | High latency, single bank offline |
| P3 | Minor issue, workaround available | < 4 hours | UI glitch, stale metrics |

## Response Steps

### 1. Acknowledge (< 5 min)
- Acknowledge the alert in the monitoring channel
- Check Cloud Run logs: `gcloud logging read "resource.type=cloud_run_revision AND severity>=ERROR" --limit=50`
- Check SLO dashboard: `GET /api/observability/slo`

### 2. Assess Impact
- How many tenants affected? Check `X-Tenant-ID` in logs
- Which endpoints? Check error distribution in metrics
- Is it a single bank or all banks? Check per-bank health: `GET /mcp/tools/:toolName/health`

### 3. Mitigate
- **Single bank down**: Disable bank in connector registry, traffic auto-routes to healthy banks
- **High error rate**: Check recent deployments, consider rollback (see [deployment-rollback.md](./deployment-rollback.md))
- **Database issues**: Check connection pool, run health check: `SELECT 1`
- **Rate limiting triggered**: Verify Cloud Armor rules, check for DDoS indicators

### 4. Communicate
- Post status update in #incidents channel
- For P0/P1: Notify affected tenants via status page
- Update every 15 minutes until resolved

### 5. Resolve & Postmortem
- Verify fix deployed and metrics normalize
- Close alert, mark incident resolved
- Schedule postmortem within 48 hours for P0/P1
- Document root cause, timeline, and prevention measures
