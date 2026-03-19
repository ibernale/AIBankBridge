# BankBridge

An intelligent abstraction layer that connects AI agents to heterogeneous banking backends through a unified MCP (Model Context Protocol) interface.

## Architecture

```
                    ┌─────────────────────────────────────┐
                    │         React Console (:5180)         │
                    │   Discovery │ Builder │ Operations    │
                    └──────────────┬──────────────────────┘
                                   │
                    ┌──────────────▼──────────────────────┐
                    │       MCP Runtime Server (:4000)      │
                    │  ConnectorRegistry │ Orchestrator      │
                    │  FieldMapper │ SecurityAdapters        │
                    └──────┬───────────────┬───────────────┘
                           │               │
              ┌────────────▼──┐   ┌────────▼─────────┐
              │   Neo4j (:7687) │   │ PostgreSQL (:5432) │
              │  Knowledge Graph│   │ Config / Metrics   │
              └─────────────────┘   └────────────────────┘
                           │
          ┌────────────────▼────────────────────────────┐
          │            10 Mock Banking Backends           │
          │  :3101-3110 (OAuth2, JWT, mTLS, HMAC, etc.)  │
          └──────────────────────────────────────────────┘
```

## Quick Start

```bash
# 1. Clone and install
git clone <repo-url> && cd bankbridge
npm install

# 2. Start mock banks (no Docker required for dev)
npx tsx packages/mock-banks/src/start-all.ts

# 3. In another terminal: run discovery against all 10 banks
npx tsx packages/discovery/src/cli.ts

# 4. Run the connector builder pipeline
LOG_LEVEL=silent npx tsx packages/builder/src/cli.ts

# 5. Start the React console
npm run dev --workspace=console
# Open http://localhost:5180
```

### With Docker (full stack)

```bash
docker compose -f infrastructure/docker-compose.yml up
```

## Mock Banks

| Port | Bank | Auth | Quirk |
|------|------|------|-------|
| 3101 | NordicBank | OAuth2 CC | Reference implementation |
| 3102 | MediterraneoBank | API Key (`X-API-Key`) | Amounts in cents, verbose wrapper |
| 3103 | AtlanticFinance | JWT RS256 | 2-step payments (initiate + confirm) |
| 3104 | CentralEuroBank | OAuth2 password | XML request/response, RPC-style |
| 3105 | IslandTrust | mTLS (header sim) | Pagination-only, no single fetch |
| 3106 | PacificLedger | API Key (query) | GraphQL API |
| 3107 | UrbanCredit | Basic Auth | DD/MM/YYYY dates, EU number format |
| 3108 | NeoBank360 | OAuth2 + refresh | v2 API, webhooks, camelCase tokens |
| 3109 | RegionalSavings | HMAC-SHA256 | Cursor pagination, custom error codes |
| 3110 | TradersBank | API Key + timestamp | FX quote required for cross-currency |

Each bank serves its OpenAPI spec at `GET /openapi.json` and a health check at `GET /health`.

### Test Credentials

| Bank | Credentials |
|------|-------------|
| NordicBank | `client_id=nordic-client` `client_secret=nordic-secret-key-2024` |
| MediterraneoBank | `X-API-Key: med-api-key-2024-secure` |
| AtlanticFinance | `client_id=atlantic-client` `client_secret=atlantic-secret-2024` (at `/auth/token`) |
| CentralEuroBank | `username=admin` `password=central-pass-2024` `client_id=central-client` |
| IslandTrust | `X-Client-Cert-DN: CN=island-trust-client,O=BankBridge` |
| PacificLedger | `?apiKey=pacific-key-2024` |
| UrbanCredit | Basic `urban-user:urban-pass-2024` |
| NeoBank360 | `client_id=neo-client` `client_secret=neo-secret-2024` |
| RegionalSavings | `X-Api-Key: regional-key-2024` HMAC secret: `regional-hmac-secret-2024-very-secure` |
| TradersBank | `X-Api-Key: traders-key-2024` + `X-Request-Timestamp: <ISO>` |

## Project Structure

```
bankbridge/
├── packages/
│   ├── mock-banks/     # 10 mock banking backends (Express)
│   ├── security/       # Auth adapters (OAuth2, JWT, mTLS, HMAC, etc.)
│   ├── graph/          # Neo4j knowledge graph client
│   ├── discovery/      # API discovery agent + spec parser
│   ├── builder/        # MCP tool builder (intent agent, connector gen)
│   ├── runtime/        # MCP server + orchestrator (Fastify, port 4000)
│   └── monitoring/     # Metrics collector + alerting
├── console/            # React + Vite + Tailwind management console
├── infrastructure/     # Docker Compose, DB schemas, K8s manifests
└── tests/              # Integration tests
```

## Tech Stack

- **Backend**: Node.js / TypeScript (strict mode)
- **Mock Banks**: Express 4.x
- **MCP Runtime**: Fastify
- **Knowledge Graph**: Neo4j 5
- **Database**: PostgreSQL 16 + Redis 7
- **Console**: React + Vite + Tailwind CSS + Recharts
- **Auth**: Custom adapters for OAuth2, JWT, mTLS, HMAC, API Key, Basic

## Development

```bash
# Install all dependencies
npm install

# Start a single mock bank
BANK_NAME=nordic-bank npx tsx packages/mock-banks/src/start-single.ts

# Run discovery on a specific bank
npx tsx packages/discovery/src/cli.ts Nordic

# Start the MCP runtime server
npx tsx packages/runtime/src/server.ts
```

## License

Proprietary. All rights reserved.
