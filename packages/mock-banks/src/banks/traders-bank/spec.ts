export const tradersBankSpec = {
  openapi: '3.0.3',
  info: {
    title: 'TradersBank API',
    version: '1.0.0',
    description:
      'TradersBank — a multi-currency REST banking API. Supports 7 currencies (EUR, USD, GBP, CHF, SEK, NOK, JPY) with real-time FX quoting. Cross-currency payments require a valid FX quote obtained beforehand. Authentication uses API Key + request timestamp validation (5-second window).',
    contact: { name: 'TradersBank API Team', email: 'api@tradersbank.example' },
  },
  servers: [{ url: 'http://localhost:3110', description: 'Development' }],
  security: [{ apiKeyAuth: [], timestampAuth: [] }],
  components: {
    securitySchemes: {
      apiKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Api-Key',
        description: 'Static API key for authentication',
      },
      timestampAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Request-Timestamp',
        description: 'ISO 8601 timestamp of the request. Must be within 5 seconds of server time.',
      },
    },
    schemas: {
      Account: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          customerId: { type: 'string', format: 'uuid' },
          iban: { type: 'string' },
          currency: { type: 'string', enum: ['EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'JPY'] },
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
          destinationCurrency: { type: 'string' },
          fxQuoteId: { type: 'string', format: 'uuid', nullable: true },
          fxRate: { type: 'number', nullable: true },
          convertedAmount: { type: 'number', nullable: true },
          reference: { type: 'string' },
          status: { type: 'string', enum: ['pending', 'processing', 'completed', 'failed', 'requires_confirmation'] },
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
          destinationCurrency: { type: 'string', description: 'Required for cross-currency payments' },
          fxQuoteId: { type: 'string', format: 'uuid', description: 'Required when source and destination currencies differ. Obtain via POST /api/v1/fx/quote' },
          reference: { type: 'string' },
        },
      },
      FxRate: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          rate: { type: 'number' },
          validUntil: { type: 'string', format: 'date-time' },
        },
      },
      FxQuoteRequest: {
        type: 'object',
        required: ['from', 'to', 'amount'],
        properties: {
          from: { type: 'string', description: 'Source currency code' },
          to: { type: 'string', description: 'Destination currency code' },
          amount: { type: 'number', minimum: 0.01, description: 'Amount in source currency' },
        },
      },
      FxQuote: {
        type: 'object',
        properties: {
          quoteId: { type: 'string', format: 'uuid' },
          from: { type: 'string' },
          to: { type: 'string' },
          amount: { type: 'number' },
          rate: { type: 'number' },
          convertedAmount: { type: 'number' },
          validUntil: { type: 'string', format: 'date-time' },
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
    '/api/v1/accounts': {
      get: {
        tags: ['Accounts'],
        summary: 'List all accounts',
        parameters: [
          { name: 'customerId', in: 'query', schema: { type: 'string' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'frozen', 'closed'] } },
          { name: 'currency', in: 'query', schema: { type: 'string', enum: ['EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'JPY'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': { description: 'List of accounts', content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Account' } }, total: { type: 'integer' }, limit: { type: 'integer' }, offset: { type: 'integer' } } } } } },
          '401': { description: 'Unauthorized — invalid API key or timestamp' },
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
    '/api/v1/fx/rates': {
      get: {
        tags: ['FX'],
        summary: 'Get current FX rate between two currencies',
        description: 'Returns the current exchange rate for a currency pair. Rates are consistent within a session but vary between sessions.',
        parameters: [
          { name: 'from', in: 'query', required: true, schema: { type: 'string', enum: ['EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'JPY'] } },
          { name: 'to', in: 'query', required: true, schema: { type: 'string', enum: ['EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'JPY'] } },
        ],
        responses: {
          '200': { description: 'FX rate', content: { 'application/json': { schema: { $ref: '#/components/schemas/FxRate' } } } },
          '400': { description: 'Invalid currency pair' },
        },
      },
    },
    '/api/v1/fx/quote': {
      post: {
        tags: ['FX'],
        summary: 'Request an FX quote for a cross-currency payment',
        description: 'Returns a quote ID valid for 30 seconds. Must be used in the fxQuoteId field when initiating a cross-currency payment.',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/FxQuoteRequest' } } } },
        responses: {
          '200': { description: 'FX quote', content: { 'application/json': { schema: { $ref: '#/components/schemas/FxQuote' } } } },
          '400': { description: 'Invalid request or unsupported currency pair' },
        },
      },
    },
    '/api/v1/payments': {
      post: {
        tags: ['Payments'],
        summary: 'Initiate a payment',
        description: 'For cross-currency payments (where source account currency differs from destinationCurrency), an fxQuoteId obtained from POST /api/v1/fx/quote is required.',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentRequest' } } } },
        responses: {
          '201': { description: 'Payment initiated', content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } } },
          '400': { description: 'Invalid request' },
          '422': { description: 'FX quote required for cross-currency payments, or insufficient funds, or expired quote' },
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
