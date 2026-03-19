# Runbook: Deployment Rollback

## When to Rollback
- Error rate spike immediately after deployment
- New errors not present in previous revision
- P0/P1 incident caused by code change

## Cloud Run Rollback

```bash
# 1. List recent revisions
gcloud run revisions list --service=bankbridge-runtime --region=europe-west1

# 2. Route 100% traffic to previous revision
gcloud run services update-traffic bankbridge-runtime \
  --region=europe-west1 \
  --to-revisions=bankbridge-runtime-PREVIOUS_REVISION=100

# 3. Verify health
curl -s https://runtime-url/health | jq '.'
curl -s https://runtime-url/api/observability/slo | jq '.slo'
```

## Database Migration Rollback

If the deployment included a database migration:

```bash
# 1. Check which migration was applied
SELECT * FROM schema_migrations ORDER BY applied_at DESC LIMIT 5;

# 2. Manually revert if needed (migrations are NOT auto-reversible)
# Review the migration file and write a compensating migration
# Apply manually after review:
psql $DATABASE_URL -f infrastructure/migrations/XXX_rollback.sql
```

**Warning:** Always backup before rolling back migrations:
```bash
pg_dump $DATABASE_URL > backup_$(date +%Y%m%d_%H%M%S).sql
```

## Verification After Rollback
- [ ] Health endpoint returns 200
- [ ] Error rate normalized
- [ ] SLO error budget stable
- [ ] All mock banks responding (integration test)
- [ ] Console UI functional
