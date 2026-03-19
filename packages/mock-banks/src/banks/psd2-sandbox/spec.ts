/**
 * OpenAPI spec for PSD2/Open Banking Sandbox.
 * Based on Berlin Group NextGenPSD2 standard with BankBridge categorization.
 * Compatible with: Nordigen, TrueLayer, Tink, Yapily sandbox environments.
 */
export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'PSD2 Open Banking Sandbox (via BankBridge)',
    version: '1.3.11',
    description: 'BankBridge proxy to PSD2-compliant sandbox API following Berlin Group NextGenPSD2 specification.',
  },
  servers: [{ url: '/api/v1' }],
  security: [{ psd2_oauth: [] }],
  components: {
    securitySchemes: {
      psd2_oauth: {
        type: 'oauth2',
        flows: {
          clientCredentials: {
            tokenUrl: '/oauth/token',
            scopes: { 'accounts': 'Read account data', 'payments': 'Initiate payments' },
          },
        },
      },
    },
    schemas: {
      AccountList: {
        type: 'object',
        properties: {
          accounts: { type: 'array', items: { $ref: '#/components/schemas/AccountDetail' } },
        },
      },
      AccountDetail: {
        type: 'object',
        properties: {
          resourceId: { type: 'string' }, iban: { type: 'string' }, currency: { type: 'string' },
          name: { type: 'string' }, status: { type: 'string' },
          balances: { type: 'array', items: { type: 'object', properties: { balanceAmount: { type: 'object', properties: { amount: { type: 'string' }, currency: { type: 'string' } } }, balanceType: { type: 'string' } } } },
        },
      },
      TransactionList: {
        type: 'object',
        properties: {
          transactions: { type: 'object', properties: { booked: { type: 'array' }, pending: { type: 'array' } } },
        },
      },
      PaymentInitiation: {
        type: 'object',
        properties: {
          paymentId: { type: 'string' }, transactionStatus: { type: 'string' },
        },
      },
      Consent: {
        type: 'object',
        properties: {
          consentId: { type: 'string' }, consentStatus: { type: 'string' }, validUntil: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/consents': {
      post: { summary: 'Create account access consent', tags: ['accounts'], operationId: 'createConsent',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { access: { type: 'object' }, recurringIndicator: { type: 'boolean' }, validUntil: { type: 'string' }, frequencyPerDay: { type: 'integer' } } } } } },
        responses: { '201': { description: 'Consent created', content: { 'application/json': { schema: { $ref: '#/components/schemas/Consent' } } } } } },
    },
    '/accounts': {
      get: { summary: 'List accounts (requires consent)', tags: ['accounts'], operationId: 'listAccounts',
        parameters: [{ name: 'Consent-ID', in: 'header', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Account list', content: { 'application/json': { schema: { $ref: '#/components/schemas/AccountList' } } } } } },
    },
    '/accounts/{accountId}': {
      get: { summary: 'Get account details', tags: ['accounts'], operationId: 'getAccount',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'Consent-ID', in: 'header', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Account details' } } },
    },
    '/accounts/{accountId}/balances': {
      get: { summary: 'Get account balances', tags: ['accounts'], operationId: 'getBalances',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'Consent-ID', in: 'header', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Balances' } } },
    },
    '/accounts/{accountId}/transactions': {
      get: { summary: 'Get account transactions', tags: ['payments'], operationId: 'getTransactions',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'Consent-ID', in: 'header', required: true, schema: { type: 'string' } }, { name: 'dateFrom', in: 'query', schema: { type: 'string' } }, { name: 'dateTo', in: 'query', schema: { type: 'string' } }],
        responses: { '200': { description: 'Transaction list', content: { 'application/json': { schema: { $ref: '#/components/schemas/TransactionList' } } } } } },
    },
    '/payments/sepa-credit-transfers': {
      post: { summary: 'Initiate SEPA credit transfer', tags: ['payments'], operationId: 'initiatePayment',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { debtorAccount: { type: 'object', properties: { iban: { type: 'string' } } }, instructedAmount: { type: 'object', properties: { amount: { type: 'string' }, currency: { type: 'string' } } }, creditorAccount: { type: 'object', properties: { iban: { type: 'string' } } }, creditorName: { type: 'string' }, remittanceInformationUnstructured: { type: 'string' } }, required: ['debtorAccount', 'instructedAmount', 'creditorAccount', 'creditorName'] } } } },
        responses: { '201': { description: 'Payment initiated', content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentInitiation' } } } } } },
    },
  },
};
