import type { SearchResult, RAGContext } from './types.js';
import type { KnowledgeBase } from '@bankbridge/builder';
import { KBStore } from './kb-store.js';
import { EmbeddingService } from './embedding-service.js';

/**
 * Builds RAG context for LLM prompt injection.
 * Implements the KnowledgeBase interface from @bankbridge/builder consumed by agents.
 */
export class RAGContextBuilder implements KnowledgeBase {
  private readonly store: KBStore;
  private readonly embeddings: EmbeddingService;

  constructor(store: KBStore, embeddings?: EmbeddingService) {
    this.store = store;
    this.embeddings = embeddings ?? new EmbeddingService();
  }

  /**
   * Search the knowledge base (KnowledgeBase interface).
   */
  async search(query: string, opts?: { bankId?: string; topK?: number }): Promise<Array<{ title: string; content: string; score: number }>> {
    const results = await this.store.hybridSearch({
      tenantId: 'default',
      query,
      bankId: opts?.bankId,
      topK: opts?.topK ?? 10,
    });
    return results.map(r => ({
      title: r.document.title,
      content: r.document.content,
      score: r.score,
    }));
  }

  /**
   * Build formatted RAG context for LLM injection (KnowledgeBase interface).
   */
  async buildRAGContext(query: string, opts?: {
    bankId?: string;
    maxTokens?: number;
    tenantId?: string;
  }): Promise<RAGContext> {
    const tenantId = opts?.tenantId ?? 'default';
    const maxTokens = opts?.maxTokens ?? 2000;

    const results = await this.store.hybridSearch({
      tenantId,
      query,
      bankId: opts?.bankId,
      topK: 15, // Fetch more, then trim by token budget
    });

    const formatted = this.formatForPrompt(results, maxTokens);
    const tokenEstimate = Math.ceil(formatted.length / 4);

    return {
      documents: results,
      formattedContext: formatted,
      tokenEstimate,
    };
  }

  /**
   * Format search results into an LLM-injectable context block.
   */
  private formatForPrompt(results: SearchResult[], maxTokens: number): string {
    if (results.length === 0) return '';

    const lines: string[] = ['<knowledge_context>'];
    let estimatedTokens = 10; // overhead for tags

    for (let i = 0; i < results.length; i++) {
      const { document, score } = results[i]!;
      const meta = document.metadata;

      let line: string;
      if (document.sourceType === 'openapi_endpoint') {
        const params = meta['parameterCount'] ? `, ${meta['parameterCount']} params` : '';
        line = `[${i + 1}] ${meta['bankName'] ?? 'Unknown'}: ${meta['method']} ${meta['path']} - ${document.title.split(' - ').pop()} (score: ${score.toFixed(2)}${params})`;
      } else if (document.sourceType === 'openapi_spec_summary') {
        line = `[${i + 1}] ${meta['bankName']} API: ${meta['endpointCount']} endpoints, categories: ${(meta['categories'] as string[])?.join(', ')} (score: ${score.toFixed(2)})`;
      } else {
        line = `[${i + 1}] Pattern: ${document.title} (score: ${score.toFixed(2)})`;
      }

      const lineTokens = Math.ceil(line.length / 4);
      if (estimatedTokens + lineTokens > maxTokens) break;

      lines.push(line);
      estimatedTokens += lineTokens;
    }

    lines.push('</knowledge_context>');
    return lines.join('\n');
  }
}
