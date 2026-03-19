# Platform End-to-End Technical Review — BankBridge

**Date**: 2026-03-19
**Reviewer**: Claude Code (Principal Engineer mode)
**Platform**: BankBridge SaaS — AI-powered banking API abstraction layer

---

## PHASE 0 — RECONNAISSANCE REPORT

### Confirmed Tech Stack & Versions

| Layer | Technology | Version |
|-------|-----------|---------|
| Runtime | Node.js | 20 (.nvmrc) |
| Language | TypeScript | ^5.7.0 (strict mode, Node16 resolution) |
| API Framework | Fastify | (via @bankbridge/runtime) |
| Database | PostgreSQL 16 + pgvector | Cloud SQL |
| Cache/Queue | Redis 7 + BullMQ | Memorystore |
| LLM Provider | Anthropic (Claude Sonnet 4, Haiku 4.5) | @anthropic-ai/sdk |
| Security | AES-256-GCM, timing-safe API keys | Custom |
| Frontend | React 18 + Vite | SPA |
| IaC | Terraform ~5.0 (GCP) | HCL |
| CI/CD | GitHub Actions | YAML |
| Container | Docker (multi-stage, Alpine) | node:20-alpine |
| Testing | Vitest | ^3.0.0 |
| Monorepo | npm workspaces | 8 packages |

### Architecture Diagram (Current State)

```mermaid
graph TB
    subgraph "Frontend"
        Console["React Console\n(Vite, port 5180)"]
    end

    subgraph "API Layer"
        Runtime["MCP Runtime\n(Fastify, port 4000)"]
        Auth["API Key Auth\n(timing-safe)"]
        Validation["Zod Validation"]
        SSE["SSE Manager"]
        RateLimiter["Rate Limiter\n(sliding window)"]
    end

    subgraph "Agent Layer"
        Intent["IntentAgent"]
        Discovery["DiscoveryAgentLLM"]
        Builder["BuilderAgent"]
        Learning["LearningAgent"]
        Evaluator["AgentEvaluator"]
    end

    subgraph "Knowledge Layer"
        KB["KBStore\n(pgvector)"]
        RAG["RAG Context Builder"]
        Indexer["Indexing Pipeline"]
        Embeddings["TF-IDF Embeddings"]
    end

    subgraph "Security Layer"
        Guardrails["Guardrail Pipeline"]
        PII["PII Detector\n(Luhn, IBAN, SSN)"]
        InjectionDetect["Prompt Injection\n(15 patterns)"]
        LogRedactor["Log Redactor"]
        CredEncrypt["AES-256-GCM\nCredential Encryption"]
        SecAdapters["9 Security Adapters\n(OAuth2, JWT, HMAC, mTLS...)"]
    end

    subgraph "Monitoring Layer"
        SLO["SLO Tracker"]
        Tracer["Span Tracer"]
        Metrics["Metrics Collector"]
        Alerting["Alert Manager"]
    end

    subgraph "Infrastructure"
        PG["PostgreSQL 16\n(pgvector, Cloud SQL)"]
        Redis["Redis 7\n(Memorystore)"]
        BullMQ["BullMQ\nTask Queue"]
        MockBanks["10 Mock Banks\n(ports 3101-3110)"]
    end

    Console -->|HTTP/SSE| Runtime
    Runtime --> Auth --> Validation
    Runtime --> SSE
    Runtime --> RateLimiter
    Runtime --> Intent & Discovery & Builder
    Intent & Discovery & Builder --> RAG --> KB
    KB --> PG
    Indexer --> Embeddings --> KB
    Runtime --> Guardrails --> PII & InjectionDetect
    Runtime --> SecAdapters --> MockBanks
    Runtime --> SLO & Tracer & Metrics
    Runtime --> BullMQ --> Redis
    Runtime --> PG
    Alerting --> PG
```

### Top 10 Concerning Findings from Static Analysis

| # | Severity | Finding | Location |
|---|----------|---------|----------|
| 1 | **BLOCKER** | DATABASE_URL with password hardcoded in db.ts connection string default | `packages/runtime/src/db.ts:7` |
| 2 | **CRITICAL** | TypeScript strict check produces 80+ errors (console JSX + backend type issues) | Root `tsc --noEmit --strict` |
| 3 | **CRITICAL** | Cloud Run Terraform exposes `allUsers` invoker in non-prod environments | `infrastructure/terraform/cloud-run.tf:115` |
| 4 | **CRITICAL** | DATABASE_URL in plaintext env var in Cloud Run (not Secret Manager) | `infrastructure/terraform/cloud-run.tf:54` |
| 5 | **HIGH** | Mock bank secrets hardcoded (passwords, API keys, HMAC secrets) | `packages/mock-banks/src/banks/*/index.ts` |
| 6 | **HIGH** | Runtime Dockerfile base image not pinned to SHA256 digest | `packages/runtime/Dockerfile:4` |
| 7 | **HIGH** | Console Dockerfile runs nginx as root (no USER directive) | `console/Dockerfile` |
| 8 | **HIGH** | No Row-Level Security (RLS) in PostgreSQL — tenant isolation at app layer only | All 3 migrations |
| 9 | **HIGH** | SSE endpoint (`/mcp/events/:channel`) has no authentication | `packages/runtime/src/mcp-server.ts:425` |
| 10 | **HIGH** | LLM client is a singleton with mutable state — not tenant-scoped | `packages/builder/src/llm-client.ts:309-316` |

