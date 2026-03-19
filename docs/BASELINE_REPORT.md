# BankBridge — Phase 0 Baseline Report

## Date: 2026-03-19

---

## 1. Current Architecture

```mermaid
graph TB
    subgraph "Frontend (React + Vite)"
        Console["Console :5180"]
        Discovery["Discovery Tab"]
        Builder["Builder Tab<br/>AI Chat + Mapping Tree"]
        Operations["Operations Tab<br/>Lifecycle + Deploy Config"]
    end

    subgraph "Backend (Node.js/TypeScript)"
        MockBanks["10 Mock Banks<br/>:3101-3110"]
        MCPRuntime["MCP Runtime Server<br/>:4000 (Fastify)"]
        DiscoveryAgent["Discovery Agent"]
        IntentAgent["MCP Intent Agent"]
        ConnectorGen["Connector Generator"]
        LearningAgent["Learning Agent"]
    end

    subgraph "Storage"
        LocalStorage["Browser localStorage<br/>(banks, connectors)"]
        InMemory["In-Memory State<br/>(metrics, tokens, registry)"]
    end

    subgraph "Infrastructure (Docker)"
        Postgres["PostgreSQL :5432<br/>(schema defined, not used)"]
        Redis["Redis :6379<br/>(configured, not used)"]
        Neo4j["Neo4j :7687<br/>(configured, not used)"]
    end

    Console --> |"direct fetch"| MockBanks
    Console --> |"localStorage"| LocalStorage
    Builder --> |"rule-based AI"| IntentAgent
    MCPRuntime --> DiscoveryAgent
    MCPRuntime --> ConnectorGen
```

## 2. Codebase Summary

| Metric | Value |
|--------|-------|
| Total TypeScript files | 86 (.ts) + 9 (.tsx) |
| Lines of code | ~21,347 |
| Backend packages | 7 (mock-banks, security, graph, discovery, builder, runtime, monitoring) |
| Console components | 12 files (3 pages, 4 components, 1 hook, 1 lib, 1 types) |
| Test files | 7 (199 tests passing) |
| Mock banks | 10 (ports 3101-3110, each with OpenAPI spec) |
| Docker services | 13 (3 infra + 10 banks) |
| K8s manifests | 7 files |
| CI/CD | 1 GitHub Actions workflow (5 jobs) |
| ADRs | 5 documents |

## 3. Functionality to Preserve

| Feature | Location | Status |
|---------|----------|--------|
| 10 mock banking backends | `packages/mock-banks/` | Working, tested |
| OpenAPI spec discovery | `packages/discovery/` | Working, CLI tested |
| 8 security adapters | `packages/security/` | Working, 58 tests |
| Knowledge graph (Neo4j) | `packages/graph/` | Code exists, Neo4j not running |
| MCP Intent Agent | `packages/builder/` | Rule-based + Claude API client |
| Connector Generator | `packages/builder/` | Template-based code gen |
| Learning Agent | `packages/builder/` | In-memory pattern store |
| MCP Runtime Server | `packages/runtime/` | Fastify :4000, API auth, Zod validation |
| Field Mapper | `packages/runtime/` | All transformation types, 36 tests |
| Metrics Collector | `packages/monitoring/` | In-memory, with alerting |
| React Console | `console/` | 3 tabs, real data, localStorage persistence |
| SSRF Protection | `packages/discovery/` | URL validator with IP blocking |
| Credential Encryption | `packages/security/` | AES-256-GCM, 11 tests |
| Semantic Embeddings | `packages/graph/` | TF-IDF vectorization, 24 tests |

## 4. Current Data Models

### Console State (localStorage)
- `bankbridge:banks` — Array of BankInfo (discovered banks with endpoints)
- `bankbridge:connectors` — Array of DeployedConnector (with mapping data, deployment config)

### PostgreSQL Schema (defined but unused)
- `environments` (dev, preprod, prod)
- `banks` (registry with security config)
- `bank_endpoints` (discovered endpoints)
- `mcp_tools` (tool definitions)
- `connectors` (per-bank connector configs)
- `connector_patterns` (learning agent patterns)
- `deployments` (deployment history)
- `metrics` (time-series)
- `audit_log` (events)
- `alert_rules` (configurable thresholds)

