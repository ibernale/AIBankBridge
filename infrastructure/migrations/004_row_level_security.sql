-- Migration 004: Row-Level Security for multi-tenant isolation
-- CRITICAL: Ensures tenant data cannot be accessed cross-tenant even with direct DB access
-- Idempotent: guarded by schema_migrations check

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 4) THEN

        -- Create application role for RLS enforcement
        -- The app connects as 'bankbridge' user and sets current_tenant on each request

        -- Enable RLS on all tenant-scoped tables
        ALTER TABLE banks ENABLE ROW LEVEL SECURITY;
        ALTER TABLE mcp_tools ENABLE ROW LEVEL SECURITY;
        ALTER TABLE connectors ENABLE ROW LEVEL SECURITY;
        ALTER TABLE metrics ENABLE ROW LEVEL SECURITY;
        ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
        ALTER TABLE connector_patterns ENABLE ROW LEVEL SECURITY;
        ALTER TABLE agent_definitions ENABLE ROW LEVEL SECURITY;
        ALTER TABLE task_executions ENABLE ROW LEVEL SECURITY;
        ALTER TABLE llm_usage ENABLE ROW LEVEL SECURITY;
        ALTER TABLE kb_documents ENABLE ROW LEVEL SECURITY;

        -- RLS policies: each table filtered by current_setting('app.current_tenant_id')
        -- The app MUST call SET app.current_tenant_id = '<tenant>' on each connection checkout

        -- Banks
        CREATE POLICY tenant_isolation_banks ON banks
            USING (tenant_id = current_setting('app.current_tenant_id', true));
        CREATE POLICY tenant_insert_banks ON banks
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- MCP Tools
        CREATE POLICY tenant_isolation_tools ON mcp_tools
            USING (tenant_id = current_setting('app.current_tenant_id', true));
        CREATE POLICY tenant_insert_tools ON mcp_tools
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- Connectors
        CREATE POLICY tenant_isolation_connectors ON connectors
            USING (tenant_id = current_setting('app.current_tenant_id', true));
        CREATE POLICY tenant_insert_connectors ON connectors
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- Metrics
        CREATE POLICY tenant_isolation_metrics ON metrics
            USING (tenant_id = current_setting('app.current_tenant_id', true));
        CREATE POLICY tenant_insert_metrics ON metrics
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- Audit Log
        CREATE POLICY tenant_isolation_audit ON audit_log
            USING (tenant_id = current_setting('app.current_tenant_id', true));
        CREATE POLICY tenant_insert_audit ON audit_log
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- Connector Patterns
        CREATE POLICY tenant_isolation_patterns ON connector_patterns
            USING (tenant_id = current_setting('app.current_tenant_id', true));
        CREATE POLICY tenant_insert_patterns ON connector_patterns
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- Agent Definitions
        CREATE POLICY tenant_isolation_agents ON agent_definitions
            USING (tenant_id = current_setting('app.current_tenant_id', true));
        CREATE POLICY tenant_insert_agents ON agent_definitions
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- Task Executions
        CREATE POLICY tenant_isolation_tasks ON task_executions
            USING (tenant_id = current_setting('app.current_tenant_id', true));
        CREATE POLICY tenant_insert_tasks ON task_executions
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- LLM Usage
        CREATE POLICY tenant_isolation_llm ON llm_usage
            USING (tenant_id = current_setting('app.current_tenant_id', true));
        CREATE POLICY tenant_insert_llm ON llm_usage
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- KB Documents
        CREATE POLICY tenant_isolation_kb ON kb_documents
            USING (tenant_id = current_setting('app.current_tenant_id', true));
        CREATE POLICY tenant_insert_kb ON kb_documents
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- Tenants table: allow superuser/admin to read all, but each tenant only their own
        ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
        CREATE POLICY tenant_isolation_self ON tenants
            USING (id = current_setting('app.current_tenant_id', true));

        -- Record this migration
        INSERT INTO schema_migrations (version, name) VALUES (4, '004_row_level_security');

    END IF;
END $$;
