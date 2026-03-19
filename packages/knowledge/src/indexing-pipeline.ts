import { v4 as uuidv4 } from 'uuid';
import pino from 'pino';
import type { KBDocument, IndexingResult } from './types.js';
import { EmbeddingService } from './embedding-service.js';
import { KBStore } from './kb-store.js';

const logger = pino({ name: 'indexing-pipeline', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * Inventory shape from @bankbridge/discovery (duplicated to avoid hard dep).
 */
interface BankEndpointInventory {
  bankId: string;
  bankName: string;
  baseUrl: string;
  endpoints: Array<{
    path: string;
    method: string;
    summary: string;
    description?: string;
    tags: string[];
    semanticCategory: string;
    parameters: Array<{ name: string; in: string; required: boolean }>;
    requestBodySchema?: Record<string, unknown>;
    responseSchema?: Record<string, unknown>;
  }>;
  securitySchemes: Array<{ type: string }>;
  categories: string[];
  endpointCount: number;
}

export class IndexingPipeline {
  private readonly store: KBStore;
  private readonly embeddings: EmbeddingService;

  constructor(store: KBStore, embeddings?: EmbeddingService) {
    this.store = store;
    this.embeddings = embeddings ?? new EmbeddingService();
  }

  /**
   * Index all endpoints from a discovered bank inventory.
   */
  async indexBankInventory(tenantId: string, inventory: BankEndpointInventory): Promise<IndexingResult> {
    const start = Date.now();
    let indexed = 0;
    let skipped = 0;

    logger.info({ bankId: inventory.bankId, bankName: inventory.bankName, endpoints: inventory.endpointCount },
      'Indexing bank inventory');

    // 1. Index each endpoint
    for (const ep of inventory.endpoints) {
      try {
        const text = this.embeddings.endpointToText({
          method: ep.method,
          path: ep.path,
          summary: ep.summary,
          description: ep.description,
          tags: ep.tags,
          semanticCategory: ep.semanticCategory,
          parameters: ep.parameters,
          responseFields: this.extractResponseFields(ep.responseSchema),
        });

        const { tfidf } = await this.embeddings.generateEmbeddings(text);
        const sourceId = `${inventory.bankId}:${ep.method}:${ep.path}`;

        const doc: KBDocument = {
          id: uuidv4(),
          tenantId,
          sourceType: 'openapi_endpoint',
          sourceId,
          bankId: inventory.bankId,
          title: `${ep.method} ${ep.path} - ${ep.summary}`,
          content: text,
          metadata: {
            method: ep.method,
            path: ep.path,
            category: ep.semanticCategory,
            tags: ep.tags,
            bankName: inventory.bankName,
            parameterCount: ep.parameters.length,
            hasRequestBody: !!ep.requestBodySchema,
          },
          embedding: null,
          tfidfEmbedding: tfidf,
          createdAt: new Date().toISOString(),
        };

        await this.store.upsertDocument(doc);
        indexed++;
      } catch (err) {
        logger.warn({ endpoint: `${ep.method} ${ep.path}`, err }, 'Failed to index endpoint');
        skipped++;
      }
    }

    // 2. Index a spec summary document
    try {
      await this.indexSpecSummary(tenantId, inventory);
      indexed++;
    } catch {
      skipped++;
    }

    const durationMs = Date.now() - start;
    logger.info({ bankId: inventory.bankId, indexed, skipped, durationMs }, 'Bank indexing complete');

    return { documentsIndexed: indexed, documentsSkipped: skipped, embeddingType: 'tfidf', durationMs };
  }

  /**
   * Index a summary of the entire bank API surface.
   */
  private async indexSpecSummary(tenantId: string, inventory: BankEndpointInventory): Promise<void> {
    const securityTypes = inventory.securitySchemes.map(s => s.type).join(', ');
    const content = [
      `Bank: ${inventory.bankName}`,
      `Base URL: ${inventory.baseUrl}`,
      `Endpoints: ${inventory.endpointCount}`,
      `Categories: ${inventory.categories.join(', ')}`,
      `Security: ${securityTypes || 'none'}`,
      `Endpoint paths: ${inventory.endpoints.map(e => `${e.method} ${e.path}`).join(', ')}`,
    ].join(' | ');

    const { tfidf } = await this.embeddings.generateEmbeddings(content);

    await this.store.upsertDocument({
      id: uuidv4(),
      tenantId,
      sourceType: 'openapi_spec_summary',
      sourceId: inventory.bankId,
      bankId: inventory.bankId,
      title: `${inventory.bankName} API Summary`,
      content,
      metadata: {
        bankName: inventory.bankName,
        baseUrl: inventory.baseUrl,
        endpointCount: inventory.endpointCount,
        categories: inventory.categories,
        securityTypes: inventory.securitySchemes.map(s => s.type),
      },
      embedding: null,
      tfidfEmbedding: tfidf,
      createdAt: new Date().toISOString(),
    });
  }

  /**
   * Extract field names from a JSON schema response (first 2 levels).
   */
  private extractResponseFields(schema?: Record<string, unknown>): string[] {
    if (!schema) return [];
    const fields: string[] = [];
    const props = (schema['properties'] ?? {}) as Record<string, unknown>;
    for (const [key, val] of Object.entries(props)) {
      fields.push(key);
      // Second level
      const nested = (val as Record<string, unknown>)?.['properties'] as Record<string, unknown> | undefined;
      if (nested) {
        for (const nestedKey of Object.keys(nested)) {
          fields.push(`${key}.${nestedKey}`);
        }
      }
    }
    return fields.slice(0, 20); // Cap to avoid huge texts
  }
}