### In-Memory Only (lost on restart)
- Token cache (security adapters)
- Connector registry (MCP runtime)
- Metrics data (monitoring)
- Learning patterns (builder)

## 5. Technical Debt

| Debt | Severity | Phase to Fix |
|------|----------|--------------|
| No persistent backend — all state in localStorage | Critical | Phase 1 |
| No authentication/authorization for end users | Critical | Phase 1 |
| No multi-tenancy — single user only | Critical | Phase 1 |
| PostgreSQL schema exists but nothing connects to it | High | Phase 1 |
| Redis configured but not used (except token cache code) | High | Phase 1 |
| Neo4j client exists but no running instance | Medium | Phase 3 |
| Mock banks have hardcoded credentials | Low (by design) | N/A |
| No real LLM integration (rule-based agents) | Medium | Phase 2 |
| Console fetches bank specs directly (no backend proxy) | Medium | Phase 1 |
| 199 tests but no integration tests against running services | Medium | Phase 7 |

## 6. Migration Risk Assessment

| Component | Risk | Reason |
|-----------|------|--------|
| Mock Banks | **Low** | Self-contained, no changes needed |
| Security Adapters | **Low** | Well-tested, interface-based |
| Discovery Agent | **Low** | Stateless, easy to deploy as service |
| Console UI | **Medium** | Needs auth, tenant context, backend API calls |
| MCP Runtime | **Medium** | Needs real DB, tenant isolation, scaling |
| Builder | **Medium** | Currently client-side only, needs server-side agent execution |
| Data Migration | **High** | localStorage → Cloud SQL migration for existing users |
| Auth Introduction | **High** | No auth today — adding Firebase Auth changes every API call |
| Multi-tenancy | **High** | Pervasive change — every query needs tenant_id |

## 7. Recommended Migration Order

### Phase 1 — Foundation (Weeks 1-3)
1. Set up GCP project + Terraform base
2. Deploy Cloud SQL (PostgreSQL) with existing schema
3. Connect backend packages to real PostgreSQL
4. Add Firebase Auth + tenant model
5. Migrate console from localStorage to API calls

### Phase 2 — Agent Infrastructure (Weeks 4-6)
1. Deploy MCP Runtime on Cloud Run
2. Integrate real Vertex AI / Claude models
3. Implement agent registry with tenant scoping
4. Add Pub/Sub for async tasks
5. SSE streaming from agents to console

### Phase 3 — Knowledge Base (Weeks 7-8)
1. Deploy Vertex AI Search per tenant
2. Document ingestion pipeline (GCS → Pub/Sub → Cloud Run)
3. Hybrid retrieval (pgvector + full-text + Vertex Search)

### Phase 4 — Guardrails & Safety (Week 9)
1. Input/output guardrail pipeline
2. PII detection, prompt injection blocking
3. Tenant-scoped guardrail config

### Phase 5 — Evaluation (Week 10)
1. Online evaluators on every agent run
2. Golden dataset CI/CD gate
3. User feedback loop

### Phase 6 — Observability (Weeks 11-12)
1. OpenTelemetry → Cloud Monitoring
2. Structured logging
3. Alerting policies
4. Dashboards

### Phase 7 — Production Hardening (Weeks 13-14)
1. Full Terraform for all environments
2. Cloud Build CI/CD pipeline
3. Load testing
4. Security audit

### Phase 8 — Frontend Evolution (Weeks 15-16)
1. Multi-tenant UI with tenant subdomain routing
2. Real-time agent streaming UX
3. Knowledge base UI
4. Admin panel

## 8. Estimated GCP Cost (Monthly)

| Scale | Cloud SQL | Cloud Run | Vertex AI | GCS | Redis | Other | Total |
|-------|-----------|-----------|-----------|-----|-------|-------|-------|
| 10 tenants | $50 | $30 | $100 | $5 | $30 | $50 | ~$265 |
| 100 tenants | $200 | $150 | $1,000 | $50 | $100 | $200 | ~$1,700 |
| 1000 tenants | $800 | $600 | $10,000 | $500 | $300 | $800 | ~$13,000 |

*Vertex AI cost dominates at scale — model routing and caching critical for unit economics.*
