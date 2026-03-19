/**
 * OpenAPI spec for Plaid Sandbox — maps Plaid's core endpoints
 * to BankBridge's semantic categories.
 */
export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Plaid Sandbox (via BankBridge)',
    version: '2020-09-14',
    description: 'BankBridge proxy to Plaid sandbox API for account aggregation, balance checks, and transaction history.',
  },
  servers: [{ url: '/api/v1' }],
  security: [{ plaid_credentials: [] }],
  components: {
    securitySchemes: {
      plaid_credentials: {
        type: 'apiKey',
        in: 'header',
        name: 'PLAID-CLIENT-ID',
        description: 'Plaid client_id + secret sent as headers',
      },
    },
    schemas: {
      Account: {
        type: 'object',
        properties: {
          account_id: { type: 'string' }, name: { type: 'string' }, type: { type: 'string' },
          subtype: { type: 'string' }, balances: { type: 'object', properties: { current: { type: 'number' }, available: { type: 'number' }, currency: { type: 'string' } } },
        },
      },
      Transaction: {
        type: 'object',
        properties: {
          transaction_id: { type: 'string' }, account_id: { type: 'string' }, amount: { type: 'number' },
          date: { type: 'string' }, name: { type: 'string' }, category: { type: 'array', items: { type: 'string' } },
        },
      },
      Institution: {
        type: 'object',
        properties: { institution_id: { type: 'string' }, name: { type: 'string' }, country_codes: { type: 'array', items: { type: 'string' } } },
      },
    },
  },
  paths: {
    '/accounts/get': {
      post: { summary: 'Get accounts for an access token', tags: ['accounts'], operationId: 'getAccounts',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { access_token: { type: 'string' } }, required: ['access_token'] } } } },
        responses: { '200': { description: 'Account list' } } },
    },
    '/accounts/balance/get': {
      post: { summary: 'Get real-time balances', tags: ['accounts'], operationId: 'getBalances',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { access_token: { type: 'string' } }, required: ['access_token'] } } } },
        responses: { '200': { description: 'Balances' } } },
    },
    '/transactions/get': {
      post: { summary: 'Get transaction history', tags: ['payments'], operationId: 'getTransactions',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { access_token: { type: 'string' }, start_date: { type: 'string' }, end_date: { type: 'string' } }, required: ['access_token', 'start_date', 'end_date'] } } } },
        responses: { '200': { description: 'Transaction list' } } },
    },
    '/institutions/get_by_id': {
      post: { summary: 'Get institution details', tags: ['customer'], operationId: 'getInstitution',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { institution_id: { type: 'string' }, country_codes: { type: 'array', items: { type: 'string' } } }, required: ['institution_id', 'country_codes'] } } } },
        responses: { '200': { description: 'Institution details' } } },
    },
    '/identity/get': {
      post: { summary: 'Get account holder identity', tags: ['customer'], operationId: 'getIdentity',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { access_token: { type: 'string' } }, required: ['access_token'] } } } },
        responses: { '200': { description: 'Identity data' } } },
    },
  },
};
