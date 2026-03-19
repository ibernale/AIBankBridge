import { textToVector } from '@bankbridge/graph';

/**
 * Generates embeddings for KB documents.
 *
 * Primary: TF-IDF 56-dim from BANKING_VOCABULARY (no external deps).
 * Future: Dense 1536-dim via dedicated embedding model.
 */
export class EmbeddingService {
  /**
   * Generate TF-IDF embedding from text.
   * Uses the banking-domain vocabulary from @bankbridge/graph.
   */
  generateTfidfEmbedding(text: string): number[] {
    return textToVector(text);
  }

  /**
   * Generate dense embedding (future: local ONNX model or API).
   * Returns null — column reserved for future use.
   */
  async generateDenseEmbedding(_text: string): Promise<number[] | null> {
    return null;
  }

  /**
   * Generate both embedding types for a document.
   */
  async generateEmbeddings(text: string): Promise<{
    dense: number[] | null;
    tfidf: number[];
  }> {
    const tfidf = this.generateTfidfEmbedding(text);
    const dense = await this.generateDenseEmbedding(text);
    return { dense, tfidf };
  }

  /**
   * Compose searchable text from endpoint data.
   */
  endpointToText(endpoint: {
    method: string;
    path: string;
    summary?: string;
    description?: string;
    tags?: string[];
    semanticCategory?: string;
    parameters?: Array<{ name: string }>;
    responseFields?: string[];
  }): string {
    const parts = [
      `${endpoint.method} ${endpoint.path}`,
      endpoint.summary,
      endpoint.description,
      endpoint.tags?.join(' '),
      endpoint.semanticCategory,
      endpoint.parameters?.map(p => p.name).join(' '),
      endpoint.responseFields?.join(' '),
    ].filter(Boolean);
    return parts.join(' | ');
  }
}