### Risk Surface Estimate per Dimension

| Dimension | Risk | Reason |
|-----------|------|--------|
| 1. Software Quality | 🟡 Medium | TS strict fails on console; some `any` usage; decent error taxonomy |
| 2. UX & Frontend | 🟡 Medium | Functional but no accessibility, no virtualization, basic error states |
| 3. Security | 🔴 High | No RLS, plaintext DB password in TF, hardcoded mock secrets, SSE open |
| 4. Data Architecture | 🔴 High | No RLS, REAL for currency, no data retention policy |
| 5. AI Agents | 🟡 Medium | Good base agent pattern, cost cap exists, but no output schema validation |
| 6. Testing | 🟡 Medium | 287 tests passing, but no integration tests with real DB, no coverage thresholds enforced |
| 7. Documentation | 🟡 Medium | ADRs exist, README present, but no quickstart or runbooks |
| 8. DevOps | 🟡 Medium | CI exists but gates are soft (continue-on-error), no container scanning |
| 9. Monitoring | 🟡 Medium | SLO tracker, tracer exist but in-memory only, no OpenTelemetry |
| 10. GCP Architecture | 🔴 High | No Cloud Armor, allUsers IAM, DB password in env var |

---

## DIMENSION 1 — SOFTWARE QUALITY

**Score: 6/10**

### Findings

| ID | Severity | Finding | Impact |
|----|----------|---------|--------|
| SQ-1 | **CRITICAL** | `tsc --noEmit --strict` produces 80+ errors | Cannot guarantee type safety across codebase |
| SQ-2 | **HIGH** | Console and backend use different moduleResolution — console imports without `.js` extensions fail under root tsconfig | Build inconsistency |
| SQ-3 | **HIGH** | `(request as any).correlationId` cast in mcp-server.ts | Type safety bypass |
| SQ-4 | **MEDIUM** | DB pool is a module-level singleton — not injectable, hard to test | Testability, multi-tenant isolation risk |
| SQ-5 | **MEDIUM** | `getAllConnectors()` casts result `as unknown as DBConnector[]` | Runtime type mismatch risk |
| SQ-6 | **MEDIUM** | Several catch blocks swallow errors with generic messages (e.g., "Failed to list connectors") without logging error details |  Debugging difficulty |
| SQ-7 | **LOW** | LLM client singleton pattern (`_client`) — mutable shared state | Concurrency risk in multi-tenant |

### Positive Aspects
- ✅ Structured error hierarchy (`BankBridgeError` + 10 subclasses) with HTTP status mapping
- ✅ Zod validation on critical endpoints (execute, register, discovery)
- ✅ Consistent use of parameterized queries (no SQL injection)
- ✅ Clean package separation (8 packages with clear boundaries)
- ✅ Async/await throughout — no callback patterns

### Checklist
- [ ] Fix all TypeScript strict errors (console needs separate tsconfig with `jsx` and `dom` lib)
- [ ] Remove `any` casts — use proper type narrowing
- [ ] Make DB pool injectable (constructor parameter)
- [ ] Add explicit return types to all public functions
- [ ] Configuration validation at startup (Zod for env vars)

---

## DIMENSION 2 — UX & FRONTEND

**Score: 5/10**

### Findings

| ID | Severity | Finding | Impact |
|----|----------|---------|--------|
| UX-1 | **HIGH** | No accessibility (ARIA labels, keyboard nav, focus management) | Excludes users with disabilities |
| UX-2 | **HIGH** | No loading states or skeletons — blank screens during API calls | Poor perceived performance |
| UX-3 | **HIGH** | No confirmation dialogs for destructive actions (delete bank, cancel task) | Accidental data loss |
| UX-4 | **MEDIUM** | Large lists (connectors, endpoints, audit log) not virtualized | Performance degradation at scale |
| UX-5 | **MEDIUM** | Error messages show raw backend errors, not user-friendly text | Poor UX |
| UX-6 | **MEDIUM** | No empty states — blank areas when no data exists | Confusing for new users |
| UX-7 | **LOW** | Images served as raw `<img>` — not optimized (no lazy loading) | Bundle/load performance |

