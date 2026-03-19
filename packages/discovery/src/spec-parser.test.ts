import { describe, it, expect } from 'vitest';
import { detectSpecFormat, parseOpenApi3, parseGraphQLSpec } from './spec-parser.js';

describe('detectSpecFormat', () => {
  it("returns 'openapi3' for spec with openapi: '3.0.3'", () => {
    const spec = { openapi: '3.0.3', info: { title: 'Test', version: '1.0' }, paths: {} };
    expect(detectSpecFormat(spec)).toBe('openapi3');
  });

  it("returns 'openapi3' for spec with openapi: '3.1.0'", () => {
    const spec = { openapi: '3.1.0', info: { title: 'Test', version: '1.0' }, paths: {} };
    expect(detectSpecFormat(spec)).toBe('openapi3');
  });

  it("returns 'swagger2' for spec with swagger: '2.0'", () => {
    const spec = { swagger: '2.0', info: { title: 'Test', version: '1.0' }, paths: {} };
    expect(detectSpecFormat(spec)).toBe('swagger2');
  });

  it("returns 'graphql' for spec with a graphql path", () => {
    const spec = { paths: { '/graphql': { post: {} } } };
    expect(detectSpecFormat(spec)).toBe('graphql');
  });

  it("returns 'unknown' for empty spec", () => {
    expect(detectSpecFormat({})).toBe('unknown');
  });

  it("returns 'openapi3' for spec with paths but no version field", () => {
    const spec = { paths: { '/accounts': { get: {} } } };
    expect(detectSpecFormat(spec)).toBe('openapi3');
  });
});

