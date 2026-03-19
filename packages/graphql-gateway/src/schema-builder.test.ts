import { describe, it, expect } from 'vitest';
import { buildGraphQLSchema } from './schema-builder.js';

const sampleSpec = {
  openapi: '3.0.3',
  info: { title: 'Test Bank', version: '1.0.0' },
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
    schemas: {
      Account: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          balance: { type: 'number' },
          currency: { type: 'string' },
          active: { type: 'boolean' },
        },
      },
      Payment: {
        type: 'object',
        properties: {
          paymentId: { type: 'string' },
          amount: { type: 'integer' },
          status: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/accounts': {
      get: {
        operationId: 'listAccounts',
        summary: 'List all accounts',
        tags: ['accounts'],
        parameters: [{ name: 'limit', in: 'query', required: false, schema: { type: 'integer' } }],
        responses: { '200': { content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Account' } } } } } },
      },
    },
    '/accounts/{accountId}': {
      get: {
        operationId: 'getAccount',
        summary: 'Get account by ID',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Account' } } } } },
      },
    },
    '/payments': {
      post: {
        operationId: 'createPayment',
        summary: 'Create a payment',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { amount: { type: 'integer' }, currency: { type: 'string' } } } } } },
        responses: { '201': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } } } },
      },
    },
  },
};

describe('buildGraphQLSchema', () => {
  it('generates valid SDL from OpenAPI spec', () => {
    const sdl = buildGraphQLSchema([{ bankId: 'test-bank', bankName: 'Test Bank', spec: sampleSpec }]);
    expect(sdl).toContain('type Query');
    expect(sdl).toContain('type Account');
    expect(sdl).toContain('type Payment');
  });

  it('generates Query fields for GET endpoints', () => {
    const sdl = buildGraphQLSchema([{ bankId: 'tb', bankName: 'TB', spec: sampleSpec }]);
    expect(sdl).toContain('listAccounts');
    expect(sdl).toContain('getAccount');
  });

  it('generates Mutation fields for POST endpoints', () => {
    const sdl = buildGraphQLSchema([{ bankId: 'tb', bankName: 'TB', spec: sampleSpec }]);
    expect(sdl).toContain('type Mutation');
    expect(sdl).toContain('createPayment');
  });

  it('maps OpenAPI types to GraphQL types', () => {
    const sdl = buildGraphQLSchema([{ bankId: 'tb', bankName: 'TB', spec: sampleSpec }]);
    expect(sdl).toContain('balance: Float');
    expect(sdl).toContain('id: String');
    expect(sdl).toContain('active: Boolean');
  });

  it('includes bankId argument on all fields', () => {
    const sdl = buildGraphQLSchema([{ bankId: 'tb', bankName: 'TB', spec: sampleSpec }]);
    expect(sdl).toContain('bankId: String');
  });

  it('includes banks query', () => {
    const sdl = buildGraphQLSchema([{ bankId: 'tb', bankName: 'TB', spec: sampleSpec }]);
    expect(sdl).toContain('banks: [BankInfo!]!');
    expect(sdl).toContain('type BankInfo');
  });

  it('handles return type references', () => {
    const sdl = buildGraphQLSchema([{ bankId: 'tb', bankName: 'TB', spec: sampleSpec }]);
    // getAccount returns Account (from $ref)
    expect(sdl).toContain('getAccount');
    expect(sdl).toContain('Account');
    // listAccounts returns [Account] (array of $ref)
    expect(sdl).toContain('[Account]');
  });

  it('merges schemas from multiple banks', () => {
    const bank2Spec = {
      ...sampleSpec,
      components: {
        ...sampleSpec.components,
        schemas: {
          Loan: { type: 'object', properties: { id: { type: 'string' }, amount: { type: 'number' } } },
        },
      },
      paths: {
        '/loans': { get: { operationId: 'listLoans', summary: 'List loans', responses: {} } },
      },
    };
    const sdl = buildGraphQLSchema([
      { bankId: 'bank1', bankName: 'Bank 1', spec: sampleSpec },
      { bankId: 'bank2', bankName: 'Bank 2', spec: bank2Spec },
    ]);
    expect(sdl).toContain('type Account');
    expect(sdl).toContain('type Loan');
    expect(sdl).toContain('listAccounts');
    expect(sdl).toContain('listLoans');
  });

  it('generates JSON scalar for complex types', () => {
    const sdl = buildGraphQLSchema([{ bankId: 'tb', bankName: 'TB', spec: sampleSpec }]);
    expect(sdl).toContain('scalar JSON');
  });
});
