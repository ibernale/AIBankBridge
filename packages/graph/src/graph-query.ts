import pino from 'pino';
import type { Neo4jClient } from './neo4j-client.js';
import type { BankNode, EndpointNode, FieldNode, FieldMapping } from './types.js';

const logger = pino({ name: 'graph-query' });

export interface EndpointWithFields extends EndpointNode {
  fields: FieldNode[];
}

export interface EndpointMatch {
  endpoint: EndpointNode;
  bankName: string;
  similarityScore: number;
  mappingType: string;
}

export interface CategoryGroup {
  bankId: string;
  bankName: string;
  endpoints: EndpointNode[];
}

export interface GraphStats {
  banks: number;
  endpoints: number;
  fields: number;
  securitySchemes: number;
  semanticLinks: number;
  fieldMappings: number;
}

export class GraphQuery {
  constructor(private readonly client: Neo4jClient) {}

  async findEquivalentEndpoints(concept: string): Promise<EndpointMatch[]> {
    logger.debug({ concept }, 'Finding equivalent endpoints');

    const result = await this.client.runQuery(
      `MATCH (e:Endpoint)
       WHERE toLower(e.summary) CONTAINS toLower($concept)
          OR toLower(e.description) CONTAINS toLower($concept)
          OR toLower(e.semanticCategory) CONTAINS toLower($concept)
          OR any(tag IN e.tags WHERE toLower(tag) CONTAINS toLower($concept))
       MATCH (b:Bank)-[:EXPOSES]->(e)
       OPTIONAL MATCH (e)-[r:EQUIVALENT_TO|COMPOSED_OF]-(other:Endpoint)
       RETURN e, b.name AS bankName,
              coalesce(r.similarityScore, 1.0) AS similarityScore,
              coalesce(r.mappingType, 'equivalent') AS mappingType
       ORDER BY similarityScore DESC`,
      { concept },
    );

    return result.records.map((record) => {
      const node = record.get('e').properties as Record<string, unknown>;
      return {
        endpoint: {
          id: node['id'] as string,
          bankId: node['bankId'] as string,
          path: node['path'] as string,
          method: node['method'] as string,
          summary: node['summary'] as string,
          description: node['description'] as string,
          semanticCategory: node['semanticCategory'] as string,
          tags: node['tags'] as string[],
        },
        bankName: record.get('bankName') as string,
        similarityScore: typeof record.get('similarityScore') === 'object'
          ? (record.get('similarityScore') as { toNumber(): number }).toNumber()
          : (record.get('similarityScore') as number),
        mappingType: record.get('mappingType') as string,
      };
    });
  }

  async getFieldMappings(
    bank1Id: string,
    bank2Id: string,
    concept: string,
  ): Promise<FieldMapping[]> {
    logger.debug({ bank1Id, bank2Id, concept }, 'Getting field mappings');

    const result = await this.client.runQuery(
      `MATCH (b1:Bank {id: $bank1Id})-[:EXPOSES]->(e1:Endpoint)
       WHERE toLower(e1.summary) CONTAINS toLower($concept)
          OR toLower(e1.semanticCategory) CONTAINS toLower($concept)
       MATCH (b2:Bank {id: $bank2Id})-[:EXPOSES]->(e2:Endpoint)
       WHERE toLower(e2.summary) CONTAINS toLower($concept)
          OR toLower(e2.semanticCategory) CONTAINS toLower($concept)
       MATCH (e1)-[:HAS_FIELD]->(f1:Field)-[m:MAPS_TO]->(f2:Field)<-[:HAS_FIELD]-(e2)
       RETURN f1.id AS sourceFieldId,
              f2.id AS targetFieldId,
              m.transformationType AS transformationType,
              m.transformationConfig AS transformationConfig`,
      { bank1Id, bank2Id, concept },
    );

    return result.records.map((record) => ({
      sourceFieldId: record.get('sourceFieldId') as string,
      targetFieldId: record.get('targetFieldId') as string,
      transformationType: record.get('transformationType') as FieldMapping['transformationType'],
      transformationConfig: parseJsonSafe(record.get('transformationConfig') as string | null),
    }));
  }

  async getBankEndpoints(bankId: string): Promise<EndpointNode[]> {
    logger.debug({ bankId }, 'Getting bank endpoints');

    const result = await this.client.runQuery(
      `MATCH (b:Bank {id: $bankId})-[:EXPOSES]->(e:Endpoint)
       RETURN e
       ORDER BY e.semanticCategory, e.path`,
      { bankId },
    );

    return result.records.map((record) => {
      const node = record.get('e').properties as Record<string, unknown>;
      return {
        id: node['id'] as string,
        bankId: node['bankId'] as string,
        path: node['path'] as string,
        method: node['method'] as string,
        summary: node['summary'] as string,
        description: node['description'] as string,
        semanticCategory: node['semanticCategory'] as string,
        tags: node['tags'] as string[],
      };
    });
  }

