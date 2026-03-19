-- Migration 001: Initial schema
-- Idempotent: uses IF NOT EXISTS throughout

CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TIMESTAMPTZ DEFAULT NOW()
);

-- Only run the rest if this migration hasn't been applied
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 1) THEN

        -- Environments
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

        -- Banks
        CREATE TABLE IF NOT EXISTS banks (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            api_manager_url TEXT,
            base_url TEXT,
            description TEXT,
            security_type TEXT NOT NULL,
            security_config JSONB DEFAULT '{}',
            status TEXT DEFAULT 'active',
            discovered_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        );

        -- Endpoints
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
            semantic_category TEXT,
            discovered_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE(bank_id, path, method)
        );

        CREATE INDEX IF NOT EXISTS idx_endpoints_bank ON bank_endpoints(bank_id);
        CREATE INDEX IF NOT EXISTS idx_endpoints_category ON bank_endpoints(semantic_category);

        -- MCP Tools
        CREATE TABLE IF NOT EXISTS mcp_tools (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            description TEXT NOT NULL,
            input_schema JSONB NOT NULL,
            output_schema JSONB,
            version INTEGER DEFAULT 1,
            status TEXT DEFAULT 'draft',
            created_by TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        );

        -- Connectors
        CREATE TABLE IF NOT EXISTS connectors (
            id TEXT PRIMARY KEY,
            mcp_tool_id TEXT NOT NULL REFERENCES mcp_tools(id),
            bank_id TEXT NOT NULL REFERENCES banks(id),
            execution_plan JSONB NOT NULL,
            field_mappings JSONB NOT NULL,
            security_config JSONB NOT NULL,
            generated_code_path TEXT,
            version INTEGER DEFAULT 1,
            status TEXT DEFAULT 'draft',
            environment TEXT DEFAULT 'dev' REFERENCES environments(id),
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE(mcp_tool_id, bank_id, environment)
        );

        CREATE INDEX IF NOT EXISTS idx_connectors_tool ON connectors(mcp_tool_id);
        CREATE INDEX IF NOT EXISTS idx_connectors_bank ON connectors(bank_id);

        -- Connector Patterns
        CREATE TABLE IF NOT EXISTS connector_patterns (
            id TEXT PRIMARY KEY,
            pattern_type TEXT NOT NULL,
            source_context JSONB NOT NULL,
            pattern_data JSONB NOT NULL,
            confidence REAL DEFAULT 0.5,
            usage_count INTEGER DEFAULT 0,
            last_used_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_patterns_type ON connector_patterns(pattern_type);
        CREATE INDEX IF NOT EXISTS idx_patterns_confidence ON connector_patterns(confidence DESC);

        -- Deployments
        CREATE TABLE IF NOT EXISTS deployments (
            id TEXT PRIMARY KEY,
            connector_id TEXT NOT NULL REFERENCES connectors(id),
            environment TEXT NOT NULL REFERENCES environments(id),
            version INTEGER NOT NULL,
            status TEXT DEFAULT 'pending',
            deployed_by TEXT,
            deployed_at TIMESTAMPTZ DEFAULT NOW(),
            rolled_back_at TIMESTAMPTZ,
            notes TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_deployments_env ON deployments(environment);

        -- Metrics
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

        CREATE INDEX IF NOT EXISTS idx_metrics_tool_bank ON metrics(mcp_tool_id, bank_id);
        CREATE INDEX IF NOT EXISTS idx_metrics_timestamp ON metrics(timestamp DESC);
        -- Composite index for common aggregation queries
        CREATE INDEX IF NOT EXISTS idx_metrics_tool_bank_ts ON metrics(mcp_tool_id, bank_id, timestamp DESC);

        -- Audit Log
        CREATE TABLE IF NOT EXISTS audit_log (
            id BIGSERIAL PRIMARY KEY,
            event_type TEXT NOT NULL,
            entity_type TEXT,
            entity_id TEXT,
            environment TEXT,
            actor TEXT,
            details JSONB,
            created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_audit_type ON audit_log(event_type);
        CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);
        CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_log(created_at DESC);

        -- Alert Rules
        CREATE TABLE IF NOT EXISTS alert_rules (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            mcp_tool_id TEXT,
            bank_id TEXT,
            metric_name TEXT NOT NULL,
            threshold REAL NOT NULL,
            comparison TEXT NOT NULL,
            window_minutes INTEGER DEFAULT 5,
            enabled BOOLEAN DEFAULT true,
            notification_channel TEXT DEFAULT 'console',
            created_at TIMESTAMPTZ DEFAULT NOW()
        );

        -- Record this migration
        INSERT INTO schema_migrations (version, name) VALUES (1, '001_initial_schema');

    END IF;
END $$;
