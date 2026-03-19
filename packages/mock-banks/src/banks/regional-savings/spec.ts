export const regionalSavingsSpec = {
  openapi: '3.0.3',
  info: {
    title: 'RegionalSavings API',
    version: '1.0.0',
    description:
      'RegionalSavings — a REST banking API secured with HMAC-SHA256 signed requests. ' +
      'Features cursor-based pagination and non-standard error codes (always HTTP 200 with success/error envelope).',
    contact: { name: 'RegionalSavings API Team', email: 'api@regionalsavings.example' },
  },
  servers: [{ url: 'http://localhost:3109', description: 'Development' }],
  security: [{ hmacAuth: [] }],
  components: {
    securitySchemes: {
      hmacAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Signature',
        description:
          'HMAC-SHA256 signature of method+path+timestamp+body. ' +
          'Also requires X-Api-Key and X-Timestamp headers.',
      },
    },
    schemas: {
      SuccessResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: { type: 'object' },
          cursor: {
            type: 'object',
            properties: {
              next: { type: 'string', nullable: true, description: 'Base64-encoded cursor for next page' },
              hasMore: { type: 'boolean' },
            },
          },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          errorCode: {
            type: 'string',
            enum: ['RS_001', 'RS_002', 'RS_003', 'RS_004', 'RS_005'],
            description: 'RS_001=Not Found, RS_002=Validation Error, RS_003=Auth Error, RS_004=Rate Limit, RS_005=Internal Error',
          },
          errorMessage: { type: 'string' },
        },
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
          name: { type: 'string' },
          openedDate: { type: 'string', format: 'date' },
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
          failureReason: { type: 'string', nullable: true },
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
          customerId: { type: 'string', format: 'uuid' },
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
        },
      },
      KycStatus: {
        type: 'object',
        properties: {
          customerId: { type: 'string', format: 'uuid' },
          kycStatus: { type: 'string', enum: ['verified', 'pending', 'rejected'] },
          verifiedAt: { type: 'string', format: 'date-time', nullable: true },
        },
      },
    },
  },
  paths: {
    // === ACCOUNTS ===
    '/api/v1/accounts': {
      get: {
        tags: ['Accounts'],
        summary: 'List all accounts',
        description: 'Returns a cursor-paginated list of accounts. All responses are HTTP 200 with success/error envelope.',
        parameters: [
          { name: 'customerId', in: 'query', schema: { type: 'string' }, description: 'Filter by customer ID' },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'frozen', 'closed'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 }, description: 'Page size (max 100)' },
          { name: 'cursor', in: 'query', schema: { type: 'string' }, description: 'Base64-encoded cursor from previous response' },
        ],
        responses: {
          '200': {
            description: 'Success envelope with account list and cursor, or error envelope',
            content: {
              'application/json': {
                schema: {
                  oneOf: [
                    { $ref: '#/components/schemas/SuccessResponse' },
                    { $ref: '#/components/schemas/ErrorResponse' },
                  ],
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/accounts/{accountId}': {
      get: {
        tags: ['Accounts'],
        summary: 'Get account details',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Account details or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },
    '/api/v1/accounts/{accountId}/balance': {
      get: {
        tags: ['Accounts'],
        summary: 'Get account balance',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Balance or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },

    // === PAYMENTS ===
    '/api/v1/payments': {
      post: {
        tags: ['Payments'],
        summary: 'Initiate a payment',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentRequest' } } },
        },
        responses: {
          '200': {
            description: 'Payment initiated or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },
    '/api/v1/payments/{paymentId}': {
      get: {
        tags: ['Payments'],
        summary: 'Get payment status',
        parameters: [{ name: 'paymentId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Payment details or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },
    '/api/v1/payments/history': {
      get: {
        tags: ['Payments'],
        summary: 'Payment history for an account',
        parameters: [
          { name: 'accountId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'cursor', in: 'query', schema: { type: 'string' }, description: 'Base64-encoded cursor' },
        ],
        responses: {
          '200': {
            description: 'Payment history or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },

    // === CARDS ===
    '/api/v1/cards': {
      get: {
        tags: ['Cards'],
        summary: 'List cards',
        parameters: [
          { name: 'customerId', in: 'query', schema: { type: 'string' } },
          { name: 'accountId', in: 'query', schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'cursor', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Card list or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },
    '/api/v1/cards/{cardId}': {
      get: {
        tags: ['Cards'],
        summary: 'Get card details',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Card details or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },
    '/api/v1/cards/{cardId}/block': {
      post: {
        tags: ['Cards'],
        summary: 'Block a card',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Card blocked or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },
    '/api/v1/cards/{cardId}/unblock': {
      post: {
        tags: ['Cards'],
        summary: 'Unblock a card',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Card unblocked or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },

    // === LOANS ===
    '/api/v1/loans': {
      get: {
        tags: ['Loans'],
        summary: 'List loans',
        parameters: [
          { name: 'customerId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'cursor', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Loan list or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },
    '/api/v1/loans/{loanId}': {
      get: {
        tags: ['Loans'],
        summary: 'Get loan details',
        parameters: [{ name: 'loanId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Loan details or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },
    '/api/v1/loans/{loanId}/schedule': {
      get: {
        tags: ['Loans'],
        summary: 'Get repayment schedule',
        parameters: [{ name: 'loanId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Repayment schedule or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },

    // === CUSTOMER ===
    '/api/v1/customers/{customerId}': {
      get: {
        tags: ['Customer'],
        summary: 'Get customer profile',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Customer profile or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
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
            },
          },
        },
        responses: {
          '200': {
            description: 'Customer updated or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },
    '/api/v1/customers/{customerId}/kyc': {
      get: {
        tags: ['Customer'],
        summary: 'Get KYC status',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'KYC status or error envelope',
            content: { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/SuccessResponse' }, { $ref: '#/components/schemas/ErrorResponse' }] } } },
          },
        },
      },
    },
  },
};
