export const atlanticFinanceSpec = {
  openapi: '3.0.3',
  info: {
    title: 'AtlanticFinance API',
    version: '1.0.0',
    description:
      'AtlanticFinance — a HATEOAS-driven REST banking API. Uses JWT Bearer (RS256) authentication and a two-step payment confirmation flow.',
    contact: { name: 'AtlanticFinance API Team', email: 'api@atlanticfinance.example' },
  },
  servers: [{ url: 'http://localhost:3103', description: 'Development' }],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'RS256-signed JWT obtained from /auth/token',
      },
    },
    schemas: {
      TokenRequest: {
        type: 'object',
        required: ['client_id', 'client_secret'],
        properties: {
          client_id: { type: 'string', example: 'atlantic-client' },
          client_secret: { type: 'string', example: 'atlantic-secret-2024' },
          scope: { type: 'string', example: 'accounts:read payments:write cards:read loans:read customer:read' },
        },
      },
      TokenResponse: {
        type: 'object',
        properties: {
          access_token: { type: 'string' },
          token_type: { type: 'string', example: 'Bearer' },
          expires_in: { type: 'integer', example: 3600 },
          scope: { type: 'string' },
        },
      },
      Link: {
        type: 'object',
        properties: {
          href: { type: 'string', format: 'uri' },
          method: { type: 'string', enum: ['GET', 'POST', 'PATCH', 'DELETE'] },
        },
      },
      Account: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          customerId: { type: 'string', format: 'uuid' },
          iban: { type: 'string' },
          bban: { type: 'string' },
          currency: { type: 'string' },
          balance: { type: 'number' },
          availableBalance: { type: 'number' },
          accountType: { type: 'string', enum: ['checking', 'savings', 'business'] },
          status: { type: 'string', enum: ['active', 'frozen', 'closed'] },
          name: { type: 'string' },
          openedDate: { type: 'string', format: 'date' },
          _links: {
            type: 'object',
            properties: {
              self: { $ref: '#/components/schemas/Link' },
              balance: { $ref: '#/components/schemas/Link' },
              cards: { $ref: '#/components/schemas/Link' },
              payments: { $ref: '#/components/schemas/Link' },
            },
          },
        },
      },
      Balance: {
        type: 'object',
        properties: {
          accountId: { type: 'string', format: 'uuid' },
          balance: { type: 'number' },
          availableBalance: { type: 'number' },
          currency: { type: 'string' },
          asOf: { type: 'string', format: 'date-time' },
          _links: {
            type: 'object',
            properties: {
              self: { $ref: '#/components/schemas/Link' },
              account: { $ref: '#/components/schemas/Link' },
            },
          },
        },
      },
      PaymentInitiateRequest: {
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
      Payment: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          debitAccountId: { type: 'string', format: 'uuid' },
          creditAccountId: { type: 'string', format: 'uuid' },
          creditorIban: { type: 'string' },
          creditorName: { type: 'string' },
          amount: { type: 'number' },
          currency: { type: 'string' },
          reference: { type: 'string' },
          status: {
            type: 'string',
            enum: ['requires_confirmation', 'processing', 'completed', 'failed', 'pending'],
          },
          createdAt: { type: 'string', format: 'date-time' },
          executedAt: { type: 'string', format: 'date-time', nullable: true },
          failureReason: { type: 'string', nullable: true },
          _links: {
            type: 'object',
            properties: {
              self: { $ref: '#/components/schemas/Link' },
              confirm: { $ref: '#/components/schemas/Link' },
              debitAccount: { $ref: '#/components/schemas/Link' },
            },
          },
        },
      },
      Card: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          accountId: { type: 'string', format: 'uuid' },
          customerId: { type: 'string', format: 'uuid' },
          maskedNumber: { type: 'string' },
          cardType: { type: 'string', enum: ['debit', 'credit'] },
          brand: { type: 'string', enum: ['visa', 'mastercard'] },
          expiryDate: { type: 'string' },
          status: { type: 'string', enum: ['active', 'blocked', 'expired'] },
          dailyLimit: { type: 'number' },
          monthlyLimit: { type: 'number' },
          _links: {
            type: 'object',
            properties: {
              self: { $ref: '#/components/schemas/Link' },
              block: { $ref: '#/components/schemas/Link' },
              unblock: { $ref: '#/components/schemas/Link' },
              account: { $ref: '#/components/schemas/Link' },
            },
          },
        },
      },
      Loan: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          customerId: { type: 'string', format: 'uuid' },
          accountId: { type: 'string', format: 'uuid' },
          loanType: { type: 'string', enum: ['personal', 'mortgage', 'business', 'auto'] },
          principalAmount: { type: 'number' },
          outstandingAmount: { type: 'number' },
          interestRate: { type: 'number' },
          currency: { type: 'string' },
          startDate: { type: 'string', format: 'date' },
          endDate: { type: 'string', format: 'date' },
          status: { type: 'string', enum: ['active', 'paid_off', 'defaulted'] },
          monthlyPayment: { type: 'number' },
          _links: {
            type: 'object',
            properties: {
              self: { $ref: '#/components/schemas/Link' },
              schedule: { $ref: '#/components/schemas/Link' },
              account: { $ref: '#/components/schemas/Link' },
            },
          },
        },
      },
      RepaymentScheduleEntry: {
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
          kycVerifiedAt: { type: 'string', format: 'date-time', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          _links: {
            type: 'object',
            properties: {
              self: { $ref: '#/components/schemas/Link' },
              kyc: { $ref: '#/components/schemas/Link' },
              accounts: { $ref: '#/components/schemas/Link' },
            },
          },
        },
      },
      CustomerUpdateRequest: {
        type: 'object',
        properties: {
          email: { type: 'string', format: 'email' },
          phone: { type: 'string' },
          address: {
            type: 'object',
            properties: {
              street: { type: 'string' },
              city: { type: 'string' },
              postalCode: { type: 'string' },
              country: { type: 'string' },
            },
          },
        },
      },
      KycStatus: {
        type: 'object',
        properties: {
          customerId: { type: 'string', format: 'uuid' },
          kycStatus: { type: 'string', enum: ['verified', 'pending', 'rejected'] },
          verifiedAt: { type: 'string', format: 'date-time', nullable: true },
          _links: {
            type: 'object',
            properties: {
              self: { $ref: '#/components/schemas/Link' },
              customer: { $ref: '#/components/schemas/Link' },
            },
          },
        },
      },
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string' },
          message: { type: 'string' },
          _links: {
            type: 'object',
            properties: {
              documentation: { $ref: '#/components/schemas/Link' },
            },
          },
        },
      },
      PaginatedResponse: {
        type: 'object',
        properties: {
          data: { type: 'array', items: {} },
          total: { type: 'integer' },
          limit: { type: 'integer' },
          offset: { type: 'integer' },
          _links: {
            type: 'object',
            properties: {
              self: { $ref: '#/components/schemas/Link' },
              next: { $ref: '#/components/schemas/Link' },
              prev: { $ref: '#/components/schemas/Link' },
            },
          },
        },
      },
    },
    responses: {
      Unauthorized: {
        description: 'Missing or invalid JWT Bearer token',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' },
            example: { error: 'Unauthorized', message: 'Missing or invalid Bearer token' },
          },
        },
      },
      NotFound: {
        description: 'Resource not found',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' },
            example: { error: 'Not Found', message: 'Resource not found' },
          },
        },
      },
    },
  },
  paths: {
    '/auth/token': {
      post: {
        summary: 'Obtain JWT access token',
        description: 'Exchange client credentials for a RS256-signed JWT Bearer token.',
        tags: ['Authentication'],
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/TokenRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'JWT token issued',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/TokenResponse' },
              },
            },
          },
          '401': {
            description: 'Invalid client credentials',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
        },
      },
    },
    '/api/v1/accounts': {
      get: {
        summary: 'List accounts',
        description: 'Retrieve a paginated list of customer accounts. Supports filtering by customerId and status.',
        tags: ['Accounts'],
        parameters: [
          { name: 'customerId', in: 'query', schema: { type: 'string' }, description: 'Filter by customer ID' },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'frozen', 'closed'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': {
            description: 'Paginated list of accounts with HATEOAS links',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/PaginatedResponse' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/api/v1/accounts/{accountId}': {
      get: {
        summary: 'Get account details',
        description: 'Retrieve full details for a specific account, including HATEOAS links to related resources.',
        tags: ['Accounts'],
        parameters: [
          { name: 'accountId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Account details with links',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Account' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/v1/accounts/{accountId}/balance': {
      get: {
        summary: 'Get account balance',
        description: 'Retrieve the current balance and available balance for an account.',
        tags: ['Accounts'],
        parameters: [
          { name: 'accountId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Balance information',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Balance' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/v1/payments/initiate': {
      post: {
        summary: 'Initiate a payment (step 1 of 2)',
        description:
          'Create a new payment that requires confirmation. Returns status `requires_confirmation`. Must be followed by POST /api/v1/payments/{id}/confirm to execute.',
        tags: ['Payments'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/PaymentInitiateRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Payment created with status requires_confirmation',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } },
          },
          '400': {
            description: 'Missing required fields',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': {
            description: 'Debit account not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
          '422': {
            description: 'Insufficient funds',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
        },
      },
    },
    '/api/v1/payments/{paymentId}/confirm': {
      post: {
        summary: 'Confirm a payment (step 2 of 2)',
        description:
          'Confirm a previously initiated payment. Only payments with status `requires_confirmation` can be confirmed. Moves status to `processing`.',
        tags: ['Payments'],
        parameters: [
          { name: 'paymentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Payment confirmed and moved to processing',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
          '409': {
            description: 'Payment is not in requires_confirmation status',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
        },
      },
    },
    '/api/v1/payments/{paymentId}': {
      get: {
        summary: 'Get payment status',
        description: 'Retrieve the current status and details of a specific payment.',
        tags: ['Payments'],
        parameters: [
          { name: 'paymentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Payment details',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/v1/payments/history': {
      get: {
        summary: 'Get payment history',
        description: 'Retrieve paginated payment history for a specific account.',
        tags: ['Payments'],
        parameters: [
          { name: 'accountId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': {
            description: 'Paginated payment history',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PaginatedResponse' } } },
          },
          '400': {
            description: 'Missing accountId parameter',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/api/v1/cards': {
      get: {
        summary: 'List cards',
        description: 'Retrieve cards filtered by customerId or accountId.',
        tags: ['Cards'],
        parameters: [
          { name: 'customerId', in: 'query', schema: { type: 'string' } },
          { name: 'accountId', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'List of cards with HATEOAS links',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PaginatedResponse' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/api/v1/cards/{cardId}': {
      get: {
        summary: 'Get card details',
        description: 'Retrieve full details for a specific card with links to block/unblock actions.',
        tags: ['Cards'],
        parameters: [
          { name: 'cardId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Card details',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/v1/cards/{cardId}/block': {
      post: {
        summary: 'Block a card',
        description: 'Block an active card. Returns updated card with blocked status.',
        tags: ['Cards'],
        parameters: [
          { name: 'cardId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Card blocked',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/v1/cards/{cardId}/unblock': {
      post: {
        summary: 'Unblock a card',
        description: 'Unblock a previously blocked card. Returns updated card with active status.',
        tags: ['Cards'],
        parameters: [
          { name: 'cardId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Card unblocked',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/v1/loans': {
      get: {
        summary: 'List loans',
        description: 'Retrieve all loans for a customer.',
        tags: ['Loans'],
        parameters: [
          { name: 'customerId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'List of loans with HATEOAS links',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PaginatedResponse' } } },
          },
          '400': {
            description: 'Missing customerId parameter',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/api/v1/loans/{loanId}': {
      get: {
        summary: 'Get loan details',
        description: 'Retrieve full details of a specific loan including HATEOAS links to schedule and associated account.',
        tags: ['Loans'],
        parameters: [
          { name: 'loanId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Loan details',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Loan' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/v1/loans/{loanId}/schedule': {
      get: {
        summary: 'Get repayment schedule',
        description: 'Retrieve the full repayment schedule for a loan.',
        tags: ['Loans'],
        parameters: [
          { name: 'loanId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Repayment schedule',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    loanId: { type: 'string', format: 'uuid' },
                    schedule: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/RepaymentScheduleEntry' },
                    },
                    _links: {
                      type: 'object',
                      properties: {
                        self: { $ref: '#/components/schemas/Link' },
                        loan: { $ref: '#/components/schemas/Link' },
                      },
                    },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/v1/customers/{customerId}': {
      get: {
        summary: 'Get customer profile',
        description: 'Retrieve the full profile for a customer with HATEOAS links to related resources.',
        tags: ['Customer'],
        parameters: [
          { name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Customer profile',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Customer' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
      patch: {
        summary: 'Update contact details',
        description: 'Update customer contact information (email, phone, address).',
        tags: ['Customer'],
        parameters: [
          { name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CustomerUpdateRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Updated customer profile',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Customer' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/v1/customers/{customerId}/kyc': {
      get: {
        summary: 'Get KYC status',
        description: 'Retrieve the Know Your Customer verification status for a customer.',
        tags: ['Customer'],
        parameters: [
          { name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'KYC status',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/KycStatus' } } },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
  },
  tags: [
    { name: 'Authentication', description: 'JWT token management' },
    { name: 'Accounts', description: 'Bank account operations' },
    { name: 'Payments', description: 'Two-step payment initiation and confirmation' },
    { name: 'Cards', description: 'Card management and controls' },
    { name: 'Loans', description: 'Loan information and repayment schedules' },
    { name: 'Customer', description: 'Customer profile and KYC' },
  ],
};
