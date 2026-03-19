-- Migration 002: Agent infrastructure + tenant scoping
-- Idempotent: guarded by schema_migrations check

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 2) THEN

        -- Tenants table
        CREATE TABLE IF NOT EXISTS tenants (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            api_key_hash TEXT,
            status TEXT DEFAULT 'active',
            settings JSONB DEFAULT '{}',
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        );

        -- Default tenant for local development
        INSERT INTO tenants (id, name, status) VALUES
            ('default', 'Local Development', 'active')
        ON CONFLICT DO NOTHING;

        -- Add tenant_id to existing tables (nullable with default for backward compat)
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

        -- Agent definitions
        CREATE TABLE IF NOT EXISTS agent_definitions (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id),
            agent_type TEXT NOT NULL,               -- 'discovery' | 'intent' | 'builder'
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

        -- Task execution history
        CREATE TABLE IF NOT EXISTS task_executions (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id),
            agent_id TEXT REFERENCES agent_definitions(id),
            task_type TEXT NOT NULL,                 -- 'discover-bank' | 'build-connector' | 'deploy-connector'
            status TEXT DEFAULT 'pending',           -- 'pending' | 'active' | 'completed' | 'failed' | 'dead-letter'
            input_data JSONB NOT NULL,
            output_data JSONB,
            error_message TEXT,
            progress INTEGER DEFAULT 0,              -- 0-100
            attempts INTEGER DEFAULT 0,
            max_attempts INTEGER DEFAULT 3,
            started_at TIMESTAMPTZ,
            completed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_tasks_tenant ON task_executions(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_tasks_status ON task_executions(status);
        CREATE INDEX IF NOT EXISTS idx_tasks_type ON task_executions(task_type);

        -- LLM usage tracking (persist cost tracking across sessions)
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

        -- Record this migration
        INSERT INTO schema_migrations (version, name) VALUES (2, '002_agent_infrastructure');

    END IF;
END $$;