### Positive Aspects
- ✅ Clean 3-tab layout (Discovery → Builder → Operations)
- ✅ SSE streaming integration for real-time task updates
- ✅ AI chat panel integrated into Builder and Operations
- ✅ KB search panel with result previews
- ✅ Progress modal for async tasks
- ✅ ErrorBoundary component exists

---

## DIMENSION 3 — SECURITY

**Score: 4/10**

### Findings

| ID | Severity | Finding | Impact |
|----|----------|---------|--------|
| SEC-1 | **BLOCKER** | `DATABASE_URL` default contains password `bankbridge-dev-2024` hardcoded in source | Credential exposure if deployed without env override |
| SEC-2 | **CRITICAL** | Terraform puts `DATABASE_URL` with password in plaintext Cloud Run env var | Password visible in GCP Console, audit logs, metadata |
| SEC-3 | **CRITICAL** | No PostgreSQL Row-Level Security — tenant isolation is app-layer only | Cross-tenant data access if any query bypasses app logic |
| SEC-4 | **CRITICAL** | Cloud Run `allUsers` invoker for non-prod — any user can call the API | Unauthorized access to management API |
| SEC-5 | **HIGH** | SSE endpoints have no authentication — anyone can subscribe to task events | Information leakage |
| SEC-6 | **HIGH** | `/ready` endpoint is not in PUBLIC_ROUTES but health check might bypass auth | K8s probes may fail in prod |
| SEC-7 | **HIGH** | Mock bank secrets hardcoded (not in `.env` or Secret Manager) | If mock code is accidentally deployed, secrets are exposed |
| SEC-8 | **HIGH** | No CORS configuration — defaults to allow all origins | Cross-site request forgery risk |
| SEC-9 | **HIGH** | No HTTP security headers (CSP, HSTS, X-Frame-Options, X-Content-Type-Options) | Browser-based attacks |
| SEC-10 | **MEDIUM** | Rate limiter is in-memory only — resets on restart, not shared across instances | Ineffective in multi-instance deployment |
| SEC-11 | **MEDIUM** | Auth middleware only checks API key — no role-based access, no tenant scoping of endpoints | Any valid API key can access all tenants |
| SEC-12 | **MEDIUM** | `pino-pretty` transport used in production (performance + format issues) | Log parsing in Cloud Logging |
| SEC-13 | **LOW** | `npm audit --audit-level=high` uses `continue-on-error: true` in CI | High CVEs don't block deployment |

### Positive Aspects
- ✅ Timing-safe API key comparison (HMAC-based)
- ✅ Guardrail pipeline with prompt injection detection (15 patterns)
- ✅ PII detection (Luhn, IBAN, SSN, DNI, NIE, email, phone)
- ✅ AES-256-GCM credential encryption
- ✅ SSRF protection in URL validator (blocks private IP ranges)
- ✅ Log redactor for sensitive fields
- ✅ Zod input validation on critical endpoints

---

## DIMENSION 4 — DATA ARCHITECTURE

**Score: 5/10**

### Findings

| ID | Severity | Finding | Impact |
|----|----------|---------|--------|
| DA-1 | **CRITICAL** | No Row-Level Security (RLS) on any tenant table | Cross-tenant data leak if app-layer check is missed |
| DA-2 | **HIGH** | `REAL` type used for `cost_usd`, `confidence`, `latency_p50/p95/p99` | Floating-point precision loss on financial data |
| DA-3 | **HIGH** | No `updated_at` trigger — relies on app code to set `NOW()` | Stale `updated_at` if any code path misses it |
| DA-4 | **HIGH** | Migrations have no rollback scripts | Cannot safely undo failed migrations |
| DA-5 | **MEDIUM** | No `CHECK` constraints (e.g., `progress BETWEEN 0 AND 100`, `status IN (...)`) | Invalid data can be inserted |
| DA-6 | **MEDIUM** | `deleteBank()` does hard DELETE — no soft-delete, no cascade safety | Orphaned records in bank_endpoints, connectors |
| DA-7 | **MEDIUM** | No data retention policy — metrics and audit_log grow unbounded | Storage costs, query performance degradation |
| DA-8 | **LOW** | TF-IDF vector dimension is 56 (small vocabulary) — may limit semantic search quality | Search relevance |

### Positive Aspects
- ✅ Well-structured schema: 18+ tables, proper FKs, indexes
- ✅ pgvector with HNSW index for vector search
- ✅ GIN index for full-text search
- ✅ TIMESTAMPTZ used consistently (with timezone)
- ✅ Idempotent migrations with `schema_migrations` guard
- ✅ Composite indexes for common query patterns
- ✅ Hybrid search (TF-IDF + full-text + RRF) implemented