describe('parseOpenApi3', () => {
  it('parses a minimal OpenAPI 3 spec with 2 endpoints', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {
        '/accounts': {
          get: {
            summary: 'List accounts',
            tags: ['Accounts'],
          },
        },
        '/payments': {
          post: {
            summary: 'Create payment',
            tags: ['Payments'],
          },
        },
      },
    };

    const result = parseOpenApi3(spec);
    expect(result.endpoints).toHaveLength(2);
    expect(result.endpoints[0]!.path).toBe('/accounts');
    expect(result.endpoints[0]!.method).toBe('GET');
    expect(result.endpoints[1]!.path).toBe('/payments');
    expect(result.endpoints[1]!.method).toBe('POST');
  });

  it('correctly extracts method, path, summary, and parameters', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {
        '/accounts/{accountId}': {
          get: {
            summary: 'Get account by ID',
            description: 'Retrieve a single account',
            tags: ['Accounts'],
            parameters: [
              {
                name: 'accountId',
                in: 'path',
                required: true,
                schema: { type: 'string' },
                description: 'The account identifier',
              },
              {
                name: 'fields',
                in: 'query',
                required: false,
                schema: { type: 'string' },
                description: 'Comma-separated list of fields',
              },
            ],
          },
        },
      },
    };

    const result = parseOpenApi3(spec);
    expect(result.endpoints).toHaveLength(1);

    const endpoint = result.endpoints[0]!;
    expect(endpoint.method).toBe('GET');
    expect(endpoint.path).toBe('/accounts/{accountId}');
    expect(endpoint.summary).toBe('Get account by ID');
    expect(endpoint.description).toBe('Retrieve a single account');
    expect(endpoint.parameters).toHaveLength(2);

    const pathParam = endpoint.parameters[0]!;
    expect(pathParam.name).toBe('accountId');
    expect(pathParam.in).toBe('path');
    expect(pathParam.required).toBe(true);
    expect(pathParam.type).toBe('string');
    expect(pathParam.description).toBe('The account identifier');

    const queryParam = endpoint.parameters[1]!;
    expect(queryParam.name).toBe('fields');
    expect(queryParam.in).toBe('query');
    expect(queryParam.required).toBe(false);
  });

  it('correctly extracts oauth2 security scheme', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {},
      components: {
        securitySchemes: {
          bankOAuth: {
            type: 'oauth2',
            flows: {
              clientCredentials: {
                tokenUrl: 'https://auth.bank.com/token',
                scopes: {
                  'accounts:read': 'Read accounts',
                  'payments:write': 'Create payments',
                },
              },
            },
          },
        },
      },
    };

    const result = parseOpenApi3(spec);
    expect(result.securitySchemes).toHaveLength(1);
    expect(result.securitySchemes[0]!.type).toBe('oauth2_client_credentials');
    expect(result.securitySchemes[0]!.details['tokenUrl']).toBe('https://auth.bank.com/token');
    expect(result.securitySchemes[0]!.details['scopes']).toEqual(['accounts:read', 'payments:write']);
  });

  it('correctly extracts apiKey security scheme', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {},
      components: {
        securitySchemes: {
          apiKeyAuth: {
            type: 'apiKey',
            in: 'header',
            name: 'X-API-Key',
          },
        },
      },
    };

    const result = parseOpenApi3(spec);
    expect(result.securitySchemes).toHaveLength(1);
    expect(result.securitySchemes[0]!.type).toBe('api_key');
    expect(result.securitySchemes[0]!.details['in']).toBe('header');
    expect(result.securitySchemes[0]!.details['paramName']).toBe('X-API-Key');
  });

  it('correctly extracts http bearer security scheme', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {},
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    };

    const result = parseOpenApi3(spec);
    expect(result.securitySchemes).toHaveLength(1);
    expect(result.securitySchemes[0]!.type).toBe('jwt_bearer');
    expect(result.securitySchemes[0]!.details['bearerFormat']).toBe('JWT');
  });

  it('correctly extracts http basic security scheme', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {},
      components: {
        securitySchemes: {
          basicAuth: {
            type: 'http',
            scheme: 'basic',
          },
        },
      },
    };

    const result = parseOpenApi3(spec);
    expect(result.securitySchemes).toHaveLength(1);
    expect(result.securitySchemes[0]!.type).toBe('basic');
    expect(result.securitySchemes[0]!.details['scheme']).toBe('basic');
  });

  it('correctly extracts mutualTLS security scheme', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {},
      components: {
        securitySchemes: {
          mtlsAuth: {
            type: 'mutualTLS',
          },
        },
      },
    };

    const result = parseOpenApi3(spec);
    expect(result.securitySchemes).toHaveLength(1);
    expect(result.securitySchemes[0]!.type).toBe('mtls');
    expect(result.securitySchemes[0]!.details['name']).toBe('mtlsAuth');
  });

  it('correctly categorizes endpoints by semantic category', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {
        '/accounts': { get: { summary: 'List accounts', tags: [] } },
        '/payments/transfer': { post: { summary: 'Initiate transfer', tags: [] } },
        '/cards/{cardId}/freeze': { post: { summary: 'Freeze card', tags: [] } },
        '/loans/{loanId}/schedule': { get: { summary: 'Get loan installment schedule', tags: [] } },
        '/customers/{id}/profile': { get: { summary: 'Get customer profile', tags: [] } },
        '/health': { get: { summary: 'Health check', tags: [] } },
      },
    };

    const result = parseOpenApi3(spec);
    const categories = Object.fromEntries(
      result.endpoints.map(e => [e.path, e.semanticCategory]),
    );

    expect(categories['/accounts']).toBe('accounts');
    expect(categories['/payments/transfer']).toBe('payments');
    expect(categories['/cards/{cardId}/freeze']).toBe('cards');
    expect(categories['/loans/{loanId}/schedule']).toBe('loans');
    expect(categories['/customers/{id}/profile']).toBe('customer');
    expect(categories['/health']).toBe('other');
  });

  it('handles specs with no paths gracefully', () => {
    const spec = { openapi: '3.0.3', info: { title: 'Empty', version: '1.0' } };
    const result = parseOpenApi3(spec);
    expect(result.endpoints).toEqual([]);
    expect(result.securitySchemes).toEqual([]);
  });

  it('resolves $ref references in schemas', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {
        '/accounts': {
          post: {
            summary: 'Create account',
            tags: [],
            requestBody: {
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CreateAccountRequest' },
                },
              },
            },
            responses: {
              '201': {
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/Account' },
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          CreateAccountRequest: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              currency: { type: 'string' },
            },
          },
          Account: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              balance: { type: 'number' },
            },
          },
        },
      },
    };

    const result = parseOpenApi3(spec);
    const endpoint = result.endpoints[0]!;

    expect(endpoint.requestBodySchema).toEqual({
      type: 'object',
      properties: {
        name: { type: 'string' },
        currency: { type: 'string' },
      },
    });

    expect(endpoint.responseSchema).toEqual({
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        balance: { type: 'number' },
      },
    });
  });

  it('extracts inline request body and response schemas', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {
        '/payments': {
          post: {
            summary: 'Create payment',
            tags: [],
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      amount: { type: 'number' },
                      currency: { type: 'string' },
                    },
                  },
                },
              },
            },
            responses: {
              '200': {
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        paymentId: { type: 'string' },
                        status: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };

    const result = parseOpenApi3(spec);
    const endpoint = result.endpoints[0]!;

    expect(endpoint.requestBodySchema).toEqual({
      type: 'object',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string' },
      },
    });

    expect(endpoint.responseSchema).toEqual({
      type: 'object',
      properties: {
        paymentId: { type: 'string' },
        status: { type: 'string' },
      },
    });
  });

  it('skips non-HTTP methods in path items', () => {
    const spec = {
      openapi: '3.0.3',
      paths: {
        '/accounts': {
          get: { summary: 'List accounts', tags: [] },
          parameters: [{ name: 'x', in: 'header' }],
          summary: 'path-level summary',
        },
      },
    };

    const result = parseOpenApi3(spec);
    expect(result.endpoints).toHaveLength(1);
    expect(result.endpoints[0]!.method).toBe('GET');
  });

  it('uses global security when operation has none', () => {
    const spec = {
      openapi: '3.0.3',
      security: [{ bearerAuth: [] }],
      paths: {
        '/accounts': {
          get: { summary: 'List accounts', tags: [] },
        },
      },
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
    };

    const result = parseOpenApi3(spec);
    expect(result.endpoints[0]!.securitySchemes).toContain('bearerAuth');
  });
});

