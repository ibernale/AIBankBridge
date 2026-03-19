# BankBridge Operational Runbooks

Quick-reference guides for on-call engineers handling BankBridge production incidents.

## Alert Response

| Alert | Runbook | Severity |
|-------|---------|----------|
| Error rate > 1% | [high-error-rate.md](./high-error-rate.md) | P1 |
| P95 latency > 3s | [high-latency.md](./high-latency.md) | P2 |

## Operations

| Procedure | Runbook |
|-----------|---------|
| Incident response | [incident-response.md](./incident-response.md) |
| Deployment rollback | [deployment-rollback.md](./deployment-rollback.md) |
| Database recovery | [database-recovery.md](./database-recovery.md) |

## Escalation Matrix

| Level | Who | When |
|-------|-----|------|
| L1 | On-call engineer | All alerts |
| L2 | Backend tech lead | P1 unresolved > 15 min |
| L3 | CTO / VP Eng | P0, data loss, security breach |
