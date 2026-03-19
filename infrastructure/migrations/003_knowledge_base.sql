-- Migration 003: Knowledge Base with pgvector
-- Idempotent: guarded by schema_migrations check

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 3) THEN

        -- Enable pgvector extension
        CREATE EXTENSION IF NOT EXISTS vector;

        -- Knowledge Base documents (indexed endpoints, specs, patterns)
        CREATE TABLE IF NOT EXISTS kb_documents (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id),
            source_type TEXT NOT NULL,         -- 'openapi_endpoint' | 'openapi_spec_summary' | 'connector_pattern'
            source_id TEXT NOT NULL,           -- bankId:method:path or pattern id
            bank_id TEXT REFERENCES banks(id),
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            metadata JSONB DEFAULT '{}',
            embedding vector(1536),            -- dense embeddings (future: dedicated model)
            tfidf_embedding vector(56),        -- TF-IDF from BANKING_VOCABULARY
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE(tenant_id, source_type, source_id)
        );

        -- HNSW index for TF-IDF vector search (primary search method)
        CREATE INDEX IF NOT EXISTS idx_kb_tfidf_hnsw
            ON kb_documents USING hnsw (tfidf_embedding vector_cosine_ops)
            WITH (m = 16, ef_construction = 64);

        -- GIN index for full-text search
        CREATE INDEX IF NOT EXISTS idx_kb_fulltext
            ON kb_documents USING gin (to_tsvector('english', content));

        -- Filtered lookups
        CREATE INDEX IF NOT EXISTS idx_kb_tenant_bank ON kb_documents(tenant_id, bank_id);
        CREATE INDEX IF NOT EXISTS idx_kb_source_type ON kb_documents(source_type);

        -- Add embedding columns to connector_patterns for pattern search
        ALTER TABLE connector_patterns ADD COLUMN IF NOT EXISTS embedding vector(1536);
        ALTER TABLE connector_patterns ADD COLUMN IF NOT EXISTS tfidf_embedding vector(56);

        -- Record this migration
        INSERT INTO schema_migrations (version, name) VALUES (3, '003_knowledge_base');

    END IF;
END $$;