---

## DIMENSION 5 — AI AGENTS & ARCHITECTURE

**Score: 6/10**

### Findings

| ID | Severity | Finding | Impact |
|----|----------|---------|--------|
| AI-1 | **HIGH** | No output schema validation — LLM JSON responses parsed but not validated against Zod schema | Malformed LLM output could corrupt data |
| AI-2 | **HIGH** | `callJSON()` strips code fences but doesn't validate structure — returns raw `JSON.parse()` result | Type safety gap between LLM and typed code |
| AI-3 | **HIGH** | No agent iteration limit on discovery/builder loops — relies on single LLM call | Potential infinite cost if loop logic changes |
| AI-4 | **MEDIUM** | LLM client singleton means session cost cap is per-process, not per-tenant | One tenant can exhaust budget for all |
| AI-5 | **MEDIUM** | No model version pinning — uses `claude-sonnet-4-20250514` string but no fallback to secondary model | Single point of failure if model is deprecated |
| AI-6 | **MEDIUM** | No human-in-the-loop for high-stakes actions (deploy connector to prod) | Risk of deploying faulty connectors |
| AI-7 | **LOW** | Evaluation harness exists but golden dataset is small (3 test cases) | Insufficient coverage for regression detection |

### Positive Aspects
- ✅ Clean BaseAgent abstract class with rule-based → LLM escalation pattern
- ✅ Session cost cap ($5 default) prevents runaway LLM spending
- ✅ Exponential backoff retry (3 attempts) on LLM calls
- ✅ Streaming support with token callbacks
- ✅ Cost tracking per call (input/output tokens, USD)
- ✅ Guardrail pipeline integrated into task queue
- ✅ RAG context injection before LLM calls
- ✅ Structured JSON output mode with code fence stripping

---

## DIMENSION 6 — TESTING

**Score: 6/10**

### Findings

| ID | Severity | Finding | Impact |
|----|----------|---------|--------|
| T-1 | **HIGH** | No integration tests with real PostgreSQL (all DB tests are unit tests with mocks) | DB schema issues not caught |
| T-2 | **HIGH** | No multi-tenant isolation tests | Cannot verify tenant data separation |
| T-3 | **HIGH** | No API endpoint tests (HTTP-level testing) | Route handler bugs not caught |
| T-4 | **MEDIUM** | Coverage thresholds not enforced in CI — comment says "Coverage report generated" but no threshold check | Coverage can regress silently |
| T-5 | **MEDIUM** | No security-specific tests (JWT tampering, SQL injection payloads, SSRF attempts) | Security regressions not caught |
| T-6 | **MEDIUM** | No performance benchmarks | Latency regressions not detected |
| T-7 | **LOW** | Test data uses hardcoded values — no Faker for synthetic data generation | Edge cases not covered |

### Positive Aspects
- ✅ 287 tests across 16 test files — all passing
- ✅ Tests run in 1.85 seconds — very fast feedback
- ✅ Good coverage of core logic: field mapper (36 tests), connectors (23 tests), security adapters (58 tests)
- ✅ Guardrail tests: prompt injection (15 tests), PII (from pipeline tests), rate limiter (6 tests)
- ✅ Agent evaluation harness with golden dataset framework
- ✅ URL validator tests (24 tests covering SSRF protection)

---

## DIMENSION 7 — DOCUMENTATION

**Score: 5/10**

### Findings

| ID | Severity | Finding | Impact |
|----|----------|---------|--------|
| DOC-1 | **HIGH** | No quickstart guide that works from cold clone — README exists but doesn't cover full setup | Developer onboarding friction |
| DOC-2 | **HIGH** | No operational runbooks — no incident response procedure | Incidents take longer to resolve |
| DOC-3 | **MEDIUM** | No JSDoc on most exported functions | IDE support degraded |
| DOC-4 | **MEDIUM** | OpenAPI spec exists (`openapi.json`) but not automatically generated from code | Spec drift risk |
| DOC-5 | **LOW** | TODOs in code without owner or issue link | Untracked technical debt |

### Positive Aspects
- ✅ 5 ADRs documenting key decisions (monorepo, Neo4j, rule-based agents, security adapters, Fastify)
- ✅ Baseline Report (`docs/BASELINE_REPORT.md`) with roadmap
- ✅ README exists with project overview
- ✅ OpenAPI spec served at `/openapi.json`
- ✅ Clear console README with development setup

---

## DIMENSION 8 — DEVOPS

**Score: 5/10**

### Findings

