-- Migration 006: Connector Marketplace
-- Enables publishing, browsing, installing, and rating connectors

-- Marketplace connector listings
CREATE TABLE IF NOT EXISTS marketplace_connectors (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('accounts', 'payments', 'cards', 'loans', 'customer', 'multi')),
  author_tenant_id TEXT REFERENCES tenants(id),
  version TEXT NOT NULL DEFAULT '1.0.0',
  spec_data JSONB NOT NULL,          -- MCPToolSpec JSON
  readme TEXT DEFAULT '',
  bank_coverage TEXT[] DEFAULT '{}',  -- List of bank names this connector supports
  is_public BOOLEAN DEFAULT true,
  downloads INTEGER DEFAULT 0,
  rating_avg NUMERIC(3,2) DEFAULT 0,
  rating_count INTEGER DEFAULT 0,
  tags TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_category ON marketplace_connectors(category);
CREATE INDEX IF NOT EXISTS idx_marketplace_public ON marketplace_connectors(is_public) WHERE is_public = true;
CREATE INDEX IF NOT EXISTS idx_marketplace_rating ON marketplace_connectors(rating_avg DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_downloads ON marketplace_connectors(downloads DESC);

-- Marketplace installations (tenant → connector)
CREATE TABLE IF NOT EXISTS marketplace_installations (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  connector_id TEXT NOT NULL REFERENCES marketplace_connectors(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  installed_version TEXT NOT NULL,
  config JSONB DEFAULT '{}',
  installed_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(connector_id, tenant_id)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_installations_tenant ON marketplace_installations(tenant_id);

-- Marketplace ratings
CREATE TABLE IF NOT EXISTS marketplace_ratings (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  connector_id TEXT NOT NULL REFERENCES marketplace_connectors(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  score INTEGER NOT NULL CHECK (score >= 1 AND score <= 5),
  review TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(connector_id, tenant_id)
);

-- Enable RLS
ALTER TABLE marketplace_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace_ratings ENABLE ROW LEVEL SECURITY;

CREATE POLICY marketplace_installations_isolation ON marketplace_installations
  USING (tenant_id = current_setting('app.current_tenant_id', true));

CREATE POLICY marketplace_ratings_isolation ON marketplace_ratings
  USING (tenant_id = current_setting('app.current_tenant_id', true));

-- Seed marketplace with pre-built connectors from mock banks
INSERT INTO marketplace_connectors (name, description, category, version, spec_data, bank_coverage, tags, readme) VALUES
  ('list_accounts', 'List bank accounts for a customer with balance, status, and type information.', 'accounts', '1.0.0',
   '{"name":"list_accounts","description":"List bank accounts","inputSchema":{"type":"object","properties":{"customerId":{"type":"string"}},"required":[]},"outputSchema":{"type":"object","properties":{"accounts":{"type":"array"},"total":{"type":"number"}}}}',
   ARRAY['Nordic Bank', 'Atlantic Finance', 'Regional Savings', 'NeoBank360', 'Pacific Ledger'],
   ARRAY['accounts', 'balance', 'PSD2'], 'List all bank accounts for a customer. Supports filtering by status and account type.'),

  ('get_balance', 'Get real-time balance for a specific bank account.', 'accounts', '1.0.0',
   '{"name":"get_balance","description":"Get account balance","inputSchema":{"type":"object","properties":{"accountId":{"type":"string","description":"Account ID"}},"required":["accountId"]},"outputSchema":{"type":"object","properties":{"balance":{"type":"number"},"availableBalance":{"type":"number"},"currency":{"type":"string"}}}}',
   ARRAY['Nordic Bank', 'Atlantic Finance', 'Regional Savings', 'MediterraneoBank', 'CentralEuroBank', 'UrbanCredit', 'NeoBank360', 'Island Trust', 'Pacific Ledger', 'Traders Bank'],
   ARRAY['accounts', 'balance', 'real-time'], 'Get the current and available balance for a bank account. Supports all 10 connected banks.'),

  ('make_payment', 'Initiate a payment transfer between accounts (SEPA, domestic, or instant).', 'payments', '1.0.0',
   '{"name":"make_payment","description":"Initiate payment","inputSchema":{"type":"object","properties":{"debitAccountId":{"type":"string"},"creditorIban":{"type":"string"},"amount":{"type":"number"},"currency":{"type":"string"}},"required":["debitAccountId","creditorIban","amount","currency"]},"outputSchema":{"type":"object","properties":{"paymentId":{"type":"string"},"status":{"type":"string"}}}}',
   ARRAY['Nordic Bank', 'MediterraneoBank', 'CentralEuroBank'],
   ARRAY['payments', 'SEPA', 'transfer'], 'Initiate SEPA credit transfers or domestic payments. Supports SCA (Strong Customer Authentication) where required.'),

  ('list_cards', 'List debit and credit cards for a customer.', 'cards', '1.0.0',
   '{"name":"list_cards","description":"List cards","inputSchema":{"type":"object","properties":{"customerId":{"type":"string"}},"required":[]},"outputSchema":{"type":"object","properties":{"cards":{"type":"array"}}}}',
   ARRAY['Nordic Bank', 'NeoBank360', 'Atlantic Finance'],
   ARRAY['cards', 'debit', 'credit'], 'List all cards associated with a customer account. Includes card status, limits, and expiry.'),

  ('get_customer', 'Get customer profile including KYC status and contact details.', 'customer', '1.0.0',
   '{"name":"get_customer","description":"Get customer profile","inputSchema":{"type":"object","properties":{"customerId":{"type":"string"}},"required":["customerId"]},"outputSchema":{"type":"object","properties":{"firstName":{"type":"string"},"lastName":{"type":"string"},"email":{"type":"string"},"kycStatus":{"type":"string"}}}}',
   ARRAY['Nordic Bank', 'Atlantic Finance', 'Regional Savings', 'MediterraneoBank', 'CentralEuroBank', 'UrbanCredit', 'NeoBank360', 'Island Trust', 'Pacific Ledger', 'Traders Bank'],
   ARRAY['customer', 'KYC', 'profile'], 'Get customer profile with identity verification (KYC) status. Supports all 10 connected banks.')
ON CONFLICT DO NOTHING;
