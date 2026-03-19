# Runbook: High Latency Alert

**Alert condition:** P95 latency exceeds 3000ms over 5-minute window
**Severity:** P2

## Quick Diagnosis

```bash
# 1. Check latency percentiles
curl -s http://localhost:4000/mcp/metrics | jq '.tools[] | {tool: .toolId, bank: .bankId, p50: .latencyP50, p95: .latencyP95, p99: .latencyP99}'

# 2. Check database query performance
gcloud logging read "jsonPayload.query AND jsonPayload.ms>1000" --limit=20

# 3. Check Cloud Run instance count and CPU
gcloud run services describe bankbridge-runtime --format='value(status.traffic)'
```

## Common Causes & Fixes

### 1. Slow Bank API Response
**Symptoms:** High latency on specific bank only
**Fix:** Check bank's status page. If persistent, increase timeout or circuit-break.

### 2. Database Slow Queries
**Symptoms:** All endpoints slow, high `ms` values in DB query logs
**Fix:** Check for missing indexes, long-running transactions, connection pool saturation.

### 3. Cold Start
**Symptoms:** Spikes after idle period, Cloud Run scaling from 0
**Fix:** Set `min-instances=1` in production (already configured in Terraform).

### 4. LLM API Latency
**Symptoms:** Agent-related endpoints slow (discovery, builder)
**Fix:** LLM calls are async via task queue. If blocking, check task queue backlog.

### 5. Network/DNS Issues
**Symptoms:** Intermittent spikes across all banks
**Fix:** Check VPC connector health, DNS resolution times.

## Resolution Checklist
- [ ] P95 latency back below 3000ms
- [ ] No slow queries in database logs
- [ ] All Cloud Run instances healthy
- [ ] Alert auto-resolved