| ID | Severity | Finding | Impact |
|----|----------|---------|--------|
| DO-1 | **CRITICAL** | CI security audit uses `continue-on-error: true` — high CVEs don't block merge | Vulnerable dependencies deployed |
| DO-2 | **HIGH** | Runtime Dockerfile base image not pinned to SHA256 digest | Supply chain attack vector |
| DO-3 | **HIGH** | Console Dockerfile runs nginx as root (no USER directive in production stage) | Container privilege escalation |
| DO-4 | **HIGH** | No container image vulnerability scanning (Trivy/Snyk) in CI | Known CVEs in base images not detected |
| DO-5 | **HIGH** | Terraform remote state backend commented out | State file not versioned or locked |
| DO-6 | **MEDIUM** | No Terraform plan review step — deploy.yml applies directly | Unreviewed infrastructure changes |
| DO-7 | **MEDIUM** | No smoke test after deployment (deploy.yml doesn't verify health) | Failed deployments not caught |
| DO-8 | **MEDIUM** | No auto-rollback mechanism | Failed deployments require manual intervention |
| DO-9 | **LOW** | `pino-pretty` included in production Docker images | Unnecessary dependency, log format issues |

### Positive Aspects
- ✅ CI pipeline with 6 jobs (lint, test, security, integration, Docker build, console build)
- ✅ Deploy pipeline with staging → production flow
- ✅ Multi-stage Dockerfiles for runtime and mock-banks
- ✅ Non-root user in runtime and mock-banks Dockerfiles
- ✅ HEALTHCHECK directives in Dockerfiles
- ✅ Makefile with standard targets (dev, test, build, lint, migrate)
- ✅ `.nvmrc`, `.dockerignore`, `dependabot.yml` configured
- ✅ K8s manifests with HPA, PDB, NetworkPolicy

---

## DIMENSION 9 — MONITORING & OBSERVABILITY

**Score: 5/10**

### Findings

| ID | Severity | Finding | Impact |
|----|----------|---------|--------|
| MO-1 | **HIGH** | All metrics are in-memory only — lost on restart | No historical metrics for analysis |
| MO-2 | **HIGH** | No OpenTelemetry integration — custom tracer is local only | No distributed tracing in production |
| MO-3 | **HIGH** | SLO endpoint returns hardcoded values, not connected to actual SLO tracker | Dashboard shows fake data |
| MO-4 | **MEDIUM** | Alert manager evaluates rules in-memory — not connected to DB metrics | Alerts don't fire on real data |
| MO-5 | **MEDIUM** | Correlation ID added via hook but not consistently propagated to all log lines | Incomplete request tracing |
| MO-6 | **MEDIUM** | No structured JSON logging in production (pino-pretty transport) | Cloud Logging parsing issues |
| MO-7 | **LOW** | Health check (`/health`) doesn't check Redis connectivity | Partial readiness check |

### Positive Aspects
- ✅ Correlation ID middleware on all requests
- ✅ SLO tracker implementation with error budget calculation
- ✅ Span-based tracer with timing
- ✅ Metrics collector with percentile calculations
- ✅ Alert rules CRUD API with DB persistence
- ✅ Rate limit headers on all responses
- ✅ Separate `/health` (liveness) and `/ready` (readiness) probes

---

## DIMENSION 10 — GCP CLOUD ARCHITECTURE

**Score: 4/10**

### Findings

| ID | Severity | Finding | Impact |
|----|----------|---------|--------|
| GCP-1 | **CRITICAL** | DATABASE_URL with password in plaintext Cloud Run env var (not Secret Manager) | Password visible in GCP console, logs, metadata API |
| GCP-2 | **CRITICAL** | `allUsers` invoker on Cloud Run for non-prod | Any internet user can call the API |
| GCP-3 | **HIGH** | No Cloud Armor WAF | No DDoS protection, no OWASP rule enforcement |
| GCP-4 | **HIGH** | Cloud SQL has no read replica configuration | Single point of failure, no read scaling |
| GCP-5 | **HIGH** | No Binary Authorization — any image can be deployed | Supply chain attack vector |
| GCP-6 | **HIGH** | Cloud Run min instances = 0 in non-prod, 1 in prod — should be ≥2 for production HA | Cold start + single instance failure = downtime |
| GCP-7 | **MEDIUM** | Terraform remote state (GCS backend) is commented out | State not versioned, no locking |
| GCP-8 | **MEDIUM** | No Cloud NAT configured — egress goes through public IP | IP whitelisting issues with bank APIs |
| GCP-9 | **MEDIUM** | No budget alerts configured in Terraform | Cost overruns undetected |
| GCP-10 | **LOW** | Single region deployment — no multi-region or DR strategy | Regional outage = full downtime |

### Positive Aspects
- ✅ VPC with private subnets and VPC connector
- ✅ Private IP Google Access enabled
- ✅ Secret Manager for Anthropic API key and BankBridge API key
- ✅ Cloud SQL with private networking
- ✅ Startup and liveness probes configured
- ✅ 5-minute timeout for LLM operations
- ✅ Terraform for all core resources

---

## DELIVERABLES

### D1 — Executive Review Dashboard

```
╔══════════════════════════════════════════════════════════════════╗
║        PLATFORM TECHNICAL REVIEW — EXECUTIVE SUMMARY            ║
║        Date: 2026-03-19 | Reviewer: Claude Code                 ║
╠══════════════════════════════════════════════════════════════════╣
║ DIMENSION                    │ SCORE │ BLOCKERS │ STATUS        ║
╠══════════════════════════════════════════════════════════════════╣
║ 1. Software Quality          │  6/10 │    0     │ 🟡            ║
║ 2. UX & Frontend             │  5/10 │    0     │ 🟡            ║
║ 3. Security                  │  4/10 │    1     │ 🔴            ║
║ 4. Data Architecture         │  5/10 │    0     │ 🟡            ║
║ 5. AI Agents & Architecture  │  6/10 │    0     │ 🟡            ║
║ 6. Testing                   │  6/10 │    0     │ 🟡            ║
║ 7. Documentation             │  5/10 │    0     │ 🟡            ║
║ 8. DevOps                    │  5/10 │    0     │ 🟡            ║
║ 9. Monitoring & Observability│  5/10 │    0     │ 🟡            ║
║ 10. GCP Cloud Architecture   │  4/10 │    0     │ 🔴            ║
╠══════════════════════════════════════════════════════════════════╣
║ OVERALL PRODUCTION READINESS │  5/10 │    1     │ 🔴            ║
╚══════════════════════════════════════════════════════════════════╝

🔴 NOT PRODUCTION READY — 1 BLOCKER + 9 CRITICAL findings
🟡 CONDITIONAL — must resolve all CRITICAL + HIGH before production
```

### D2 — Prioritized Finding Backlog

| ID | Dim | Severity | Finding | Impact | Effort | Sprint |
|----|-----|----------|---------|--------|--------|--------|
| SEC-1 | 3 | BLOCKER | DB password hardcoded in source default | Credential exposure | S | 1 |
| SEC-2 | 3 | CRITICAL | DATABASE_URL plaintext in Cloud Run env | Password in GCP metadata | S | 1 |
| SEC-3 | 3 | CRITICAL | No PostgreSQL RLS | Cross-tenant data access | L | 1 |
| SEC-4 | 3 | CRITICAL | allUsers invoker in non-prod TF | Unauthorized API access | S | 1 |
| SQ-1 | 1 | CRITICAL | 80+ TypeScript strict errors | Type safety broken | M | 1 |
| GCP-1 | 10 | CRITICAL | DB password in plaintext env var | Credential in metadata | S | 1 |
| GCP-2 | 10 | CRITICAL | allUsers on Cloud Run | Open API access | S | 1 |
| DO-1 | 8 | CRITICAL | CI security audit continue-on-error | Vulnerable deps deployed | S | 1 |
| DA-1 | 4 | CRITICAL | No RLS on tenant tables | Cross-tenant leak | L | 1 |
| SEC-5 | 3 | HIGH | SSE no auth | Information leak | S | 1 |
| SEC-8 | 3 | HIGH | No CORS config | CSRF risk | S | 1 |
| SEC-9 | 3 | HIGH | No security headers | Browser attacks | S | 1 |
| DO-2 | 8 | HIGH | Docker image not pinned | Supply chain | S | 1 |
| DO-3 | 8 | HIGH | Nginx runs as root | Privilege escalation | S | 1 |
| DO-4 | 8 | HIGH | No container scanning | CVEs undetected | M | 2 |
| AI-1 | 5 | HIGH | No LLM output validation | Data corruption | M | 2 |
| AI-2 | 5 | HIGH | callJSON no schema validation | Type mismatch | M | 2 |
| T-1 | 6 | HIGH | No integration tests with real DB | Schema issues | L | 2 |
| T-2 | 6 | HIGH | No multi-tenant isolation tests | Tenant leak | M | 2 |
| DA-2 | 4 | HIGH | REAL for currency values | Precision loss | M | 2 |
| MO-1 | 9 | HIGH | Metrics in-memory only | Lost on restart | M | 2 |
| MO-2 | 9 | HIGH | No OpenTelemetry | No distributed tracing | L | 3 |
| GCP-3 | 10 | HIGH | No Cloud Armor | No WAF/DDoS protection | M | 2 |
| GCP-6 | 10 | HIGH | Prod min instances = 1 | HA risk | S | 2 |
| UX-1 | 2 | HIGH | No accessibility | Excludes users | L | 3 |
| DOC-1 | 7 | HIGH | No quickstart guide | Onboarding friction | M | 2 |

### D3 — BLOCKER & CRITICAL Fixes

#### FIX: SEC-1 — Remove hardcoded DB password from source

**File**: `packages/runtime/src/db.ts` line 7

```typescript
// BEFORE (BLOCKER):
const pool = new pg.Pool({
  connectionString: process.env['DATABASE_URL'] ?? 'postgresql://bankbridge:bankbridge-dev-2024@localhost:5435/bankbridge',
  max: 20,
  idleTimeoutMillis: 30000,
});

// AFTER:
const pool = new pg.Pool({
  connectionString: process.env['DATABASE_URL'],
  max: 20,
  idleTimeoutMillis: 30000,
});

if (!process.env['DATABASE_URL']) {
  logger.warn('DATABASE_URL not set — database operations will fail. See .env.example for configuration.');
}
```

#### FIX: SEC-2 / GCP-1 — Use Secret Manager for DATABASE_URL

**File**: `infrastructure/terraform/cloud-run.tf` lines 53-56

```hcl
# BEFORE (CRITICAL):
env {
  name  = "DATABASE_URL"
  value = "postgresql://bankbridge:${var.db_password}@${...}:5432/bankbridge"
}

# AFTER:
env {
  name = "DATABASE_URL"
  value_source {
    secret_key_ref {
      secret  = google_secret_manager_secret.db_url.secret_id
      version = "latest"
    }
  }
}
```

Add to `main.tf`:
```hcl
resource "google_secret_manager_secret" "db_url" {
  secret_id = "bankbridge-db-url-${var.environment}"
  replication { auto {} }
}

resource "google_secret_manager_secret_version" "db_url" {
  secret      = google_secret_manager_secret.db_url.id
  secret_data = "postgresql://bankbridge:${var.db_password}@${google_sql_database_instance.postgres.private_ip_address}:5432/bankbridge"
}
```

#### FIX: SEC-4 / GCP-2 — Remove allUsers invoker

**File**: `infrastructure/terraform/cloud-run.tf` lines 114-122

```hcl
# BEFORE (CRITICAL): allows anonymous access in dev/staging
resource "google_cloud_run_v2_service_iam_member" "invoker" {
  count    = var.environment != "prod" ? 1 : 0
  ...
  member   = "allUsers"
}

# AFTER: Use specific service accounts or authenticated users only
resource "google_cloud_run_v2_service_iam_member" "invoker" {
  count    = var.environment != "prod" ? 1 : 0
  project  = var.project_id
  location = google_cloud_run_v2_service.runtime.location
  name     = google_cloud_run_v2_service.runtime.name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${var.ci_service_account}"
}
```

#### FIX: DO-1 — Make CI security audit a blocking gate

**File**: `.github/workflows/ci.yml` line 60

```yaml
# BEFORE (CRITICAL):
      - name: Dependency vulnerability check
        run: npm audit --audit-level=high
        continue-on-error: true

# AFTER:
      - name: Dependency vulnerability check
        run: npm audit --audit-level=high
        # Removed continue-on-error — high/critical CVEs now block the build
```

### D4 — CI/CD Pipeline (Complete)

See finding DO-1 fix above. Additional recommended gates for `ci.yml`:

```yaml
  # Add container scanning job
  container-scan:
    name: Container Security Scan
    runs-on: ubuntu-latest
    needs: [build-docker]
    steps:
      - uses: actions/checkout@v4
      - name: Build runtime image
        run: docker build -f packages/runtime/Dockerfile -t bankbridge-runtime:scan .
      - name: Run Trivy scanner
        uses: aquasecurity/trivy-action@master
        with:
          image-ref: 'bankbridge-runtime:scan'
          format: 'sarif'
          severity: 'HIGH,CRITICAL'
          exit-code: '1'
```

### D5 — Security Report (CISO-ready)

#### Attack Surface Map

| Surface | Exposure | Protection |
|---------|----------|------------|
| Cloud Run API | Public (with API key) | API key auth, rate limiter |
| SSE Endpoints | Public (NO auth) | ⚠️ None |
| PostgreSQL | Private VPC | VPC connector |
| Redis | Private VPC | No auth enabled |
| LLM API calls | Outbound | API key in Secret Manager |
| Mock Banks | Localhost only | Port-based isolation |
| Docker Images | Artifact Registry | ⚠️ No vulnerability scanning |
| Terraform State | ⚠️ Local file | No remote backend configured |

#### Top 10 Risks (Likelihood × Impact)

| # | Risk | Likelihood | Impact | Score | Owner | Deadline |
|---|------|-----------|--------|-------|-------|----------|
| 1 | Cross-tenant data access (no RLS) | Medium | Critical | 8 | Backend | Sprint 1 |
| 2 | DB credential exposure | High | Critical | 9 | DevOps | Sprint 1 |
| 3 | Unauthorized API access (allUsers) | High | High | 8 | DevOps | Sprint 1 |
| 4 | Prompt injection → data exfiltration | Low | Critical | 6 | AI/Security | Sprint 2 |
| 5 | LLM output corruption (no validation) | Medium | High | 6 | AI | Sprint 2 |
| 6 | Supply chain attack (unpinned images) | Low | Critical | 5 | DevOps | Sprint 1 |
| 7 | DDoS (no Cloud Armor) | Medium | Medium | 4 | Infrastructure | Sprint 2 |
| 8 | SSE information leakage | Medium | Medium | 4 | Backend | Sprint 1 |
| 9 | Cost runaway (per-process, not per-tenant) | Low | High | 4 | AI | Sprint 2 |
| 10 | Data loss (no DR, single region) | Low | Critical | 4 | Infrastructure | Sprint 3 |

### D6 — Missing Tests (Priority)

Tests that should be added immediately:

1. **Multi-tenant isolation** — Verify tenant A cannot access tenant B's data through any API endpoint
2. **Auth middleware** — Test missing key, invalid key, expired key, wrong format
3. **SSE authentication** — Verify auth is checked before subscribing
4. **Guardrail bypass** — Attempt to bypass each guardrail type
5. **LLM output validation** — Test malformed JSON, wrong schema, missing fields
6. **SQL injection** — Send injection payloads through API endpoints
7. **SSRF** — Attempt to access internal services through discovery URL
8. **Rate limiter** — Verify limits across multiple tenants
9. **DB connection pool exhaustion** — Test behavior under connection pressure
10. **Task queue failure** — Test Redis disconnection handling

### D7 — Architecture Documentation

See the Mermaid diagram in Phase 0 above. ADRs already exist in `docs/adr/`:
- 001: Monorepo with npm workspaces
- 002: Neo4j knowledge graph (later migrated to pgvector)
- 003: Rule-based agents over pure LLM
- 004: Security adapter pattern
- 005: Fastify MCP server

**Recommended new ADRs**:
- 006: pgvector hybrid search (TF-IDF + full-text + RRF) over Vertex AI Search
- 007: BullMQ task queue for async agent execution
- 008: Guardrail pipeline architecture (deterministic, not LLM-based)
- 009: Multi-tenant data model (app-layer → RLS migration path)

### D8 — GCP Cost Model

| Service | 10 tenants / 500 users / 1K agent calls/day | 100 tenants / 10K users / 50K calls/day | 1,000 tenants / 100K users / 500K calls/day |
|---------|------|------|------|
| Cloud Run (runtime) | $15/mo | $150/mo | $1,500/mo |
| Cloud SQL (db-f1-micro → db-custom-4-16384) | $25/mo | $200/mo | $800/mo |
| Memorystore Redis (basic-M1 → standard-M3) | $35/mo | $150/mo | $500/mo |
| Anthropic API (Sonnet @ $3/$15 per M tokens) | $150/mo | $7,500/mo | $75,000/mo |
| Artifact Registry | $5/mo | $10/mo | $25/mo |
| Secret Manager | $1/mo | $5/mo | $15/mo |
| Cloud Logging | $5/mo | $50/mo | $500/mo |
| **Total** | **~$236/mo** | **~$8,065/mo** | **~$78,340/mo** |

**Key insight**: LLM API costs dominate at scale (>90% at 1K tenants). Mitigation: aggressive caching of agent responses, model routing (Haiku for classification, Sonnet for generation), and response caching per tenant.

---

## SUMMARY OF IMMEDIATE ACTIONS

### Sprint 1 (Must-fix before any production traffic)
1. ✅ Remove hardcoded DB password from source (`db.ts`)
2. ✅ Move DATABASE_URL to Secret Manager in Terraform
3. ✅ Remove `allUsers` Cloud Run invoker
4. ✅ Make CI security audit blocking
5. ✅ Pin Docker base images to SHA256 digest
6. ✅ Add USER directive to console Dockerfile
7. ✅ Add CORS configuration
8. ✅ Add HTTP security headers
9. ✅ Add authentication to SSE endpoints
10. ✅ Begin RLS implementation on tenant tables

### Sprint 2 (Before beta users)
11. Add LLM output schema validation (Zod)
12. Add container vulnerability scanning in CI
13. Add multi-tenant isolation tests
14. Fix all TypeScript strict errors
15. Implement Cloud Armor WAF
16. Connect metrics/SLO to real data persistence
17. Cloud Run min instances = 2 in production

### Sprint 3 (Before GA)
18. Full OpenTelemetry integration
19. Accessibility audit and fixes
20. Operational runbooks for all alert types
21. Load testing and performance benchmarks
22. Multi-region DR strategy
