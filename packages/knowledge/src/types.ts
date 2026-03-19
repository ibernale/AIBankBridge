export type KBSourceType = 'openapi_endpoint' | 'openapi_spec_summary' | 'connector_pattern';

export interface KBDocument {
  id: string;
  tenantId: string;
  sourceType: KBSourceType;
  sourceId: string;
  bankId: string | null;
  title: string;
  content: string;
  metadata: Record<string, unknown>;
  embedding: number[] | null;       // 1536-dim dense (future)
  tfidfEmbedding: number[] | null;  // 56-dim TF-IDF
  createdAt: string;
}

export interface SearchResult {
  document: KBDocument;
  score: number;
  matchType: 'vector' | 'tfidf' | 'fulltext' | 'hybrid';
}

export interface SearchOptions {
  tenantId: string;
  query: string;
  bankId?: string;
  sourceType?: KBSourceType;
  topK?: number;          // default 10
  minScore?: number;      // default 0.3
  useFullText?: boolean;  // default true
}

export interface RAGContext {
  documents: SearchResult[];
  formattedContext: string;
  tokenEstimate: number;
}

export interface IndexingResult {
  documentsIndexed: number;
  documentsSkipped: number;
  embeddingType: 'dense' | 'tfidf';
  durationMs: number;
}

// KnowledgeBase interface is defined in @bankbridge/builder/agent-types
// RAGContextBuilder implements it
