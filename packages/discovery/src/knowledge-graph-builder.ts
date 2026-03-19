import { v4 as uuid } from 'uuid';
import pino from 'pino';
import type { GraphBuilder, GraphQuery } from '@bankbridge/graph';
import type { BankEndpointInventory, ProgressCallback } from './types.js';

/** Combined interface: GraphBuilder (write) + getBankEndpoints (read) */
type IGraphService = GraphBuilder & Pick<GraphQuery, 'getBankEndpoints'>;

const logger = pino({ name: 'knowledge-graph-builder', level: process.env['LOG_LEVEL'] ?? 'info' });

export class KnowledgeGraphBuilder {
  constructor(private graphBuilder: IGraphService) {}

  async indexBank(
    inventory: BankEndpointInventory,
    onProgress?: ProgressCallback,
  ): Promise<void> {
    const { bankId, bankName, baseUrl, securitySchemes, endpoints } = inventory;

    // Add bank node
    onProgress?.({
      phase: 'building_graph',
      message: `Adding bank node: ${bankName}`,
      progress: 75,
      timestamp: new Date().toISOString(),
    });

    await this.graphBuilder.addBank({
      id: bankId,
      name: bankName,
      baseUrl,
      securityType: securitySchemes[0]?.type ?? 'unknown',
    });

    // Add security schemes
    for (const scheme of securitySchemes) {
      await this.graphBuilder.addSecurityScheme({
        id: uuid(),
        bankId,
        type: scheme.type,
        config: scheme.details,
      });
    }

    // Add endpoints and their fields
    let processed = 0;
    for (const endpoint of endpoints) {
      const endpointId = uuid();

      await this.graphBuilder.addEndpoint({
        id: endpointId,
        bankId,
        path: endpoint.path,
        method: endpoint.method,
        summary: endpoint.summary,
        description: endpoint.description ?? '',
        semanticCategory: endpoint.semanticCategory,
        tags: endpoint.tags,
      });

      // Extract fields from parameters
      for (const param of endpoint.parameters) {
        await this.graphBuilder.addField({
          id: uuid(),
          endpointId,
          name: param.name,
          type: param.type,
          location: param.in as 'path' | 'query' | 'body' | 'response',
          required: param.required,
        });
      }

      // Extract fields from request body schema
      if (endpoint.requestBodySchema) {
        const bodyFields = extractFieldsFromSchema(endpoint.requestBodySchema, 'body');
        for (const field of bodyFields) {
          await this.graphBuilder.addField({
            id: uuid(),
            endpointId,
            ...field,
          });
        }
      }

      // Extract fields from response schema
      if (endpoint.responseSchema) {
        const responseFields = extractFieldsFromSchema(endpoint.responseSchema, 'response');
        for (const field of responseFields) {
          await this.graphBuilder.addField({
            id: uuid(),
            endpointId,
            ...field,
          });
        }
      }

      processed++;
      if (processed % 5 === 0) {
        onProgress?.({
          phase: 'building_graph',
          message: `Indexed ${processed}/${endpoints.length} endpoints`,
          progress: 75 + Math.round((processed / endpoints.length) * 20),
          timestamp: new Date().toISOString(),
        });
      }
    }

    logger.info({ bankId, bankName, endpointCount: endpoints.length }, 'Bank indexed in knowledge graph');

    onProgress?.({
      phase: 'complete',
      message: `Knowledge graph updated: ${bankName} with ${endpoints.length} endpoints`,
      progress: 100,
      timestamp: new Date().toISOString(),
    });
  }

  async linkEquivalentEndpoints(
    bank1Id: string,
    bank2Id: string,
  ): Promise<number> {
    // Find endpoints in the same semantic category across both banks
    // and create EQUIVALENT_TO relationships based on semantic similarity
    const bank1Endpoints = await this.graphBuilder.getBankEndpoints(bank1Id);
    const bank2Endpoints = await this.graphBuilder.getBankEndpoints(bank2Id);

    let linkCount = 0;

    for (const ep1 of bank1Endpoints) {
      for (const ep2 of bank2Endpoints) {
        if (ep1.semanticCategory !== ep2.semanticCategory) continue;

        const score = computeSimilarity(ep1, ep2);
        if (score >= 0.5) {
          await this.graphBuilder.addSemanticLink({
            sourceEndpointId: ep1.id,
            targetEndpointId: ep2.id,
            similarityScore: score,
            mappingType: score >= 0.8 ? 'equivalent' : 'partial',
          });
          linkCount++;
        }
      }
    }

    logger.info({ bank1Id, bank2Id, linkCount }, 'Linked equivalent endpoints');
    return linkCount;
  }
}

function extractFieldsFromSchema(
  schema: Record<string, unknown>,
  location: 'body' | 'response',
): Array<{ name: string; type: string; location: 'body' | 'response'; required: boolean }> {
  const fields: Array<{ name: string; type: string; location: typeof location; required: boolean }> = [];
  const properties = schema['properties'] as Record<string, Record<string, unknown>> | undefined;
  const requiredList = (schema['required'] as string[]) ?? [];

  if (properties) {
    for (const [name, prop] of Object.entries(properties)) {
      fields.push({
        name,
        type: (prop['type'] as string) ?? 'object',
        location,
        required: requiredList.includes(name),
      });
    }
  }

  return fields;
}

interface EndpointInfo {
  id: string;
  path: string;
  method: string;
  summary: string;
  semanticCategory: string;
}

function computeSimilarity(ep1: EndpointInfo, ep2: EndpointInfo): number {
  let score = 0;

  // Same category gives base score
  if (ep1.semanticCategory === ep2.semanticCategory) score += 0.3;

  // Method match
  if (ep1.method === ep2.method) score += 0.2;

  // Path similarity (compare path segments)
  const segments1 = ep1.path.split('/').filter(Boolean);
  const segments2 = ep2.path.split('/').filter(Boolean);
  const commonSegments = segments1.filter(s =>
    segments2.some(s2 => s.toLowerCase() === s2.toLowerCase() || isPathParam(s) && isPathParam(s2))
  );
  const maxSegments = Math.max(segments1.length, segments2.length);
  if (maxSegments > 0) {
    score += 0.2 * (commonSegments.length / maxSegments);
  }

  // Summary similarity (simple word overlap)
  const words1 = new Set(ep1.summary.toLowerCase().split(/\W+/).filter(w => w.length > 2));
  const words2 = new Set(ep2.summary.toLowerCase().split(/\W+/).filter(w => w.length > 2));
  const intersection = [...words1].filter(w => words2.has(w)).length;
  const union = new Set([...words1, ...words2]).size;
  if (union > 0) {
    score += 0.3 * (intersection / union);
  }

  return Math.min(score, 1);
}

function isPathParam(segment: string): boolean {
  return segment.startsWith('{') || segment.startsWith(':');
}
