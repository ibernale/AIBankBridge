import { describe, it, expect, vi } from 'vitest';
import { buildResolvers } from './resolver-factory.js';
import type { ToolExecutor, BankInfo } from './resolver-factory.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const BANKS: BankInfo[] = [
  { bankId: 'santander', bankName: 'Santander' },
  { bankId: 'bbva', bankName: 'BBVA' },
];

const SAMPLE_SPEC = {
  openapi: '3.0.3',
  info: { title: 'Test Bank', version: '1.0.0' },
  paths: {
    '/accounts': {
      get: {
        operationId: 'list_accounts',
        summary: 'List accounts',
        parameters: [{ name: 'limit', in: 'query' }],
        responses: {},
      },
    },
    '/accounts/{id}': {
      get: {
        operationId: 'get_account',
        summary: 'Get account',
        parameters: [{ name: 'id', in: 'path' }],
        responses: {},
      },
    },
    '/payments': {
      post: {
        operationId: 'make_payment',
        summary: 'Make payment',
        requestBody: { content: {} },
        responses: {},
      },
    },
  },
};

function makeExecutor(data: Record<string, unknown> = { accounts: [] }): ToolExecutor {
  return {
    execute: vi.fn().mockResolvedValue({ success: true, data }),
  };
}

// ---------------------------------------------------------------------------
// Structure of built resolvers
// ---------------------------------------------------------------------------

describe('buildResolvers — structure', () => {
  it('returns a Query object', () => {
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: SAMPLE_SPEC }], makeExecutor());
    expect(resolvers).toHaveProperty('Query');
  });

  it('returns a Mutation object when spec has POST endpoints', () => {
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: SAMPLE_SPEC }], makeExecutor());
    expect(resolvers).toHaveProperty('Mutation');
  });

  it('does not return Mutation when spec has only GET endpoints', () => {
    const getOnlySpec = { ...SAMPLE_SPEC, paths: { '/accounts': SAMPLE_SPEC.paths['/accounts'] } };
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: getOnlySpec }], makeExecutor());
    expect(resolvers).not.toHaveProperty('Mutation');
  });

  it('includes a banks query resolver', () => {
    const resolvers = buildResolvers(BANKS, [], makeExecutor());
    expect(resolvers['Query']).toHaveProperty('banks');
  });

  it('banks resolver returns the supplied BankInfo list', () => {
    const resolvers = buildResolvers(BANKS, [], makeExecutor());
    const banksResolver = resolvers['Query']!['banks'] as () => BankInfo[];
    expect(banksResolver()).toEqual(BANKS);
  });

  it('GET operationId becomes a Query resolver', () => {
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: SAMPLE_SPEC }], makeExecutor());
    expect(resolvers['Query']).toHaveProperty('list_accounts');
    expect(resolvers['Query']).toHaveProperty('get_account');
  });

  it('POST operationId becomes a Mutation resolver', () => {
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: SAMPLE_SPEC }], makeExecutor());
    expect(resolvers['Mutation']).toHaveProperty('make_payment');
  });
});

// ---------------------------------------------------------------------------
// Resolver execution behaviour
// ---------------------------------------------------------------------------

describe('buildResolvers — resolver execution', () => {
  it('calls executor with the operationId as toolName', async () => {
    const executor = makeExecutor({ accounts: [] });
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: SAMPLE_SPEC }], executor);
    const resolver = resolvers['Query']!['list_accounts'] as (_p: unknown, args: Record<string, unknown>) => Promise<unknown>;
    await resolver(null, {});
    expect(executor.execute).toHaveBeenCalledWith('list_accounts', 'santander', {});
  });

  it('uses bankId from args when provided', async () => {
    const executor = makeExecutor();
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: SAMPLE_SPEC }], executor);
    const resolver = resolvers['Query']!['list_accounts'] as (_p: unknown, args: Record<string, unknown>) => Promise<unknown>;
    await resolver(null, { bankId: 'bbva' });
    expect(executor.execute).toHaveBeenCalledWith('list_accounts', 'bbva', {});
  });

  it('strips bankId from inputs passed to executor', async () => {
    const executor = makeExecutor();
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: SAMPLE_SPEC }], executor);
    const resolver = resolvers['Query']!['list_accounts'] as (_p: unknown, args: Record<string, unknown>) => Promise<unknown>;
    await resolver(null, { bankId: 'bbva', limit: 10 });
    const callArgs = (executor.execute as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(callArgs[2]).not.toHaveProperty('bankId');
    expect(callArgs[2]).toHaveProperty('limit', 10);
  });

  it('merges input object into args for mutation resolvers', async () => {
    const executor = makeExecutor({ paymentId: 'p1' });
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: SAMPLE_SPEC }], executor);
    const resolver = resolvers['Mutation']!['make_payment'] as (_p: unknown, args: Record<string, unknown>) => Promise<unknown>;
    await resolver(null, { input: { amount: 100, currency: 'EUR' } });
    const callArgs = (executor.execute as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(callArgs[2]).toMatchObject({ amount: 100, currency: 'EUR' });
  });

  it('returns executor data on success', async () => {
    const executor = makeExecutor({ accounts: [{ id: 'a1' }] });
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: SAMPLE_SPEC }], executor);
    const resolver = resolvers['Query']!['list_accounts'] as (_p: unknown, args: Record<string, unknown>) => Promise<unknown>;
    const result = await resolver(null, {});
    expect(result).toEqual({ accounts: [{ id: 'a1' }] });
  });

  it('throws a descriptive error when executor throws', async () => {
    const executor: ToolExecutor = {
      execute: vi.fn().mockRejectedValue(new Error('Bank timeout')),
    };
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: SAMPLE_SPEC }], executor);
    const resolver = resolvers['Query']!['list_accounts'] as (_p: unknown, args: Record<string, unknown>) => Promise<unknown>;
    await expect(resolver(null, {})).rejects.toThrow('Failed to execute list_accounts on santander: Bank timeout');
  });

  it('deduplicates resolvers — first bank spec wins for same operationId', async () => {
    const executor = makeExecutor();
    const resolvers = buildResolvers(
      BANKS,
      [
        { bankId: 'santander', spec: SAMPLE_SPEC },
        { bankId: 'bbva', spec: SAMPLE_SPEC }, // same operationIds
      ],
      executor,
    );
    const resolver = resolvers['Query']!['list_accounts'] as (_p: unknown, args: Record<string, unknown>) => Promise<unknown>;
    await resolver(null, {});
    // Should use santander (first spec)
    expect(executor.execute).toHaveBeenCalledWith('list_accounts', 'santander', {});
  });
});

// ---------------------------------------------------------------------------
// Field name generation (no operationId)
// ---------------------------------------------------------------------------

describe('buildResolvers — auto field name generation', () => {
  it('generates a field name from path when operationId is absent', () => {
    const noIdSpec = {
      openapi: '3.0.3',
      info: { title: 'T', version: '1' },
      paths: {
        '/balances': {
          get: {
            summary: 'Get balance',
            parameters: [],
            responses: {},
          },
        },
      },
    };
    const resolvers = buildResolvers(BANKS, [{ bankId: 'santander', spec: noIdSpec }], makeExecutor());
    // Should generate something like 'listBalances' or 'getBalances'
    const queryKeys = Object.keys(resolvers['Query']!).filter(k => k !== 'banks')
    expect(queryKeys.length).toBeGreaterThanOrEqual(1);
  });
});
