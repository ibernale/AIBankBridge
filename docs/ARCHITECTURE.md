# BankBridge Architecture

## Overview

BankBridge is an intelligent abstraction layer that connects AI agents to heterogeneous banking backends via MCP (Model Context Protocol). It discovers bank APIs, builds typed connectors, and executes cross-bank operations through a unified interface.

## System Diagram

```
┌──────────────────────────────────────────────────────────────┐
│                    AI Agent / Console UI                      │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌──────────┐  ┌──────────┐  ┌────────────┐  ┌───────────┐ │
│  │ GraphQL  │  │   MCP    │  │  REST API  │  │    SSE    │ │
│  │ Gateway  │  │ Protocol │  │  (Fastify) │  │ Streaming │ │
│  └────┬─────┘  └────┬─────┘  └─────┬──────┘  └─────┬─────┘ │
│       │              │              │               │        │
│  ┌────┴──────────────┴──────────────┴───────────────┴─────┐ │
│  │              MCP Runtime (packages/runtime)             │ │
│  │  ┌──────────────┐  ┌────────────┐  ┌────────────────┐  │ │
│  │  │ Orchestrator │  │  Registry  │  │  Auth Service  │  │ │
│  │  │ (multi-step) │  │ (per-bank) │  │  (JWT + keys)  │  │ │
│  │  └──────┬───────┘  └─────┬──────┘  └────────────────┘  │ │
│  └─────────┼────────────────┼──────────────────────────────┘ │
│            │                │                                 │
│  ┌─────────┴────────────────┴──────────────────────────────┐ │
│  │              Agent Layer (packages/builder)              │ │
│  │  ┌──────────┐  ┌───────────┐  ┌──────────────────────┐  │ │
│  │  │ Intent   │  │ Discovery │  │   Builder Agent      │  │ │
│  │  │ Agent    │  │ Agent     │  │   (Zod-validated)    │  │ │
│  │  └──────────┘  └───────────┘  └──────────────────────┘  │ │
│  └──────────────────────────────────────────────────────────┘ │
│                                                              │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────────┐  │
│  │  Security    │  │  Monitoring  │  │   Knowledge Base  │  │
│  │  11 adapters │  │  OTEL+SLO   │  │   pgvector + RAG  │  │
│  └──────────────┘  └──────────────┘  └───────────────────┘  │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│                    PostgreSQL (pgvector)                      │
│              + Redis (BullMQ) + Cloud Armor                  │
└──────────────────────────────────────────────────────────────┘
         │              │              │
    ┌────┴───┐    ┌────┴───┐    ┌────┴───┐
    │ Nordic │    │ Stripe │    │  PSD2  │   ... 13 banks
    │  Bank  │    │Sandbox │    │Sandbox │
    └────────┘    └────────┘    └────────┘
```

## Packages (9)

| Package | Purpose | Key Files |
|---------|---------|-----------|
| `runtime` | MCP server, API routes, orchestrator | `mcp-server.ts`, `orchestrator.ts`, `auth-service.ts` |
| `builder` | LLM agents, intent analysis, SDK gen | `mcp-intent-agent.ts`, `builder-agent.ts`, `sdk-generator.ts` |
| `discovery` | OpenAPI parsing, bank discovery | `spec-parser.ts`, `discovery-agent.ts` |
| `security` | 11 auth adapters, guardrails, PII | `adapter-factory.ts`, `pii-detector.ts` |
| `monitoring` | OpenTelemetry, SLO, metrics, alerts | `tracer.ts`, `slo-tracker.ts`, `metrics-collector.ts` |
| `knowledge` | pgvector embeddings, RAG context | `kb-store.ts`, `rag-context-builder.ts` |
| `graph` | Neo4j knowledge graph | `graph-builder.ts`, `embeddings.ts` |
| `mock-banks` | 10 mock + 3 sandbox banks | `base-bank.ts`, `nordic-bank/`, `stripe-sandbox/` |
| `graphql-gateway` | OpenAPI to GraphQL SDL + resolvers | `schema-builder.ts`, `resolver-factory.ts` |

## Data Flow

1. **Discovery:** Bank URL → OpenAPI fetch → spec-parser → `BankEndpointInventory`
2. **Intent:** Natural language → IntentAgent → `IntentAnalysis` (semantic concept + fields)
3. **Build:** Intent + Inventories → BuilderAgent → `MCPToolSpec` (execution plan per bank)
4. **Deploy:** MCPToolSpec → ConnectorRegistry → ready for execution
5. **Execute:** Tool request → select best bank → Orchestrator → field mapping → HTTP calls → response

## Security Model

- **Tenant isolation:** PostgreSQL RLS via `SET app.current_tenant_id`
- **Auth:** JWT (HMAC-SHA256) + `bb_live_*` API keys + legacy env key
- **Bank auth:** 11 adapters (OAuth2, Stripe, Plaid, PSD2, mTLS, HMAC, etc.)
- **Guardrails:** PII detection (Luhn, IBAN, SSN), prompt injection (15 patterns), rate limiting
- **Infrastructure:** Cloud Armor WAF, Trivy scanning, pinned Docker images

## API Surface (50+ endpoints)

- `/mcp/*` — MCP protocol (tools, execute, health, discover)
- `/api/banks` — Bank CRUD
- `/api/connectors` — Connector CRUD
- `/api/agents` — Agent management
- `/api/tasks` — Async task queue
- `/api/tenants` — Signup, profile, API keys
- `/api/auth/*` — Login, refresh
- `/api/marketplace` — Browse, install, rate connectors
- `/api/tenants/me/webhooks` — Webhook CRUD
- `/api/observability/*` — SLO, metrics, alerts
- `/admin/*` — Platform metrics, pipelines, logs, evaluation
- `/graphql` — GraphQL federation gateway

## Infrastructure

- **Database:** PostgreSQL 16 + pgvector (8 migrations, 20+ tables, RLS)
- **Queue:** Redis + BullMQ (async agent tasks)
- **Tracing:** OpenTelemetry → OTLP exporter
- **CI/CD:** GitHub Actions (lint, test, coverage, Trivy, build)
- **Deploy:** Cloud Run + Terraform + Cloud Armor + Secret Manager
- **K8s:** Namespace, HPA, PDB, NetworkPolicy, Ingress
