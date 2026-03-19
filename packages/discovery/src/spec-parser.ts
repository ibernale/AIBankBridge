import pino from 'pino';
import type {
  DiscoveredEndpoint,
  EndpointParameter,
  DetectedSecurity,
} from './types.js';

const logger = pino({ name: 'spec-parser', level: process.env['LOG_LEVEL'] ?? 'info' });

const SEMANTIC_CATEGORIES: Record<string, string[]> = {
  accounts: ['account', 'balance', 'deposit', 'savings', 'checking'],
  payments: ['payment', 'transfer', 'transaction', 'payout', 'remittance', 'fx', 'quote'],
  cards: ['card', 'block', 'unblock', 'freeze'],
  loans: ['loan', 'mortgage', 'credit', 'repayment', 'schedule', 'installment'],
  customer: ['customer', 'profile', 'kyc', 'contact', 'identity', 'webhook'],
};

function categorizeEndpoint(path: string, summary: string, tags: string[]): string {
  const combined = `${path} ${summary} ${tags.join(' ')}`.toLowerCase();
  for (const [category, keywords] of Object.entries(SEMANTIC_CATEGORIES)) {
    if (keywords.some(kw => combined.includes(kw))) {
      return category;
    }
  }
  return 'other';
}

function resolveRef(ref: string, spec: Record<string, unknown>): Record<string, unknown> {
  const parts = ref.replace('#/', '').split('/');
  let current: unknown = spec;
  for (const part of parts) {
    if (current && typeof current === 'object') {
      current = (current as Record<string, unknown>)[part];
    }
  }
  return (current as Record<string, unknown>) ?? {};
}

function resolveSchema(schema: Record<string, unknown>, spec: Record<string, unknown>): Record<string, unknown> {
  if (schema['$ref']) {
    return resolveRef(schema['$ref'] as string, spec);
  }
  return schema;
}

export function parseOpenApi3(spec: Record<string, unknown>): {
  endpoints: DiscoveredEndpoint[];
  securitySchemes: DetectedSecurity[];
} {
  const paths = spec['paths'] as Record<string, Record<string, unknown>> | undefined;
  if (!paths) {
    logger.warn('No paths found in spec');
    return { endpoints: [], securitySchemes: [] };
  }

  const endpoints: DiscoveredEndpoint[] = [];

  for (const [path, pathItem] of Object.entries(paths)) {
    for (const [method, operationObj] of Object.entries(pathItem)) {
      if (['get', 'post', 'put', 'patch', 'delete'].indexOf(method) === -1) continue;

      const operation = operationObj as Record<string, unknown>;
      const tags = (operation['tags'] as string[]) ?? [];
      const summary = (operation['summary'] as string) ?? '';
      const description = (operation['description'] as string) ?? '';

      // Parse parameters
      const rawParams = (operation['parameters'] as Array<Record<string, unknown>>) ?? [];
      const parameters: EndpointParameter[] = rawParams.map(p => {
        const paramSchema = (p['schema'] as Record<string, unknown>) ?? {};
        return {
          name: p['name'] as string,
          in: p['in'] as EndpointParameter['in'],
          required: (p['required'] as boolean) ?? false,
          type: (paramSchema['type'] as string) ?? 'string',
          description: (p['description'] as string) ?? '',
        };
      });

      // Parse request body
      let requestBodySchema: Record<string, unknown> | null = null;
      const requestBody = operation['requestBody'] as Record<string, unknown> | undefined;
      if (requestBody) {
        const content = requestBody['content'] as Record<string, Record<string, unknown>> | undefined;
        if (content) {
          const jsonContent = content['application/json'] ?? content['application/xml'] ?? content['application/x-www-form-urlencoded'];
          if (jsonContent?.['schema']) {
            requestBodySchema = resolveSchema(jsonContent['schema'] as Record<string, unknown>, spec);
          }
        }
      }

      // Parse response schema
      let responseSchema: Record<string, unknown> | null = null;
      const responses = operation['responses'] as Record<string, Record<string, unknown>> | undefined;
      if (responses) {
        const successResponse = responses['200'] ?? responses['201'] ?? responses['202'];
        if (successResponse) {
          const content = successResponse['content'] as Record<string, Record<string, unknown>> | undefined;
          if (content) {
            const jsonContent = content['application/json'] ?? content['application/xml'];
            if (jsonContent?.['schema']) {
              responseSchema = resolveSchema(jsonContent['schema'] as Record<string, unknown>, spec);
            }
          }
        }
      }

      // Detect security schemes for this endpoint
      const operationSecurity = (operation['security'] as Array<Record<string, string[]>>) ??
        (spec['security'] as Array<Record<string, string[]>>) ?? [];
      const securitySchemeNames = operationSecurity.flatMap(s => Object.keys(s));

      endpoints.push({
        path,
        method: method.toUpperCase(),
        summary,
        description,
        parameters,
        requestBodySchema,
        responseSchema,
        securitySchemes: securitySchemeNames,
        tags,
        semanticCategory: categorizeEndpoint(path, summary, tags),
      });
    }
  }

  // Parse security schemes
  const securitySchemes = parseSecuritySchemes(spec);

  logger.info({ endpointCount: endpoints.length }, 'Parsed OpenAPI 3.x spec');
  return { endpoints, securitySchemes };
}

