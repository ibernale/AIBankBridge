-- BankBridge PostgreSQL Schema Initialization
-- Includes Phase 0 base schema + Phase 2 agent infrastructure

-- === Migration Tracking ===
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TIMESTAMPTZ DEFAULT NOW()
);

-- === Environments ===
CREATE TABLE IF NOT EXISTS environments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO environments (id, name, description) VALUES
    ('dev', 'Development', 'Local development environment'),
    ('preprod', 'Pre-Production', 'Staging/QA environment'),
    ('prod', 'Production', 'Production environment')
ON CONFLICT DO NOTHING;

-- === Bank Registry ===
CREATE TABLE IF NOT EXISTS banks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    api_manager_url TEXT,
    base_url TEXT,
    description TEXT,
    security_type TEXT NOT NULL, -- oauth2, api_key, mtls, jwt, basic, hmac, custom
    security_config JSONB DEFAULT '{}',
    status TEXT DEFAULT 'active',
    discovered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- === Discovered Endpoints ===
CREATE TABLE IF NOT EXISTS bank_endpoints (
    id TEXT PRIMARY KEY,
    bank_id TEXT NOT NULL REFERENCES banks(id),
    path TEXT NOT NULL,
    method TEXT NOT NULL,
    summary TEXT,
    description TEXT,
    parameters JSONB DEFAULT '[]',
    request_body_schema JSONB,
    response_schema JSONB,
    security_schemes JSONB DEFAULT '[]',
    tags TEXT[] DEFAULT '{}',
    semantic_category TEXT, -- accounts, payments, cards, loans, customer
    discovered_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(bank_id, path, method)
);

CREATE INDEX idx_endpoints_bank ON bank_endpoints(bank_id);
CREATE INDEX idx_endpoints_category ON bank_endpoints(semantic_category);

