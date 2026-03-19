import { describe, it, expect, vi } from 'vitest';
import { createGraphQLGateway } from './gateway.js';
import type { GatewayConfig } from './gateway.js';
import type { ToolExecutor } from './resolver-factory.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SIMPLE_SPEC = {
  openapi: '3.0.3',
  info: { title: 'Test Bank', version: '1.0.0' },
  components: {
    schemas: {
      Account: {
        type: 'object',
        properties: { id: { type: 'string' }, balance: { type: 'number' } },
      },
    },
  },
  paths: {
    '/accounts': {
      get: {
        operationId: 'list_accounts',
        summary: 'List accounts',
        parameters: [],
        responses: {
          '200': {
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
};

function makeConfig(executorData: Record<string, unknown> = {}): GatewayConfig {
  const executor: ToolExecutor = {
    execute: vi.fn().mockResolvedValue({ success: true, data: executorData }),
  };
  return {
    banks: [{ bankId: 'testbank', bankName: 'Test Bank' }],
    specs: [{ bankId: 'testbank', spec: SIMPLE_SPEC }],
    executor,
  };
}

// ---------------------------------------------------------------------------
// Gateway creation
// ---------------------------------------------------------------------------

describe('createGraphQLGateway', () => {
  it('returns a handler (fetch-compatible) without throwing', () => {
    const handler = createGraphQLGateway(makeConfig());
    expect(handler).toBeDefined();
    expect(typeof handler.fetch).toBe('function');
  });

  it('creates distinct handler instances for different configs', () => {
    const h1 = createGraphQLGateway(makeConfig({ a: 1 }));
    const h2 = createGraphQLGateway(makeConfig({ a: 2 }));
    expect(h1).not.toBe(h2);
  });
});

// ---------------------------------------------------------------------------
// Introspection via HTTP
// ---------------------------------------------------------------------------

describe('createGraphQLGateway — introspection', () => {
  it('responds to an introspection query with schema data', async () => {
    const yoga = createGraphQLGateway(makeConfig());

    const body = JSON.stringify({ query: '{ __schema { queryType { name } } }' });
    const request = new Request('http://localhost/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });

    const response = await yoga.fetch(request);
    expect(response.status).toBe(200);

    const json = await response.json() as { data?: { __schema?: { queryType?: { name?: string } } } };
    expect(json.data?.__schema?.queryType?.name).toBe('Query');
  });

  it('schema exposes a list_accounts query', async () => {
    const yoga = createGraphQLGateway(makeConfig());

    const body = JSON.stringify({
      query: `{
        __schema {
          queryType {
            fields {
              name
            }
          }
        }
      }`,
    });

    const response = await yoga.fetch(new Request('http://localhost/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }));

    const json = await response.json() as { data?: { __schema?: { queryType?: { fields?: Array<{ name: string }> } } } };
    const fieldNames = json.data?.__schema?.queryType?.fields?.map(f => f.name) ?? [];
    expect(fieldNames).toContain('list_accounts');
    expect(fieldNames).toContain('banks');
  });
});

// ---------------------------------------------------------------------------
// Execution via GraphQL query
// ---------------------------------------------------------------------------

describe('createGraphQLGateway — query execution', () => {
  it('executes a query and returns data from the executor', async () => {
    const config = makeConfig({ id: 'a1', balance: 250 });
    const yoga = createGraphQLGateway(config);

    // list_accounts returns an Account object — just check raw JSON response
    const body = JSON.stringify({
      query: '{ list_accounts { id balance } }',
    });

    const response = await yoga.fetch(new Request('http://localhost/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }));

    expect(response.status).toBe(200);
    const json = await response.json() as { data?: Record<string, unknown>; errors?: unknown[] };
    // Executor returned data — GraphQL resolver should forward it
    expect(json).toHaveProperty('data');
  });

  it('calls executor.execute when a query is run', async () => {
    const config = makeConfig({ id: 'a1' });
    const yoga = createGraphQLGateway(config);

    await yoga.fetch(new Request('http://localhost/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '{ list_accounts { id } }' }),
    }));

    expect(config.executor.execute).toHaveBeenCalled();
  });

  it('returns 200 even when executor throws (yoga wraps errors)', async () => {
    const config: GatewayConfig = {
      banks: [{ bankId: 'tb', bankName: 'TB' }],
      specs: [{ bankId: 'tb', spec: SIMPLE_SPEC }],
      executor: {
        execute: vi.fn().mockRejectedValue(new Error('bank down')),
      },
    };
    const yoga = createGraphQLGateway(config);

    const response = await yoga.fetch(new Request('http://localhost/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '{ list_accounts { id } }' }),
    }));

    expect(response.status).toBe(200);
    const json = await response.json() as { errors?: unknown[] };
    // Error bubbled through GraphQL error channel
    expect(json).toHaveProperty('errors');
  });
});
