/**
 * OpenAPI spec for Stripe Sandbox — maps Stripe's core endpoints
 * to BankBridge's semantic categories.
 *
 * This is a BankBridge-compatible subset of Stripe's API surface.
 * The actual proxy forwards to https://api.stripe.com/v1/
 */
export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Stripe Sandbox (via BankBridge)',
    version: '2024-12-18',
    description: 'BankBridge proxy to Stripe sandbox API for payment processing, customer management, and balance operations.',
  },
  servers: [{ url: '/api/v1' }],
  security: [{ stripe_key: [] }],
  components: {
    securitySchemes: {
      stripe_key: {
        type: 'apiKey',
        in: 'header',
        name: 'Authorization',
        description: 'Stripe API key as Bearer token (sk_test_* for sandbox)',
      },
    },
    schemas: {
      Balance: {
        type: 'object',
        properties: {
          available: { type: 'array', items: { type: 'object', properties: { amount: { type: 'integer' }, currency: { type: 'string' } } } },
          pending: { type: 'array', items: { type: 'object', properties: { amount: { type: 'integer' }, currency: { type: 'string' } } } },
        },
      },
      Customer: {
        type: 'object',
        properties: {
          id: { type: 'string' }, email: { type: 'string' }, name: { type: 'string' },
          created: { type: 'integer' }, currency: { type: 'string' },
        },
      },
      PaymentIntent: {
        type: 'object',
        properties: {
          id: { type: 'string' }, amount: { type: 'integer' }, currency: { type: 'string' },
          status: { type: 'string' }, customer: { type: 'string' },
        },
      },
      Charge: {
        type: 'object',
        properties: {
          id: { type: 'string' }, amount: { type: 'integer' }, currency: { type: 'string' },
          status: { type: 'string' }, paid: { type: 'boolean' },
        },
      },
    },
  },
  paths: {
    '/balance': {
      get: { summary: 'Get account balance', tags: ['accounts'], operationId: 'getBalance',
        responses: { '200': { description: 'Balance', content: { 'application/json': { schema: { $ref: '#/components/schemas/Balance' } } } } } },
    },
    '/customers': {
      get: { summary: 'List customers', tags: ['customer'], operationId: 'listCustomers',
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'email', in: 'query', schema: { type: 'string' } }],
        responses: { '200': { description: 'Customer list' } } },
      post: { summary: 'Create a customer', tags: ['customer'], operationId: 'createCustomer',
        requestBody: { content: { 'application/x-www-form-urlencoded': { schema: { type: 'object', properties: { email: { type: 'string' }, name: { type: 'string' } } } } } },
        responses: { '200': { description: 'Created customer', content: { 'application/json': { schema: { $ref: '#/components/schemas/Customer' } } } } } },
    },
    '/customers/{customerId}': {
      get: { summary: 'Get customer details', tags: ['customer'], operationId: 'getCustomer',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Customer', content: { 'application/json': { schema: { $ref: '#/components/schemas/Customer' } } } } } },
    },
    '/payment_intents': {
      get: { summary: 'List payment intents', tags: ['payments'], operationId: 'listPaymentIntents',
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'customer', in: 'query', schema: { type: 'string' } }],
        responses: { '200': { description: 'Payment intent list' } } },
      post: { summary: 'Create a payment intent', tags: ['payments'], operationId: 'createPaymentIntent',
        requestBody: { content: { 'application/x-www-form-urlencoded': { schema: { type: 'object', properties: { amount: { type: 'integer' }, currency: { type: 'string' }, customer: { type: 'string' } }, required: ['amount', 'currency'] } } } },
        responses: { '200': { description: 'Created payment intent', content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentIntent' } } } } } },
    },
    '/charges': {
      get: { summary: 'List charges', tags: ['payments'], operationId: 'listCharges',
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }],
        responses: { '200': { description: 'Charge list' } } },
    },
    '/charges/{chargeId}': {
      get: { summary: 'Get charge details', tags: ['payments'], operationId: 'getCharge',
        parameters: [{ name: 'chargeId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Charge', content: { 'application/json': { schema: { $ref: '#/components/schemas/Charge' } } } } } },
    },
  },
};
