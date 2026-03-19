-- Migration 005: Fix REAL → NUMERIC for financial accuracy + connector_registry persistence
-- CRITICAL: REAL (float4) has only ~7 significant digits — unsuitable for cost/money columns.
-- Using NUMERIC ensures exact decimal arithmetic for cost_usd and latency aggregations.
-- Also adds connector_registry table so the in-memory registry survives restarts.
-- Idempotent: guarded by schema_migrations check

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 5) THEN

        -- Fix float precision in llm_usage ─────────────────────────────────────
        -- cost_usd: REAL → NUMERIC(12,6)  (max $999,999.999999 per call)
        ALTER TABLE llm_usage ALTER COLUMN cost_usd TYPE NUMERIC(12,6);

        -- Fix float precision in metrics ──────────────────────────────────────
        -- Latency percentiles: REAL → NUMERIC(10,3)  (up to 9,999,999.999 ms)
        ALTER TABLE metrics ALTER COLUMN latency_p50 TYPE NUMERIC(10,3);
        ALTER TABLE metrics ALTER COLUMN latency_p95 TYPE NUMERIC(10,3);
        ALTER TABLE metrics ALTER COLUMN latency_p99 TYPE NUMERIC(10,3);

        -- Fix float precision in connector_patterns ────────────────────────────
        -- confidence: REAL → NUMERIC(5,4)  (values 0.0000–1.0000)
        ALTER TABLE connector_patterns ALTER COLUMN confidence TYPE NUMERIC(5,4);

        -- Fix float precision in alert_rules ──────────────────────────────────
        -- threshold: REAL → NUMERIC(12,6)  (thresholds for arbitrary metrics)
        ALTER TABLE alert_rules ALTER COLUMN threshold TYPE NUMERIC(12,6);

        -- Connector registry persistence ───────────────────────────────────────
        -- Stores the full ConnectorRegistryEntry as JSONB so the runtime can
        -- hydrate its in-memory Map after a restart without re-registering every
        -- connector manually.
        CREATE TABLE IF NOT EXISTS connector_registry (
            id          TEXT NOT NULL,
            tool_name   TEXT NOT NULL,
            bank_id     TEXT NOT NULL,
            tenant_id   TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id),
            entry_data  JSONB NOT NULL,           -- serialized ConnectorRegistryEntry
            created_at  TIMESTAMPTZ DEFAULT NOW(),
            updated_at  TIMESTAMPTZ DEFAULT NOW(),
            PRIMARY KEY (tool_name, bank_id, tenant_id)
        );

        CREATE INDEX IF NOT EXISTS idx_reg_tenant  ON connector_registry(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_reg_tool    ON connector_registry(tool_name);
        CREATE INDEX IF NOT EXISTS idx_reg_id      ON connector_registry(id);

        -- RLS — each tenant only sees its own connector registrations
        ALTER TABLE connector_registry ENABLE ROW LEVEL SECURITY;

        CREATE POLICY tenant_isolation_registry ON connector_registry
            USING (tenant_id = current_setting('app.current_tenant_id', true));

        CREATE POLICY tenant_insert_registry ON connector_registry
            FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

        -- Record this migration
        INSERT INTO schema_migrations (version, name)
        VALUES (5, '005_numeric_precision_and_registry');

    END IF;
END $$;
