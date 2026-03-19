export const mediterraneoBankSpec = {
  openapi: '3.0.3',
  info: {
    title: 'MediterraneoBank API',
    version: '1.0.0',
    description:
      'MediterraneoBank — a verbose REST banking API. All monetary amounts are expressed in cents (integer). Uses API Key authentication via the X-API-Key header. All responses are wrapped in a verbose envelope: { result: { ... }, metadata: { timestamp, requestId } }.',
    contact: { name: 'MediterraneoBank API Team', email: 'api@mediterraneobank.example' },
  },
  servers: [{ url: 'http://localhost:3102', description: 'Development' }],
  security: [{ apiKey: [] }],
  components: {
    securitySchemes: {
      apiKey: {
        type: 'apiKey',
        in: 'header',
        name: 'X-API-Key',
        description: 'API key for authentication. Pass in the X-API-Key header.',
      },
    },
    schemas: {
      VerboseEnvelope: {
        type: 'object',
        description: 'All responses are wrapped in this envelope',
        properties: {
          result: { type: 'object', description: 'The actual response payload' },
          metadata: {
            type: 'object',
            properties: {
              timestamp: { type: 'string', format: 'date-time' },
              requestId: { type: 'string', format: 'uuid' },
            },
          },
        },
      },
      Account: {
        type: 'object',
        properties: {
          accountId: { type: 'string', format: 'uuid' },
          customerId: { type: 'string', format: 'uuid' },
          iban: { type: 'string', description: 'International Bank Account Number' },
          currency: { type: 'string' },
          balanceCents: { type: 'integer', description: 'Current balance in cents' },
          availableBalanceCents: { type: 'integer', description: 'Available balance in cents' },
          accountType: { type: 'string', enum: ['checking', 'savings', 'business'] },
          accountStatus: { type: 'string', enum: ['active', 'frozen', 'closed'] },
          accountName: { type: 'string' },
          openedDate: { type: 'string', format: 'date' },
        },
      },
      AccountBalance: {
        type: 'object',
        properties: {
          accountId: { type: 'string', format: 'uuid' },
          balanceCents: { type: 'integer', description: 'Current balance in cents' },
          availableBalanceCents: { type: 'integer', description: 'Available balance in cents' },
          currency: { type: 'string' },
          balanceAsOf: { type: 'string', format: 'date-time' },
        },
      },
      Payment: {
        type: 'object',
        properties: {
          paymentId: { type: 'string', format: 'uuid' },
          debitAccountId: { type: 'string', format: 'uuid' },
          creditAccountId: { type: 'string', format: 'uuid' },
          creditorIban: { type: 'string' },
          creditorName: { type: 'string' },
          amountCents: { type: 'integer', description: 'Payment amount in cents' },
          currency: { type: 'string' },
          paymentReference: { type: 'string' },
          paymentStatus: { type: 'string', enum: ['pending', 'processing', 'completed', 'failed', 'requires_confirmation'] },
          createdAt: { type: 'string', format: 'date-time' },
          executedAt: { type: 'string', format: 'date-time', nullable: true },
          failureReason: { type: 'string', nullable: true },
        },
      },
      PaymentInitiationRequest: {
        type: 'object',
        required: ['debitAccountId', 'creditorIban', 'creditorName', 'amountCents', 'currency'],
        properties: {
          debitAccountId: { type: 'string', format: 'uuid' },
          creditorIban: { type: 'string', description: 'Creditor IBAN' },
          creditorName: { type: 'string' },
          amountCents: { type: 'integer', minimum: 1, description: 'Amount in cents' },
          currency: { type: 'string' },
          paymentReference: { type: 'string' },
        },
      },
      Card: {
        type: 'object',
        properties: {
          cardId: { type: 'string', format: 'uuid' },
          accountId: { type: 'string', format: 'uuid' },
          customerId: { type: 'string', format: 'uuid' },
          maskedCardNumber: { type: 'string' },
          cardType: { type: 'string', enum: ['debit', 'credit'] },
          cardBrand: { type: 'string', enum: ['visa', 'mastercard'] },
          expiryDate: { type: 'string' },
          cardStatus: { type: 'string', enum: ['active', 'blocked', 'expired'] },
          dailyLimitCents: { type: 'integer', description: 'Daily spending limit in cents' },
          monthlyLimitCents: { type: 'integer', description: 'Monthly spending limit in cents' },
        },
      },
      Loan: {
        type: 'object',
        properties: {
          loanId: { type: 'string', format: 'uuid' },
          customerId: { type: 'string', format: 'uuid' },
          accountId: { type: 'string', format: 'uuid' },
          loanType: { type: 'string', enum: ['personal', 'mortgage', 'business', 'auto'] },
          principalAmountCents: { type: 'integer', description: 'Original principal in cents' },
          outstandingAmountCents: { type: 'integer', description: 'Outstanding amount in cents' },
          interestRate: { type: 'number', description: 'Annual interest rate as percentage' },
          currency: { type: 'string' },
          startDate: { type: 'string', format: 'date' },
          endDate: { type: 'string', format: 'date' },
          loanStatus: { type: 'string', enum: ['active', 'paid_off', 'defaulted'] },
          monthlyPaymentCents: { type: 'integer', description: 'Monthly payment in cents' },
        },
      },
      RepaymentScheduleEntry: {
        type: 'object',
        properties: {
          installmentNumber: { type: 'integer' },
          dueDate: { type: 'string', format: 'date' },
          principalCents: { type: 'integer' },
          interestCents: { type: 'integer' },
          totalAmountCents: { type: 'integer' },
          installmentStatus: { type: 'string', enum: ['paid', 'pending', 'overdue'] },
        },
      },
      Customer: {
        type: 'object',
        properties: {
          customerId: { type: 'string', format: 'uuid' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          emailAddress: { type: 'string', format: 'email' },
          phoneNumber: { type: 'string' },
          dateOfBirth: { type: 'string', format: 'date' },
          residentialAddress: {
            type: 'object',
            properties: {
              streetAddress: { type: 'string' },
              city: { type: 'string' },
              postalCode: { type: 'string' },
              countryCode: { type: 'string' },
            },
          },
          kycStatus: { type: 'string', enum: ['verified', 'pending', 'rejected'] },
          kycVerifiedAt: { type: 'string', format: 'date-time', nullable: true },
          customerSince: { type: 'string', format: 'date-time' },
        },
      },
      CustomerUpdateRequest: {
        type: 'object',
        properties: {
          emailAddress: { type: 'string', format: 'email' },
          phoneNumber: { type: 'string' },
          residentialAddress: {
            type: 'object',
            properties: {
              streetAddress: { type: 'string' },
              city: { type: 'string' },
              postalCode: { type: 'string' },
              countryCode: { type: 'string' },
            },
          },
        },
      },
      KycStatus: {
        type: 'object',
        properties: {
          customerId: { type: 'string', format: 'uuid' },
          kycStatus: { type: 'string', enum: ['verified', 'pending', 'rejected'] },
          kycVerifiedAt: { type: 'string', format: 'date-time', nullable: true },
          lastCheckedAt: { type: 'string', format: 'date-time' },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          result: {
            type: 'object',
            properties: {
              errorCode: { type: 'string' },
              errorMessage: { type: 'string' },
              statusCode: { type: 'integer' },
            },
          },
          metadata: {
            type: 'object',
            properties: {
              timestamp: { type: 'string', format: 'date-time' },
              requestId: { type: 'string', format: 'uuid' },
            },
          },
        },
      },
    },
  },
  paths: {
    '/api/v1/accounts': {
      get: {
        tags: ['Accounts'],
        summary: 'List all accounts',
        description: 'Retrieve a paginated list of all accounts. Optionally filter by customerId or account status.',
        parameters: [
          { name: 'customerId', in: 'query', description: 'Filter accounts by customer ID', schema: { type: 'string', format: 'uuid' } },
          { name: 'accountStatus', in: 'query', description: 'Filter accounts by status', schema: { type: 'string', enum: ['active', 'frozen', 'closed'] } },
          { name: 'limit', in: 'query', description: 'Maximum number of results to return', schema: { type: 'integer', default: 20 } },
          { name: 'offset', in: 'query', description: 'Number of results to skip', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': {
            description: 'A paginated list of accounts with balances in cents',
            content: { 'application/json': { schema: { type: 'object', properties: { result: { type: 'object', properties: { accounts: { type: 'array', items: { $ref: '#/components/schemas/Account' } }, totalCount: { type: 'integer' }, limit: { type: 'integer' }, offset: { type: 'integer' } } }, metadata: { type: 'object', properties: { timestamp: { type: 'string' }, requestId: { type: 'string' } } } } } } },
          },
          '401': { description: 'Unauthorized - missing or invalid API key', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        },
      },
    },
    '/api/v1/accounts/{accountId}': {
      get: {
        tags: ['Accounts'],
        summary: 'Get account details',
        description: 'Retrieve detailed information for a single account. All monetary values are in cents.',
        parameters: [{ name: 'accountId', in: 'path', required: true, description: 'Unique account identifier', schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Account details with balances in cents', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/Account' }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Account not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        },
      },
    },
    '/api/v1/accounts/{accountId}/balance': {
      get: {
        tags: ['Accounts'],
        summary: 'Get account balance',
        description: 'Retrieve the current and available balance for an account. All amounts are in cents.',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Account balance in cents', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/AccountBalance' }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Account not found' },
        },
      },
    },
    '/api/v1/payments': {
      post: {
        tags: ['Payments'],
        summary: 'Initiate a new payment transfer',
        description: 'Create a new payment. Amount must be provided in cents (integer). Only IBAN is accepted for creditor identification.',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentInitiationRequest' } } },
        },
        responses: {
          '201': { description: 'Payment successfully initiated', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/Payment' }, metadata: { type: 'object' } } } } } },
          '400': { description: 'Invalid request - missing required fields or invalid IBAN' },
          '404': { description: 'Debit account not found' },
          '422': { description: 'Insufficient funds in debit account' },
        },
      },
    },
    '/api/v1/payments/{paymentId}': {
      get: {
        tags: ['Payments'],
        summary: 'Get payment status',
        description: 'Retrieve the current status and details of a payment. Amount is in cents.',
        parameters: [{ name: 'paymentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Payment details', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/Payment' }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Payment not found' },
        },
      },
    },
    '/api/v1/payments/history': {
      get: {
        tags: ['Payments'],
        summary: 'Get payment history for an account',
        description: 'Retrieve a paginated list of payments for a specific account. All amounts in cents.',
        parameters: [
          { name: 'accountId', in: 'query', required: true, description: 'The account ID to retrieve history for', schema: { type: 'string', format: 'uuid' } },
          { name: 'fromDate', in: 'query', description: 'Filter payments from this date', schema: { type: 'string', format: 'date' } },
          { name: 'toDate', in: 'query', description: 'Filter payments up to this date', schema: { type: 'string', format: 'date' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': { description: 'Paginated payment history', content: { 'application/json': { schema: { type: 'object', properties: { result: { type: 'object', properties: { payments: { type: 'array', items: { $ref: '#/components/schemas/Payment' } }, totalCount: { type: 'integer' } } }, metadata: { type: 'object' } } } } } },
          '400': { description: 'Missing accountId parameter' },
        },
      },
    },
    '/api/v1/cards': {
      get: {
        tags: ['Cards'],
        summary: 'List cards',
        description: 'Retrieve all cards, optionally filtered by customerId or accountId. Limits are in cents.',
        parameters: [
          { name: 'customerId', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { name: 'accountId', in: 'query', schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'List of cards', content: { 'application/json': { schema: { type: 'object', properties: { result: { type: 'object', properties: { cards: { type: 'array', items: { $ref: '#/components/schemas/Card' } }, totalCount: { type: 'integer' } } }, metadata: { type: 'object' } } } } } },
        },
      },
    },
    '/api/v1/cards/{cardId}': {
      get: {
        tags: ['Cards'],
        summary: 'Get card details',
        description: 'Retrieve detailed information for a specific card. Limits are in cents.',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Card details', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/Card' }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Card not found' },
        },
      },
    },
    '/api/v1/cards/{cardId}/block': {
      post: {
        tags: ['Cards'],
        summary: 'Block a card',
        description: 'Block a card to prevent any further transactions.',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Card successfully blocked', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/Card' }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Card not found' },
        },
      },
    },
    '/api/v1/cards/{cardId}/unblock': {
      post: {
        tags: ['Cards'],
        summary: 'Unblock a card',
        description: 'Unblock a previously blocked card to re-enable transactions.',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Card successfully unblocked', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/Card' }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Card not found' },
        },
      },
    },
    '/api/v1/loans': {
      get: {
        tags: ['Loans'],
        summary: 'List loans',
        description: 'Retrieve all loans for a customer. All monetary amounts are in cents.',
        parameters: [{ name: 'customerId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'List of loans', content: { 'application/json': { schema: { type: 'object', properties: { result: { type: 'object', properties: { loans: { type: 'array', items: { $ref: '#/components/schemas/Loan' } }, totalCount: { type: 'integer' } } }, metadata: { type: 'object' } } } } } },
          '400': { description: 'Missing customerId parameter' },
        },
      },
    },
    '/api/v1/loans/{loanId}': {
      get: {
        tags: ['Loans'],
        summary: 'Get loan details',
        description: 'Retrieve detailed information for a specific loan. All monetary amounts are in cents.',
        parameters: [{ name: 'loanId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Loan details', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/Loan' }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Loan not found' },
        },
      },
    },
    '/api/v1/loans/{loanId}/repayment-schedule': {
      get: {
        tags: ['Loans'],
        summary: 'Get repayment schedule',
        description: 'Retrieve the full repayment schedule for a loan. All amounts in cents.',
        parameters: [{ name: 'loanId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Repayment schedule', content: { 'application/json': { schema: { type: 'object', properties: { result: { type: 'object', properties: { loanId: { type: 'string' }, repaymentSchedule: { type: 'array', items: { $ref: '#/components/schemas/RepaymentScheduleEntry' } } } }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Loan not found' },
        },
      },
    },
    '/api/v1/customers/{customerId}': {
      get: {
        tags: ['Customer'],
        summary: 'Get customer profile',
        description: 'Retrieve the full profile for a customer including personal details and KYC status.',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Customer profile', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/Customer' }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Customer not found' },
        },
      },
      patch: {
        tags: ['Customer'],
        summary: 'Update customer contact details',
        description: 'Update contact information for a customer. Only the fields provided will be updated.',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CustomerUpdateRequest' } } },
        },
        responses: {
          '200': { description: 'Customer updated', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/Customer' }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Customer not found' },
        },
      },
    },
    '/api/v1/customers/{customerId}/kyc-status': {
      get: {
        tags: ['Customer'],
        summary: 'Get KYC status',
        description: 'Retrieve the Know Your Customer verification status for a customer.',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'KYC status details', content: { 'application/json': { schema: { type: 'object', properties: { result: { $ref: '#/components/schemas/KycStatus' }, metadata: { type: 'object' } } } } } },
          '404': { description: 'Customer not found' },
        },
      },
    },
  },
};
