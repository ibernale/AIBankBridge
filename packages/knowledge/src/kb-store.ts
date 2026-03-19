import pg from 'pg';
import pino from 'pino';
import type { KBDocument, SearchResult, SearchOptions } from './types.js';

const logger = pino({ name: 'kb-store', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * PostgreSQL + pgvector backed knowledge base store.
 * Uses the same connection pattern as packages/runtime/src/db.ts.
 */
export class KBStore {
  private pool: pg.Pool;

  constructor(connectionString?: string) {
    this.pool = new pg.Pool({
      connectionString: connectionString ?? process.env['DATABASE_URL'] ?? 'postgresql://bankbridge:bankbridge-dev-2024@localhost:5435/bankbridge',
      max: 10,
      idleTimeoutMillis: 30000,
    });
    this.pool.on('error', (err: Error) => logger.error({ err }, 'KB pool error'));
  }

  private async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<pg.QueryResult<T>> {
    const start = Date.now();
    const result = await this.pool.query<T>(text, params);
    logger.debug({ query: text.slice(0, 80), rows: result.rowCount, ms: Date.now() - start }, 'KB query');
    return result;
  }

  // --- Document CRUD ---

  async upsertDocument(doc: KBDocument): Promise<void> {
    const tfidfStr = doc.tfidfEmbedding ? `[${doc.tfidfEmbedding.join(',')}]` : null;
    const denseStr = doc.embedding ? `[${doc.embedding.join(',')}]` : null;

    await this.query(
      `INSERT INTO kb_documents (id, tenant_id, source_type, source_id, bank_id, title, content, metadata, tfidf_embedding, embedding)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::vector, $10::vector)
       ON CONFLICT (tenant_id, source_type, source_id) DO UPDATE SET
         title = EXCLUDED.title,
         content = EXCLUDED.content,
         metadata = EXCLUDED.metadata,
         tfidf_embedding = EXCLUDED.tfidf_embedding,
         embedding = EXCLUDED.embedding,
         updated_at = NOW()`,
      [doc.id, doc.tenantId, doc.sourceType, doc.sourceId, doc.bankId,
       doc.title, doc.content, JSON.stringify(doc.metadata),
       tfidfStr, denseStr],
    );
  }

  async deleteDocumentsByBank(tenantId: string, bankId: string): Promise<number> {
    const result = await this.query(
      'DELETE FROM kb_documents WHERE tenant_id = $1 AND bank_id = $2',
      [tenantId, bankId],
    );
    return result.rowCount ?? 0;
  }

  async getDocumentsByBank(tenantId: string, bankId: string): Promise<KBDocument[]> {
    const result = await this.query(
      'SELECT * FROM kb_documents WHERE tenant_id = $1 AND bank_id = $2 ORDER BY title',
      [tenantId, bankId],
    );
    return result.rows.map(rowToDocument);
  }

  // --- Vector Search (TF-IDF) ---

  async searchVector(queryEmbedding: number[], tenantId: string, opts?: {
    bankId?: string;
    sourceType?: string;
    topK?: number;
    minScore?: number;
  }): Promise<SearchResult[]> {
    const vecStr = `[${queryEmbedding.join(',')}]`;
    const topK = opts?.topK ?? 10;
    const minScore = opts?.minScore ?? 0.3;

    const conditions = ['tenant_id = $2'];
    const params: unknown[] = [vecStr, tenantId];
    let idx = 3;

    if (opts?.bankId) {
      conditions.push(`bank_id = $${idx++}`);
      params.push(opts.bankId);
    }
    if (opts?.sourceType) {
      conditions.push(`source_type = $${idx++}`);
      params.push(opts.sourceType);
    }

    const result = await this.query(
      `SELECT *, 1 - (tfidf_embedding <=> $1::vector) AS score
       FROM kb_documents
       WHERE ${conditions.join(' AND ')}
         AND tfidf_embedding IS NOT NULL
       ORDER BY tfidf_embedding <=> $1::vector
       LIMIT ${topK}`,
      params,
    );

    return result.rows
      .filter((r: any) => r.score >= minScore)
      .map((r: any) => ({
        document: rowToDocument(r),
        score: r.score as number,
        matchType: 'tfidf' as const,
      }));
  }

  // --- Full-Text Search ---

  async searchFullText(query: string, tenantId: string, opts?: {
    bankId?: string;
    topK?: number;
  }): Promise<SearchResult[]> {
    const topK = opts?.topK ?? 10;
    const conditions = ['tenant_id = $2'];
    const params: unknown[] = [query, tenantId];
    let idx = 3;

    if (opts?.bankId) {
      conditions.push(`bank_id = $${idx++}`);
      params.push(opts.bankId);
    }

    const result = await this.query(
      `SELECT *, ts_rank(to_tsvector('english', content), plainto_tsquery('english', $1)) AS score
       FROM kb_documents
       WHERE ${conditions.join(' AND ')}
         AND to_tsvector('english', content) @@ plainto_tsquery('english', $1)
       ORDER BY score DESC
       LIMIT ${topK}`,
      params,
    );

    return result.rows.map((r: any) => ({
      document: rowToDocument(r),
      score: r.score as number,
      matchType: 'fulltext' as const,
    }));
  }

  // --- Hybrid Search (RRF) ---

  async hybridSearch(opts: SearchOptions): Promise<SearchResult[]> {
    const topK = opts.topK ?? 10;
    const { tenantId, query, bankId, sourceType } = opts;
    const useFullText = opts.useFullText !== false;

    // Get TF-IDF embedding for vector search
    const { textToVector } = await import('@bankbridge/graph');
    const queryVec = textToVector(query);

    // Run searches in parallel
    const [vectorResults, fullTextResults] = await Promise.all([
      this.searchVector(queryVec, tenantId, { bankId, sourceType, topK: topK * 2, minScore: 0.1 }),
      useFullText
        ? this.searchFullText(query, tenantId, { bankId, topK: topK * 2 })
        : Promise.resolve([]),
    ]);

    // Reciprocal Rank Fusion (k=60)
    const K = 60;
    const scores = new Map<string, { score: number; result: SearchResult }>();

    for (let i = 0; i < vectorResults.length; i++) {
      const r = vectorResults[i]!;
      const rrfScore = 1 / (K + i + 1);
      scores.set(r.document.id, { score: rrfScore, result: { ...r, matchType: 'hybrid' } });
    }

    for (let i = 0; i < fullTextResults.length; i++) {
      const r = fullTextResults[i]!;
      const rrfScore = 1 / (K + i + 1);
      const existing = scores.get(r.document.id);
      if (existing) {
        existing.score += rrfScore;
      } else {
        scores.set(r.document.id, { score: rrfScore, result: { ...r, matchType: 'hybrid' } });
      }
    }

    return [...scores.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map(({ score, result }) => ({ ...result, score }));
  }

  // --- Stats ---

  async getStats(tenantId: string): Promise<{
    totalDocuments: number;
    bySourceType: Record<string, number>;
    byBank: Record<string, number>;
  }> {
    const [totalResult, typeResult, bankResult] = await Promise.all([
      this.query('SELECT COUNT(*)::int AS count FROM kb_documents WHERE tenant_id = $1', [tenantId]),
      this.query(
        'SELECT source_type, COUNT(*)::int AS count FROM kb_documents WHERE tenant_id = $1 GROUP BY source_type',
        [tenantId],
      ),
      this.query(
        `SELECT b.name AS bank_name, COUNT(d.id)::int AS count
         FROM kb_documents d LEFT JOIN banks b ON d.bank_id = b.id
         WHERE d.tenant_id = $1 AND d.bank_id IS NOT NULL
         GROUP BY b.name`,
        [tenantId],
      ),
    ]);

    const bySourceType: Record<string, number> = {};
    for (const row of typeResult.rows as Array<{ source_type: string; count: number }>) {
      bySourceType[row.source_type] = row.count;
    }

    const byBank: Record<string, number> = {};
    for (const row of bankResult.rows as Array<{ bank_name: string; count: number }>) {
      byBank[row.bank_name] = row.count;
    }

    return {
      totalDocuments: (totalResult.rows[0] as any)?.count ?? 0,
      bySourceType,
      byBank,
    };
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

// --- Helpers ---

function rowToDocument(row: any): KBDocument {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    bankId: row.bank_id,
    title: row.title,
    content: row.content,
    metadata: row.metadata ?? {},
    embedding: row.embedding ? parseVector(row.embedding) : null,
    tfidfEmbedding: row.tfidf_embedding ? parseVector(row.tfidf_embedding) : null,
    createdAt: row.created_at,
  };
}

function parseVector(v: string | number[]): number[] {
  if (Array.isArray(v)) return v;
  // pgvector returns "[0.1,0.2,...]"
  return v.replace(/[\[\]]/g, '').split(',').map(Number);
}
