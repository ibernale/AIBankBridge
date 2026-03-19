import pino from 'pino';

const logger = pino({ name: 'embeddings', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * Banking domain vocabulary for TF-IDF vectorization.
 * Each dimension represents a banking concept.
 */
const BANKING_VOCABULARY = [
  // Account concepts
  'account', 'balance', 'deposit', 'withdraw', 'savings', 'checking', 'iban', 'bban',
  // Payment concepts
  'payment', 'transfer', 'transaction', 'remittance', 'wire', 'initiate', 'confirm', 'execute',
  // Card concepts
  'card', 'block', 'unblock', 'freeze', 'debit', 'credit', 'visa', 'mastercard',
  // Loan concepts
  'loan', 'mortgage', 'repayment', 'installment', 'interest', 'principal', 'schedule',
  // Customer concepts
  'customer', 'profile', 'kyc', 'identity', 'contact', 'address', 'email', 'phone',
  // Status concepts
  'status', 'active', 'pending', 'completed', 'failed', 'processing',
  // API concepts
  'list', 'get', 'create', 'update', 'delete', 'search', 'filter', 'paginate',
  // Financial concepts
  'amount', 'currency', 'rate', 'fee', 'tax', 'exchange', 'fx', 'quote',
];

/**
 * Converts text (endpoint path + summary + tags) into a fixed-dimension vector
 * based on term frequency against the banking vocabulary.
 */
export function textToVector(text: string): number[] {
  const lower = text.toLowerCase();
  const words = lower.split(/[\s/\-_{}().,:;]+/).filter(w => w.length > 1);

  return BANKING_VOCABULARY.map(term => {
    // Count exact matches
    const exactCount = words.filter(w => w === term).length;
    // Count partial matches (e.g., "accounts" matches "account")
    const partialCount = words.filter(w => w.startsWith(term) || term.startsWith(w)).length;
    // Weighted: exact match = 1.0, partial = 0.5
    return exactCount + partialCount * 0.5;
  });
}

/**
 * Compute cosine similarity between two vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dotProduct / denominator;
}

/**
 * Endpoint descriptor for similarity computation
 */
export interface EndpointDescriptor {
  id: string;
  bankId: string;
  path: string;
  method: string;
  summary: string;
  tags: string[];
  semanticCategory: string;
}

/**
 * Compute the text representation of an endpoint for vectorization.
 */
function endpointToText(ep: EndpointDescriptor): string {
  return `${ep.method} ${ep.path} ${ep.summary} ${ep.tags.join(' ')} ${ep.semanticCategory}`;
}

/**
 * EmbeddingIndex stores pre-computed vectors for fast similarity search.
 * In-memory implementation. For production, use pgvector.
 */
export class EmbeddingIndex {
  private vectors: Map<string, { endpoint: EndpointDescriptor; vector: number[] }> = new Map();

  /**
   * Add an endpoint to the index.
   */
  addEndpoint(endpoint: EndpointDescriptor): void {
    const text = endpointToText(endpoint);
    const vector = textToVector(text);
    this.vectors.set(endpoint.id, { endpoint, vector });
  }

  /**
   * Add multiple endpoints.
   */
  addEndpoints(endpoints: EndpointDescriptor[]): void {
    for (const ep of endpoints) {
      this.addEndpoint(ep);
    }
    logger.info({ count: endpoints.length }, 'Endpoints indexed');
  }

  /**
   * Find the most similar endpoints to a query string.
   */
  search(query: string, topK: number = 10, minSimilarity: number = 0.1): Array<{ endpoint: EndpointDescriptor; similarity: number }> {
    const queryVector = textToVector(query);

    const results: Array<{ endpoint: EndpointDescriptor; similarity: number }> = [];

    for (const { endpoint, vector } of this.vectors.values()) {
      const similarity = cosineSimilarity(queryVector, vector);
      if (similarity >= minSimilarity) {
        results.push({ endpoint, similarity });
      }
    }

    return results
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, topK);
  }

  /**
   * Find endpoints similar to a given endpoint across different banks.
   */
  findCrossBankEquivalents(endpointId: string, minSimilarity: number = 0.5): Array<{ endpoint: EndpointDescriptor; similarity: number }> {
    const source = this.vectors.get(endpointId);
    if (!source) return [];

    const results: Array<{ endpoint: EndpointDescriptor; similarity: number }> = [];

    for (const { endpoint, vector } of this.vectors.values()) {
      if (endpoint.id === endpointId) continue;
      if (endpoint.bankId === source.endpoint.bankId) continue; // Cross-bank only

      const similarity = cosineSimilarity(source.vector, vector);
      if (similarity >= minSimilarity) {
        results.push({ endpoint, similarity });
      }
    }

    return results.sort((a, b) => b.similarity - a.similarity);
  }

  /**
   * Get index statistics.
   */
  getStats(): { totalEndpoints: number; vectorDimension: number } {
    return {
      totalEndpoints: this.vectors.size,
      vectorDimension: BANKING_VOCABULARY.length,
    };
  }

  /**
   * Clear the index.
   */
  clear(): void {
    this.vectors.clear();
  }
}