-- === MCP Tool Definitions ===
CREATE TABLE IF NOT EXISTS mcp_tools (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    input_schema JSONB NOT NULL,
    output_schema JSONB,
    version INTEGER DEFAULT 1,
    status TEXT DEFAULT 'draft', -- draft, testing, active, deprecated
    created_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- === Per-Bank Connector Configurations ===
CREATE TABLE IF NOT EXISTS connectors (
    id TEXT PRIMARY KEY,
    mcp_tool_id TEXT NOT NULL REFERENCES mcp_tools(id),
    bank_id TEXT NOT NULL REFERENCES banks(id),
    execution_plan JSONB NOT NULL, -- ordered steps, endpoint refs
    field_mappings JSONB NOT NULL, -- canonical <-> bank field mappings
    security_config JSONB NOT NULL, -- per-bank auth details
    generated_code_path TEXT,
    version INTEGER DEFAULT 1,
    status TEXT DEFAULT 'draft',
    environment TEXT DEFAULT 'dev' REFERENCES environments(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(mcp_tool_id, bank_id, environment)
);

CREATE INDEX idx_connectors_tool ON connectors(mcp_tool_id);
CREATE INDEX idx_connectors_bank ON connectors(bank_id);

-- === Connector Patterns (Learning Agent) ===
CREATE TABLE IF NOT EXISTS connector_patterns (
    id TEXT PRIMARY KEY,
    pattern_type TEXT NOT NULL, -- field_mapping, orchestration, error_handling, security
    source_context JSONB NOT NULL, -- what triggered this pattern
    pattern_data JSONB NOT NULL, -- the learned pattern
    confidence REAL DEFAULT 0.5,
    usage_count INTEGER DEFAULT 0,
    last_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_patterns_type ON connector_patterns(pattern_type);
CREATE INDEX idx_patterns_confidence ON connector_patterns(confidence DESC);

-- === Deployment History ===
CREATE TABLE IF NOT EXISTS deployments (
    id TEXT PRIMARY KEY,
    connector_id TEXT NOT NULL REFERENCES connectors(id),
    environment TEXT NOT NULL REFERENCES environments(id),
    version INTEGER NOT NULL,
    status TEXT DEFAULT 'pending', -- pending, deploying, active, rolled_back, failed
    deployed_by TEXT,
    deployed_at TIMESTAMPTZ DEFAULT NOW(),
    rolled_back_at TIMESTAMPTZ,
    notes TEXT
);

CREATE INDEX idx_deployments_env ON deployments(environment);

-- === Metrics (time-series) ===
CREATE TABLE IF NOT EXISTS metrics (
    id BIGSERIAL PRIMARY KEY,
    mcp_tool_id TEXT NOT NULL,
    bank_id TEXT NOT NULL,
    environment TEXT NOT NULL,
    timestamp TIMESTAMPTZ DEFAULT NOW(),
    request_count INTEGER DEFAULT 0,
    success_count INTEGER DEFAULT 0,
    error_count INTEGER DEFAULT 0,
    latency_p50 REAL,
    latency_p95 REAL,
    latency_p99 REAL,
    token_refresh_count INTEGER DEFAULT 0,
    security_failure_count INTEGER DEFAULT 0,
    field_mapping_error_count INTEGER DEFAULT 0
);

CREATE INDEX idx_metrics_tool_bank ON metrics(mcp_tool_id, bank_id);
CREATE INDEX idx_metrics_timestamp ON metrics(timestamp DESC);

-- === Audit Log ===
CREATE TABLE IF NOT EXISTS audit_log (
    id BIGSERIAL PRIMARY KEY,
    event_type TEXT NOT NULL,
    entity_type TEXT, -- bank, connector, mcp_tool, deployment
    entity_id TEXT,
    environment TEXT,
    actor TEXT,
    details JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_audit_type ON audit_log(event_type);
CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX idx_audit_timestamp ON audit_log(created_at DESC);

-- === Alert Rules ===
CREATE TABLE IF NOT EXISTS alert_rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    mcp_tool_id TEXT,
    bank_id TEXT,
    metric_name TEXT NOT NULL,
    threshold REAL NOT NULL,
    comparison TEXT NOT NULL, -- gt, lt, gte, lte, eq
    window_minutes INTEGER DEFAULT 5,
    enabled BOOLEAN DEFAULT true,
    notification_channel TEXT DEFAULT 'console',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- === Phase 2: Tenant Scoping + Agent Infrastructure ===

-- Tenants
CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    api_key_hash TEXT,
    status TEXT DEFAULT 'active',
    settings JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO tenants (id, name, status) VALUES
    ('default', 'Local Development', 'active')
ON CONFLICT DO NOTHING;

-- Add tenant_id to existing tables
ALTER TABLE banks ADD COLUMN IF NOT EXISTS tenant_id TEXT DEFAULT 'default' REFERENCES tenants(id);
ALTER TABLE mcp_tools ADD COLUMN IF NOT EXISTS tenant_id TEXT DEFAULT 'default' REFERENCES tenants(id);
ALTER TABLE connectors ADD COLUMN IF NOT EXISTS tenant_id TEXT DEFAULT 'default' REFERENCES tenants(id);
ALTER TABLE metrics ADD COLUMN IF NOT EXISTS tenant_id TEXT DEFAULT 'default' REFERENCES tenants(id);
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS tenant_id TEXT DEFAULT 'default' REFERENCES tenants(id);
ALTER TABLE connector_patterns ADD COLUMN IF NOT EXISTS tenant_id TEXT DEFAULT 'default' REFERENCES tenants(id);

CREATE INDEX IF NOT EXISTS idx_banks_tenant ON banks(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tools_tenant ON mcp_tools(tenant_id);
CREATE INDEX IF NOT EXISTS idx_connectors_tenant ON connectors(tenant_id);
CREATE INDEX IF NOT EXISTS idx_metrics_tenant ON metrics(tenant_id);
CREATE INDEX IF NOT EXISTS idx_audit_tenant ON audit_log(tenant_id);

-- Agent Definitions
CREATE TABLE IF NOT EXISTS agent_definitions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id),
    agent_type TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    config JSONB DEFAULT '{}',
    llm_model TEXT DEFAULT 'claude-sonnet-4-20250514',
    confidence_threshold REAL DEFAULT 0.7,
    status TEXT DEFAULT 'active',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(tenant_id, agent_type, name)
);

-- Task Executions
CREATE TABLE IF NOT EXISTS task_executions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id),
    agent_id TEXT REFERENCES agent_definitions(id),
    task_type TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    input_data JSONB NOT NULL,
    output_data JSONB,
    error_message TEXT,
    progress INTEGER DEFAULT 0,
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 3,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_tenant ON task_executions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON task_executions(status);
CREATE INDEX IF NOT EXISTS idx_tasks_type ON task_executions(task_type);

-- LLM Usage Tracking
CREATE TABLE IF NOT EXISTS llm_usage (
    id BIGSERIAL PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id),
    agent_id TEXT REFERENCES agent_definitions(id),
    task_id TEXT REFERENCES task_executions(id),
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    cost_usd REAL NOT NULL,
    latency_ms INTEGER NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_llm_usage_tenant ON llm_usage(tenant_id);
CREATE INDEX IF NOT EXISTS idx_llm_usage_task ON llm_usage(task_id);

-- === Phase 3: Knowledge Base (pgvector) ===

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS kb_documents (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id),
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    bank_id TEXT REFERENCES banks(id),
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    metadata JSONB DEFAULT '{}',
    embedding vector(1536),
    tfidf_embedding vector(56),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(tenant_id, source_type, source_id)
);

CREATE INDEX IF NOT EXISTS idx_kb_tfidf_hnsw
    ON kb_documents USING hnsw (tfidf_embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);
CREATE INDEX IF NOT EXISTS idx_kb_fulltext
    ON kb_documents USING gin (to_tsvector('english', content));
CREATE INDEX IF NOT EXISTS idx_kb_tenant_bank ON kb_documents(tenant_id, bank_id);
CREATE INDEX IF NOT EXISTS idx_kb_source_type ON kb_documents(source_type);

ALTER TABLE connector_patterns ADD COLUMN IF NOT EXISTS embedding vector(1536);
ALTER TABLE connector_patterns ADD COLUMN IF NOT EXISTS tfidf_embedding vector(56);
