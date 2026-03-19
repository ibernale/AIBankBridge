-- Migration 007: API Drift Detection & Auto-Healing
-- Tracks bank API spec changes and detects breaking changes

-- Bank spec version history — stores OpenAPI spec snapshots for diff
CREATE TABLE IF NOT EXISTS bank_spec_versions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  bank_id TEXT NOT NULL,
  spec_hash TEXT NOT NULL,
  spec_data JSONB NOT NULL,
  endpoint_count INTEGER DEFAULT 0,
  version INTEGER DEFAULT 1,
  detected_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bank_spec_versions_bank ON bank_spec_versions(bank_id, detected_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bank_spec_versions_hash ON bank_spec_versions(bank_id, spec_hash);

-- API drift events — tracks detected changes between spec versions
CREATE TABLE IF NOT EXISTS api_drift_events (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  bank_id TEXT NOT NULL,
  connector_id TEXT,
  drift_type TEXT NOT NULL CHECK (drift_type IN (
    'endpoint_removed', 'endpoint_added', 'field_removed', 'field_renamed',
    'field_type_changed', 'required_field_added', 'auth_changed',
    'response_schema_changed', 'parameter_changed'
  )),
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  details JSONB NOT NULL DEFAULT '{}',
  suggested_fix TEXT,
  first_detected_at TIMESTAMPTZ DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  auto_fix_applied BOOLEAN DEFAULT false,
  tenant_id TEXT DEFAULT 'default'
);

CREATE INDEX IF NOT EXISTS idx_drift_events_bank ON api_drift_events(bank_id);
CREATE INDEX IF NOT EXISTS idx_drift_events_unresolved ON api_drift_events(bank_id) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_drift_events_severity ON api_drift_events(severity);
