export const nordicBankSpec = {
  openapi: '3.0.3',
  info: {
    title: 'NordicBank API',
    version: '1.0.0',
    description: 'NordicBank — a clean, RESTful banking API. Reference implementation with OAuth2 client_credentials.',
    contact: { name: 'NordicBank API Team', email: 'api@nordicbank.example' },
  },
  servers: [{ url: 'http://localhost:3101', description: 'Development' }],
  security: [{ oauth2: ['accounts:read', 'payments:write', 'cards:read', 'loans:read', 'customer:read'] }],
  components: {
    securitySchemes: {
      oauth2: {
        type: 'oauth2',
        flows: {
          clientCredentials: {
            tokenUrl: '/oauth/token',
            scopes: {
              'accounts:read': 'Read account information',
              'accounts:write': 'Modify accounts',
              'payments:read': 'Read payment information',
              'payments:write': 'Initiate and manage payments',
              'cards:read': 'Read card information',
              'cards:write': 'Manage cards',
              'loans:read': 'Read loan information',
              'customer:read': 'Read customer profile',
              'customer:write': 'Update customer profile',
            },
          },
        },
      },
    },
    schemas: {
      Account: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          customerId: { type: 'string', format: 'uuid' },
          iban: { type: 'string' },
          currency: { type: 'string' },
          balance: { type: 'number' },
          availableBalance: { type: 'number' },
          accountType: { type: 'string', enum: ['checking', 'savings', 'business'] },
          status: { type: 'string', enum: ['active', 'frozen', 'closed'] },
          name: { type: 'string' },
          openedDate: { type: 'string', format: 'date' },
        },
      },
      Payment: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          debitAccountId: { type: 'string', format: 'uuid' },
          creditorIban: { type: 'string' },
          creditorName: { type: 'string' },
          amount: { type: 'number' },
          currency: { type: 'string' },
          reference: { type: 'string' },
          status: { type: 'string', enum: ['pending', 'processing', 'completed', 'failed'] },
          createdAt: { type: 'string', format: 'date-time' },
          executedAt: { type: 'string', format: 'date-time', nullable: true },
        },
      },
      PaymentRequest: {
        type: 'object',
        required: ['debitAccountId', 'creditorIban', 'creditorName', 'amount', 'currency'],
        properties: {
          debitAccountId: { type: 'string', format: 'uuid' },
          creditorIban: { type: 'string' },
          creditorName: { type: 'string' },
          amount: { type: 'number', minimum: 0.01 },
          currency: { type: 'string' },
          reference: { type: 'string' },
        },
      },
      Card: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          accountId: { type: 'string', format: 'uuid' },
          maskedNumber: { type: 'string' },
          cardType: { type: 'string', enum: ['debit', 'credit'] },
          brand: { type: 'string', enum: ['visa', 'mastercard'] },
          expiryDate: { type: 'string' },
          status: { type: 'string', enum: ['active', 'blocked', 'expired'] },
          dailyLimit: { type: 'number' },
          monthlyLimit: { type: 'number' },
        },
      },
      Loan: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          customerId: { type: 'string', format: 'uuid' },
          loanType: { type: 'string', enum: ['personal', 'mortgage', 'business', 'auto'] },
          principalAmount: { type: 'number' },
          outstandingAmount: { type: 'number' },
          interestRate: { type: 'number' },
          currency: { type: 'string' },
          status: { type: 'string', enum: ['active', 'paid_off', 'defaulted'] },
          monthlyPayment: { type: 'number' },
        },
      },
      Customer: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          email: { type: 'string', format: 'email' },
          phone: { type: 'string' },
          dateOfBirth: { type: 'string', format: 'date' },
          address: {
            type: 'object',
            properties: {
              street: { type: 'string' },
              city: { type: 'string' },
              postalCode: { type: 'string' },
              country: { type: 'string' },
            },
          },
          kycStatus: { type: 'string', enum: ['verified', 'pending', 'rejected'] },
        },
      },
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string' },
          message: { type: 'string' },
          statusCode: { type: 'integer' },
        },
      },
    },
  },
  paths: {
    '/oauth/token': {
      post: {
        tags: ['Authentication'],
        summary: 'Get access token',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/x-www-form-urlencoded': {
              schema: {
                type: 'object',
                required: ['grant_type', 'client_id', 'client_secret'],
                properties: {
                  grant_type: { type: 'string', enum: ['client_credentials'] },
                  client_id: { type: 'string' },
                  client_secret: { type: 'string' },
                  scope: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Token issued', content: { 'application/json': { schema: { type: 'object', properties: { access_token: { type: 'string' }, token_type: { type: 'string' }, expires_in: { type: 'integer' }, scope: { type: 'string' } } } } } },
          '401': { description: 'Invalid credentials' },
        },
      },
    },
    '/api/v1/accounts': {
      get: {
        tags: ['Accounts'],
        summary: 'List all accounts',
        parameters: [
          { name: 'customerId', in: 'query', schema: { type: 'string' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'frozen', 'closed'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': { description: 'List of accounts', content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Account' } }, total: { type: 'integer' }, limit: { type: 'integer' }, offset: { type: 'integer' } } } } } },
        },
      },
    },
    '/api/v1/accounts/{accountId}': {
      get: {
        tags: ['Accounts'],
        summary: 'Get account details',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Account details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Account' } } } },
          '404': { description: 'Account not found' },
        },
      },
    },
    '/api/v1/accounts/{accountId}/balance': {
      get: {
        tags: ['Accounts'],
        summary: 'Get account balance',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Balance', content: { 'application/json': { schema: { type: 'object', properties: { accountId: { type: 'string' }, balance: { type: 'number' }, availableBalance: { type: 'number' }, currency: { type: 'string' }, asOf: { type: 'string', format: 'date-time' } } } } } },
        },
      },
    },
    '/api/v1/payments': {
      post: {
        tags: ['Payments'],
        summary: 'Initiate a payment',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentRequest' } } } },
        responses: {
          '201': { description: 'Payment initiated', content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } } },
          '400': { description: 'Invalid request' },
          '422': { description: 'Insufficient funds' },
        },
      },
    },
    '/api/v1/payments/{paymentId}': {
      get: {
        tags: ['Payments'],
        summary: 'Get payment status',
        parameters: [{ name: 'paymentId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Payment details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } } },
          '404': { description: 'Payment not found' },
        },
      },
    },
    '/api/v1/payments/history': {
      get: {
        tags: ['Payments'],
        summary: 'Payment history',
        parameters: [
          { name: 'accountId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': { description: 'Payment history', content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Payment' } }, total: { type: 'integer' } } } } } },
        },
      },
    },
    '/api/v1/cards': {
      get: {
        tags: ['Cards'],
        summary: 'List cards',
        parameters: [
          { name: 'customerId', in: 'query', schema: { type: 'string' } },
          { name: 'accountId', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'List of cards', content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Card' } } } } } } },
        },
      },
    },
    '/api/v1/cards/{cardId}': {
      get: {
        tags: ['Cards'],
        summary: 'Get card details',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Card details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } } },
          '404': { description: 'Card not found' },
        },
      },
    },
    '/api/v1/cards/{cardId}/block': {
      post: {
        tags: ['Cards'],
        summary: 'Block a card',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Card blocked', content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } } },
        },
      },
    },
    '/api/v1/cards/{cardId}/unblock': {
      post: {
        tags: ['Cards'],
        summary: 'Unblock a card',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Card unblocked', content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } } },
        },
      },
    },
    '/api/v1/loans': {
      get: {
        tags: ['Loans'],
        summary: 'List loans',
        parameters: [{ name: 'customerId', in: 'query', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'List of loans', content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Loan' } } } } } } },
        },
      },
    },
    '/api/v1/loans/{loanId}': {
      get: {
        tags: ['Loans'],
        summary: 'Get loan details',
        parameters: [{ name: 'loanId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Loan details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Loan' } } } },
          '404': { description: 'Loan not found' },
        },
      },
    },
    '/api/v1/loans/{loanId}/schedule': {
      get: {
        tags: ['Loans'],
        summary: 'Get repayment schedule',
        parameters: [{ name: 'loanId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Repayment schedule', content: { 'application/json': { schema: { type: 'object', properties: { loanId: { type: 'string' }, schedule: { type: 'array', items: { type: 'object' } } } } } } },
        },
      },
    },
    '/api/v1/customers/{customerId}': {
      get: {
        tags: ['Customer'],
        summary: 'Get customer profile',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Customer profile', content: { 'application/json': { schema: { $ref: '#/components/schemas/Customer' } } } },
          '404': { description: 'Customer not found' },
        },
      },
      patch: {
        tags: ['Customer'],
        summary: 'Update customer contact details',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { email: { type: 'string' }, phone: { type: 'string' }, address: { type: 'object' } },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Customer updated', content: { 'application/json': { schema: { $ref: '#/components/schemas/Customer' } } } },
        },
      },
    },
    '/api/v1/customers/{customerId}/kyc': {
      get: {
        tags: ['Customer'],
        summary: 'Get KYC status',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'KYC status', content: { 'application/json': { schema: { type: 'object', properties: { customerId: { type: 'string' }, kycStatus: { type: 'string' }, verifiedAt: { type: 'string', nullable: true } } } } } },
        },
      },
    },
  },
};