describe('parseGraphQLSpec', () => {
  it('detects graphql endpoints from paths', () => {
    const spec = {
      paths: {
        '/graphql': {
          post: { summary: 'GraphQL endpoint' },
        },
      },
    };

    const result = parseGraphQLSpec(spec);
    expect(result.endpoints).toHaveLength(1);
    expect(result.endpoints[0]!.path).toBe('/graphql');
    expect(result.endpoints[0]!.method).toBe('POST');
    expect(result.endpoints[0]!.tags).toContain('GraphQL');
  });

  it('returns empty endpoints when no graphql path exists', () => {
    const spec = { paths: { '/accounts': { get: {} } } };
    const result = parseGraphQLSpec(spec);
    expect(result.endpoints).toHaveLength(0);
  });

  it('returns empty endpoints when spec has no paths', () => {
    const result = parseGraphQLSpec({});
    expect(result.endpoints).toHaveLength(0);
    expect(result.securitySchemes).toEqual([]);
  });

  it('includes request and response schema templates for graphql endpoint', () => {
    const spec = { paths: { '/graphql': { post: {} } } };
    const result = parseGraphQLSpec(spec);

    const endpoint = result.endpoints[0]!;
    expect(endpoint.requestBodySchema).toHaveProperty('properties');
    expect((endpoint.requestBodySchema as Record<string, Record<string, unknown>>)['properties']).toHaveProperty('query');
    expect(endpoint.responseSchema).toHaveProperty('properties');
    expect((endpoint.responseSchema as Record<string, Record<string, unknown>>)['properties']).toHaveProperty('data');
  });
});