function parseSecuritySchemes(spec: Record<string, unknown>): DetectedSecurity[] {
  const components = spec['components'] as Record<string, unknown> | undefined;
  const schemes = components?.['securitySchemes'] as Record<string, Record<string, unknown>> | undefined;
  if (!schemes) return [];

  const detected: DetectedSecurity[] = [];
  for (const [name, scheme] of Object.entries(schemes)) {
    const type = scheme['type'] as string;
    if (type === 'oauth2') {
      const flows = scheme['flows'] as Record<string, Record<string, unknown>>;
      for (const [flowType, flowConfig] of Object.entries(flows)) {
        detected.push({
          type: `oauth2_${flowType === 'clientCredentials' ? 'client_credentials' : flowType}`,
          details: {
            name,
            flowType,
            tokenUrl: flowConfig['tokenUrl'],
            authorizationUrl: flowConfig['authorizationUrl'],
            scopes: flowConfig['scopes'] ? Object.keys(flowConfig['scopes'] as Record<string, string>) : [],
          },
        });
      }
    } else if (type === 'http') {
      const httpScheme = scheme['scheme'] as string;
      detected.push({
        type: httpScheme === 'bearer' ? 'jwt_bearer' : 'basic',
        details: { name, scheme: httpScheme, bearerFormat: scheme['bearerFormat'] },
      });
    } else if (type === 'apiKey') {
      detected.push({
        type: 'api_key',
        details: {
          name,
          in: scheme['in'],
          paramName: scheme['name'],
        },
      });
    } else if (type === 'mutualTLS') {
      detected.push({ type: 'mtls', details: { name } });
    }
  }

  return detected;
}

export function parseGraphQLSpec(spec: Record<string, unknown>): {
  endpoints: DiscoveredEndpoint[];
  securitySchemes: DetectedSecurity[];
} {
  // For GraphQL, the spec describes a single /graphql endpoint
  // We parse the documented operations from the spec description
  const paths = spec['paths'] as Record<string, Record<string, unknown>> | undefined;
  const endpoints: DiscoveredEndpoint[] = [];

  if (paths) {
    for (const [path, pathItem] of Object.entries(paths)) {
      if (path.includes('graphql')) {
        endpoints.push({
          path,
          method: 'POST',
          summary: 'GraphQL endpoint',
          description: 'Accepts GraphQL queries and mutations',
          parameters: [],
          requestBodySchema: { type: 'object', properties: { query: { type: 'string' }, variables: { type: 'object' } } },
          responseSchema: { type: 'object', properties: { data: { type: 'object' }, errors: { type: 'array' } } },
          securitySchemes: [],
          tags: ['GraphQL'],
          semanticCategory: 'other',
        });
      }
    }
  }

  const securitySchemes = parseSecuritySchemes(spec);
  return { endpoints, securitySchemes };
}

export function detectSpecFormat(spec: Record<string, unknown>): 'openapi3' | 'swagger2' | 'graphql' | 'unknown' {
  if (spec['openapi'] && (spec['openapi'] as string).startsWith('3.')) return 'openapi3';
  if (spec['swagger'] && (spec['swagger'] as string).startsWith('2.')) return 'swagger2';
  if (spec['paths']) {
    const paths = spec['paths'] as Record<string, Record<string, unknown>>;
    if (Object.keys(paths).some(p => p.includes('graphql'))) return 'graphql';
    return 'openapi3'; // assume openapi3 if paths exist
  }
  return 'unknown';
}
