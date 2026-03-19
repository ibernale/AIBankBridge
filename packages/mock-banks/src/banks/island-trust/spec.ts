export const islandTrustSpec = {
  openapi: '3.0.3',
  info: {
    title: 'IslandTrust API',
    version: '1.0.0',
    description:
      'IslandTrust — a minimalist REST banking API secured with mTLS. All responses are paginated, including single-record lookups. Resources are filtered via query parameters; there are no dedicated single-resource endpoints.',
    contact: { name: 'IslandTrust API Team', email: 'api@islandtrust.example' },
  },
  servers: [{ url: 'http://localhost:3105', description: 'Development' }],
  security: [{ mtls: [] }],
  components: {
    securitySchemes: {
      mtls: {
        type: 'mutualTLS',
        description:
          'mTLS authentication. The TLS termination proxy must forward the client certificate DN in the X-Client-Cert-DN header. Expected value: CN=island-trust-client,O=BankBridge',
      },
    },
    schemas: {
      Page: {
        type: 'object',
        description: 'Every response is wrapped in a page envelope.',
        properties: {
          page: {
            type: 'object',
            properties: {
              items: { type: 'array', items: {} },
              pageNumber: { type: 'integer', minimum: 1 },
              pageSize: { type: 'integer', minimum: 1 },
              totalItems: { type: 'integer', minimum: 0 },
              totalPages: { type: 'integer', minimum: 0 },
            },
            required: ['items', 'pageNumber', 'pageSize', 'totalItems', 'totalPages'],
          },
        },
        required: ['page'],
      },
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
        },
      },
      Balance: {
        type: 'object',
        properties: {
          accountId: { type: 'string', format: 'uuid' },
          balance: { type: 'number' },
          availableBalance: { type: 'number' },
          currency: { type: 'string' },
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
      RepaymentEntry: {
        type: 'object',
        properties: {
          installmentNumber: { type: 'integer' },
          dueDate: { type: 'string', format: 'date' },
          principal: { type: 'number' },
          interest: { type: 'number' },
          totalAmount: { type: 'number' },
          status: { type: 'string', enum: ['paid', 'pending', 'overdue'] },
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
          kycStatus: { type: 'string', enum: ['verified', 'pending', 'rejected'] },
        },
      },
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string' },
          message: { type: 'string' },
        },
      },
    },
    parameters: {
      pageNumber: { name: 'pageNumber', in: 'query', schema: { type: 'integer', default: 1, minimum: 1 }, description: 'Page number (1-based)' },
      pageSize: { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 10, minimum: 1, maximum: 100 }, description: 'Items per page' },
    },
  },
  paths: {
    // === ACCOUNTS ===
    '/api/v1/accounts': {
      get: {
        tags: ['Accounts'],
        summary: 'List or filter accounts (paginated)',
        description: 'Returns a paginated list of accounts. Use `id` to fetch a specific account (returns a page with 1 item).',
        parameters: [
          { name: 'id', in: 'query', schema: { type: 'string', format: 'uuid' }, description: 'Filter by account ID' },
          { name: 'customerId', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'frozen', 'closed'] } },
          { $ref: '#/components/parameters/pageNumber' },
          { $ref: '#/components/parameters/pageSize' },
        ],
        responses: {
          '200': { description: 'Paginated accounts', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '403': { description: 'mTLS authentication failed' },
        },
      },
    },
    '/api/v1/accounts/balance': {
      get: {
        tags: ['Accounts'],
        summary: 'Get account balance (paginated)',
        description: 'Returns balance info for matching accounts. Use `accountId` to get a single balance.',
        parameters: [
          { name: 'accountId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          { $ref: '#/components/parameters/pageNumber' },
          { $ref: '#/components/parameters/pageSize' },
        ],
        responses: {
          '200': { description: 'Paginated balance records', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '403': { description: 'mTLS authentication failed' },
        },
      },
    },
    // === PAYMENTS ===
    '/api/v1/payments': {
      get: {
        tags: ['Payments'],
        summary: 'List or filter payments (paginated)',
        description: 'Returns a paginated list of payments. Use `id` to fetch a specific payment.',
        parameters: [
          { name: 'id', in: 'query', schema: { type: 'string', format: 'uuid' }, description: 'Filter by payment ID' },
          { name: 'accountId', in: 'query', schema: { type: 'string', format: 'uuid' }, description: 'Filter by debit account' },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'processing', 'completed', 'failed', 'requires_confirmation'] } },
          { $ref: '#/components/parameters/pageNumber' },
          { $ref: '#/components/parameters/pageSize' },
        ],
        responses: {
          '200': { description: 'Paginated payments', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '403': { description: 'mTLS authentication failed' },
        },
      },
      post: {
        tags: ['Payments'],
        summary: 'Initiate a payment (response is paginated with 1 item)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentRequest' } } } },
        responses: {
          '201': { description: 'Payment initiated (paginated)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '400': { description: 'Invalid request' },
          '422': { description: 'Insufficient funds' },
        },
      },
    },
    // === CARDS ===
    '/api/v1/cards': {
      get: {
        tags: ['Cards'],
        summary: 'List or filter cards (paginated)',
        description: 'Returns a paginated list of cards. Use `id` to fetch a specific card.',
        parameters: [
          { name: 'id', in: 'query', schema: { type: 'string', format: 'uuid' }, description: 'Filter by card ID' },
          { name: 'customerId', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { name: 'accountId', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { $ref: '#/components/parameters/pageNumber' },
          { $ref: '#/components/parameters/pageSize' },
        ],
        responses: {
          '200': { description: 'Paginated cards', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '403': { description: 'mTLS authentication failed' },
        },
      },
    },
    '/api/v1/cards/block': {
      post: {
        tags: ['Cards'],
        summary: 'Block a card (paginated response with 1 item)',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['cardId'], properties: { cardId: { type: 'string', format: 'uuid' } } } } } },
        responses: {
          '200': { description: 'Card blocked (paginated)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '404': { description: 'Card not found' },
        },
      },
    },
    '/api/v1/cards/unblock': {
      post: {
        tags: ['Cards'],
        summary: 'Unblock a card (paginated response with 1 item)',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['cardId'], properties: { cardId: { type: 'string', format: 'uuid' } } } } } },
        responses: {
          '200': { description: 'Card unblocked (paginated)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '404': { description: 'Card not found' },
        },
      },
    },
    // === LOANS ===
    '/api/v1/loans': {
      get: {
        tags: ['Loans'],
        summary: 'List or filter loans (paginated)',
        description: 'Returns a paginated list of loans. Use `id` to fetch a specific loan.',
        parameters: [
          { name: 'id', in: 'query', schema: { type: 'string', format: 'uuid' }, description: 'Filter by loan ID' },
          { name: 'customerId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          { $ref: '#/components/parameters/pageNumber' },
          { $ref: '#/components/parameters/pageSize' },
        ],
        responses: {
          '200': { description: 'Paginated loans', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '403': { description: 'mTLS authentication failed' },
        },
      },
    },
    '/api/v1/loans/schedule': {
      get: {
        tags: ['Loans'],
        summary: 'Get repayment schedule for a loan (paginated)',
        parameters: [
          { name: 'loanId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          { $ref: '#/components/parameters/pageNumber' },
          { $ref: '#/components/parameters/pageSize' },
        ],
        responses: {
          '200': { description: 'Paginated repayment schedule entries', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '404': { description: 'Loan not found' },
        },
      },
    },
    // === CUSTOMER ===
    '/api/v1/customers': {
      get: {
        tags: ['Customer'],
        summary: 'List or filter customers (paginated)',
        description: 'Returns a paginated list of customers. Use `id` to fetch a specific customer.',
        parameters: [
          { name: 'id', in: 'query', schema: { type: 'string', format: 'uuid' }, description: 'Filter by customer ID' },
          { $ref: '#/components/parameters/pageNumber' },
          { $ref: '#/components/parameters/pageSize' },
        ],
        responses: {
          '200': { description: 'Paginated customers', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '403': { description: 'mTLS authentication failed' },
        },
      },
      patch: {
        tags: ['Customer'],
        summary: 'Update customer profile (paginated response with 1 item)',
        description: 'Update a customer by providing `id` in query params. Returns the updated record in a paginated envelope.',
        parameters: [
          { name: 'id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  email: { type: 'string', format: 'email' },
                  phone: { type: 'string' },
                  address: { type: 'object', properties: { street: { type: 'string' }, city: { type: 'string' }, postalCode: { type: 'string' }, country: { type: 'string' } } },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Updated customer (paginated)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '404': { description: 'Customer not found' },
        },
      },
    },
    '/api/v1/customers/kyc': {
      get: {
        tags: ['Customer'],
        summary: 'Get KYC status (paginated)',
        parameters: [
          { name: 'customerId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          { $ref: '#/components/parameters/pageNumber' },
          { $ref: '#/components/parameters/pageSize' },
        ],
        responses: {
          '200': { description: 'KYC status (paginated)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } },
          '404': { description: 'Customer not found' },
        },
      },
    },
  },
};