  async getEndpointDetails(
    endpointId: string,
  ): Promise<EndpointWithFields | null> {
    logger.debug({ endpointId }, 'Getting endpoint details');

    const result = await this.client.runQuery(
      `MATCH (e:Endpoint {id: $endpointId})
       OPTIONAL MATCH (e)-[:HAS_FIELD]->(f:Field)
       RETURN e, collect(f) AS fields`,
      { endpointId },
    );

    if (result.records.length === 0) {
      return null;
    }

    const record = result.records[0]!;
    const node = record.get('e').properties as Record<string, unknown>;
    const fieldNodes = record.get('fields') as Array<{ properties: Record<string, unknown> }>;

    return {
      id: node['id'] as string,
      bankId: node['bankId'] as string,
      path: node['path'] as string,
      method: node['method'] as string,
      summary: node['summary'] as string,
      description: node['description'] as string,
      semanticCategory: node['semanticCategory'] as string,
      tags: node['tags'] as string[],
      fields: fieldNodes.map((fn) => ({
        id: fn.properties['id'] as string,
        endpointId: fn.properties['endpointId'] as string,
        name: fn.properties['name'] as string,
        type: fn.properties['type'] as string,
        location: fn.properties['location'] as FieldNode['location'],
        required: fn.properties['required'] as boolean,
      })),
    };
  }

  async getAllBanks(): Promise<BankNode[]> {
    const result = await this.client.runQuery(
      `MATCH (b:Bank) RETURN b ORDER BY b.name`,
    );

    return result.records.map((record) => {
      const node = record.get('b').properties as Record<string, unknown>;
      return {
        id: node['id'] as string,
        name: node['name'] as string,
        baseUrl: node['baseUrl'] as string,
        securityType: node['securityType'] as string,
      };
    });
  }

  async getSemanticCategories(): Promise<string[]> {
    const result = await this.client.runQuery(
      `MATCH (e:Endpoint)
       RETURN DISTINCT e.semanticCategory AS category
       ORDER BY category`,
    );

    return result.records.map(
      (record) => record.get('category') as string,
    );
  }

  async findEndpointsByCategory(
    category: string,
  ): Promise<CategoryGroup[]> {
    logger.debug({ category }, 'Finding endpoints by category');

    const result = await this.client.runQuery(
      `MATCH (b:Bank)-[:EXPOSES]->(e:Endpoint {semanticCategory: $category})
       RETURN b.id AS bankId, b.name AS bankName, collect(e) AS endpoints
       ORDER BY b.name`,
      { category },
    );

    return result.records.map((record) => {
      const endpointNodes = record.get('endpoints') as Array<{
        properties: Record<string, unknown>;
      }>;

      return {
        bankId: record.get('bankId') as string,
        bankName: record.get('bankName') as string,
        endpoints: endpointNodes.map((en) => ({
          id: en.properties['id'] as string,
          bankId: en.properties['bankId'] as string,
          path: en.properties['path'] as string,
          method: en.properties['method'] as string,
          summary: en.properties['summary'] as string,
          description: en.properties['description'] as string,
          semanticCategory: en.properties['semanticCategory'] as string,
          tags: en.properties['tags'] as string[],
        })),
      };
    });
  }

  async getGraphStats(): Promise<GraphStats> {
    const result = await this.client.runQuery(
      `OPTIONAL MATCH (b:Bank)
       WITH count(DISTINCT b) AS banks
       OPTIONAL MATCH (e:Endpoint)
       WITH banks, count(DISTINCT e) AS endpoints
       OPTIONAL MATCH (f:Field)
       WITH banks, endpoints, count(DISTINCT f) AS fields
       OPTIONAL MATCH (s:SecurityScheme)
       WITH banks, endpoints, fields, count(DISTINCT s) AS securitySchemes
       OPTIONAL MATCH ()-[sl:EQUIVALENT_TO|COMPOSED_OF]->()
       WITH banks, endpoints, fields, securitySchemes, count(sl) AS semanticLinks
       OPTIONAL MATCH ()-[fm:MAPS_TO]->()
       RETURN banks, endpoints, fields, securitySchemes, semanticLinks, count(fm) AS fieldMappings`,
    );

    const record = result.records[0]!;

    const toNumber = (val: unknown): number => {
      if (typeof val === 'object' && val !== null && 'toNumber' in val) {
        return (val as { toNumber(): number }).toNumber();
      }
      return val as number;
    };

    return {
      banks: toNumber(record.get('banks')),
      endpoints: toNumber(record.get('endpoints')),
      fields: toNumber(record.get('fields')),
      securitySchemes: toNumber(record.get('securitySchemes')),
      semanticLinks: toNumber(record.get('semanticLinks')),
      fieldMappings: toNumber(record.get('fieldMappings')),
    };
  }
}

function parseJsonSafe(
  value: string | null | undefined,
): Record<string, unknown> | undefined {
  if (!value) return undefined;
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}
