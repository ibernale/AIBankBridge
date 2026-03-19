# Runbook: Database Recovery

## Scenarios

### 1. Connection Pool Exhaustion

**Symptoms:** "too many clients" errors, all queries failing

```bash
# Check active connections
SELECT count(*) FROM pg_stat_activity WHERE datname = 'bankbridge';

# Kill idle connections older than 5 minutes
SELECT pg_terminate_backend(pid) FROM pg_stat_activity
WHERE datname = 'bankbridge' AND state = 'idle' AND query_start < NOW() - INTERVAL '5 minutes';
```

Then restart the Cloud Run service to reset the application-level pool.

### 2. RLS Context Verification

Verify Row-Level Security is enforced after recovery:

```sql
-- Verify RLS is enabled on tenant tables
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename IN (
  'banks', 'mcp_tools', 'connectors', 'agent_definitions',
  'task_executions', 'llm_usage', 'connector_patterns',
  'metrics', 'alert_rules', 'audit_log'
);

-- Test tenant isolation
SET app.current_tenant_id = 'tenant-A';
SELECT count(*) FROM agent_definitions; -- Should only see tenant-A rows
RESET app.current_tenant_id;
```

### 3. Point-in-Time Recovery (Cloud SQL)

```bash
# 1. Create recovery instance from backup
gcloud sql instances clone bankbridge-postgres bankbridge-recovery \
  --point-in-time="2026-03-19T10:00:00Z"

# 2. Verify data integrity
psql -h RECOVERY_IP -U bankbridge -d bankbridge -c "SELECT count(*) FROM banks;"

# 3. If verified, promote recovery instance
gcloud sql instances patch bankbridge-recovery --activation-policy=ALWAYS
```

### 4. Migration Recovery

If a migration left the database in an inconsistent state:

```bash
# 1. Check applied migrations
psql $DATABASE_URL -c "SELECT * FROM schema_migrations ORDER BY applied_at DESC;"

# 2. Restore from latest backup
pg_restore -d bankbridge latest_backup.dump

# 3. Re-apply migrations up to the last known good state
bash infrastructure/migrate.sh
```

## Post-Recovery Checklist
- [ ] Database health check: `SELECT 1` succeeds
- [ ] Application health: `/health` returns 200
- [ ] RLS policies active on all tenant tables
- [ ] Connection pool healthy (< 80% utilization)
- [ ] Metrics collection resuming (check `/api/observability/slo`)
