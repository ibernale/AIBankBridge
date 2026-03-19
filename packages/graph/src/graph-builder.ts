import { v4 as uuidv4 } from 'uuid';
import pino from 'pino';
import type { Neo4jClient } from './neo4j-client.js';
import type {
  BankNode,
  EndpointNode,
  FieldNode,
  SecuritySchemeNode,
  SemanticLink,
  FieldMapping,
} from './types.js';

const logger = pino({ name: 'graph-builder' });

export class GraphBuilder {
  constructor(private readonly client: Neo4jClient) {}

  async addBank(bank: BankNode): Promise<BankNode> {
    await this.client.runQuery(
      `CREATE (b:Bank {
        id: $id,
        name: $name,
        baseUrl: $baseUrl,
        securityType: $securityType
      })`,
      {
        id: bank.id,
        name: bank.name,
        baseUrl: bank.baseUrl,
        securityType: bank.securityType,
      },
    );
    logger.info({ bankId: bank.id, name: bank.name }, 'Bank node created');
    return bank;
  }

  async addEndpoint(endpoint: EndpointNode): Promise<EndpointNode> {
    await this.client.runQuery(
      `MATCH (b:Bank {id: $bankId})
       CREATE (e:Endpoint {
         id: $id,
         bankId: $bankId,
         path: $path,
         method: $method,
         summary: $summary,
         description: $description,
         semanticCategory: $semanticCategory,
         tags: $tags
       })
       CREATE (b)-[:EXPOSES]->(e)`,
      {
        id: endpoint.id,
        bankId: endpoint.bankId,
        path: endpoint.path,
        method: endpoint.method,
        summary: endpoint.summary,
        description: endpoint.description,
        semanticCategory: endpoint.semanticCategory,
        tags: endpoint.tags,
      },
    );
    logger.info(
      { endpointId: endpoint.id, path: endpoint.path },
      'Endpoint node created',
    );
    return endpoint;
  }

  async addField(field: FieldNode): Promise<FieldNode> {
    await this.client.runQuery(
      `MATCH (e:Endpoint {id: $endpointId})
       CREATE (f:Field {
         id: $id,
         endpointId: $endpointId,
         name: $name,
         type: $type,
         location: $location,
         required: $required
       })
       CREATE (e)-[:HAS_FIELD]->(f)`,
      {
        id: field.id,
        endpointId: field.endpointId,
        name: field.name,
        type: field.type,
        location: field.location,
        required: field.required,
      },
    );
    logger.debug({ fieldId: field.id, name: field.name }, 'Field node created');
    return field;
  }

  async addSecurityScheme(
    scheme: SecuritySchemeNode,
  ): Promise<SecuritySchemeNode> {
    await this.client.runQuery(
      `MATCH (b:Bank {id: $bankId})
       CREATE (s:SecurityScheme {
         id: $id,
         bankId: $bankId,
         type: $type,
         config: $config
       })
       CREATE (b)-[:SECURED_BY]->(s)`,
      {
        id: scheme.id,
        bankId: scheme.bankId,
        type: scheme.type,
        config: JSON.stringify(scheme.config),
      },
    );
    logger.info(
      { schemeId: scheme.id, type: scheme.type },
      'SecurityScheme node created',
    );
    return scheme;
  }

  async addSemanticLink(link: SemanticLink): Promise<SemanticLink> {
    const relType =
      link.mappingType === 'composed' ? 'COMPOSED_OF' : 'EQUIVALENT_TO';

    await this.client.runQuery(
      `MATCH (src:Endpoint {id: $sourceEndpointId})
       MATCH (tgt:Endpoint {id: $targetEndpointId})
       CREATE (src)-[:${relType} {
         similarityScore: $similarityScore,
         mappingType: $mappingType
       }]->(tgt)`,
      {
        sourceEndpointId: link.sourceEndpointId,
        targetEndpointId: link.targetEndpointId,
        similarityScore: link.similarityScore,
        mappingType: link.mappingType,
      },
    );
    logger.info(
      {
        source: link.sourceEndpointId,
        target: link.targetEndpointId,
        type: relType,
      },
      'Semantic link created',
    );
    return link;
  }

  async addFieldMapping(mapping: FieldMapping): Promise<FieldMapping> {
    await this.client.runQuery(
      `MATCH (src:Field {id: $sourceFieldId})
       MATCH (tgt:Field {id: $targetFieldId})
       CREATE (src)-[:MAPS_TO {
         transformationType: $transformationType,
         transformationConfig: $transformationConfig
       }]->(tgt)`,
      {
        sourceFieldId: mapping.sourceFieldId,
        targetFieldId: mapping.targetFieldId,
        transformationType: mapping.transformationType,
        transformationConfig: JSON.stringify(
          mapping.transformationConfig ?? {},
        ),
      },
    );
    logger.info(
      {
        source: mapping.sourceFieldId,
        target: mapping.targetFieldId,
        type: mapping.transformationType,
      },
      'Field mapping created',
    );
    return mapping;
  }

  async buildFromInventory(
    bankId: string,
    endpoints: Array<{
      path: string;
      method: string;
      summary: string;
      description: string;
      semanticCategory: string;
      tags: string[];
      fields: Array<{
        name: string;
        type: string;
        location: 'path' | 'query' | 'body' | 'response';
        required: boolean;
      }>;
    }>,
    securityType: string,
  ): Promise<{ bank: BankNode; endpoints: EndpointNode[]; fields: FieldNode[] }> {
    logger.info(
      { bankId, endpointCount: endpoints.length },
      'Building graph from inventory',
    );

    const bank: BankNode = {
      id: bankId,
      name: bankId,
      baseUrl: '',
      securityType,
    };

    await this.addBank(bank);

    const createdEndpoints: EndpointNode[] = [];
    const createdFields: FieldNode[] = [];

    for (const ep of endpoints) {
      const endpoint: EndpointNode = {
        id: uuidv4(),
        bankId,
        path: ep.path,
        method: ep.method,
        summary: ep.summary,
        description: ep.description,
        semanticCategory: ep.semanticCategory,
        tags: ep.tags,
      };

      await this.addEndpoint(endpoint);
      createdEndpoints.push(endpoint);

      for (const f of ep.fields) {
        const field: FieldNode = {
          id: uuidv4(),
          endpointId: endpoint.id,
          name: f.name,
          type: f.type,
          location: f.location,
          required: f.required,
        };

        await this.addField(field);
        createdFields.push(field);
      }
    }

    logger.info(
      {
        bankId,
        endpoints: createdEndpoints.length,
        fields: createdFields.length,
      },
      'Inventory build complete',
    );

    return { bank, endpoints: createdEndpoints, fields: createdFields };
  }
}
