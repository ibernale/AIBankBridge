export const neoBank360Spec = {
  openapi: '3.0.3',
  info: {
    title: 'NeoBank360 API',
    version: '2.0.0',
    description:
      'NeoBank360 — a modern REST banking API with OAuth2 client_credentials, refresh tokens, and webhook-based async payment confirmation.',
    contact: { name: 'NeoBank360 Developer Platform', email: 'developers@neobank360.example' },
  },
  servers: [{ url: 'http://localhost:3108', description: 'Development' }],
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
              'webhooks:manage': 'Register and manage webhooks',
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
          bban: { type: 'string' },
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
          creditAccountId: { type: 'string', format: 'uuid' },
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
        },
      },
      WebhookRegistration: {
        type: 'object',
        required: ['callbackUrl', 'events'],
        properties: {
          callbackUrl: { type: 'string', format: 'uri' },
          events: {
            type: 'array',
            items: { type: 'string', enum: ['payment.completed', 'payment.failed', 'payment.pending'] },
          },
          secret: { type: 'string', description: 'Optional HMAC secret for webhook signature verification' },
        },
      },
      WebhookResponse: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          callbackUrl: { type: 'string', format: 'uri' },
          events: { type: 'array', items: { type: 'string' } },
          secret: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
          active: { type: 'boolean' },
        },
      },
      TokenResponse: {
        type: 'object',
        properties: {
          accessToken: { type: 'string' },
          refreshToken: { type: 'string' },
          tokenType: { type: 'string', enum: ['Bearer'] },
          expiresIn: { type: 'integer', description: 'Token lifetime in seconds' },
          scope: { type: 'string' },
        },
      },
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string' },
          message: { type: 'string' },
          statusCode: { type: 'integer' },
          timestamp: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
  paths: {
    '/oauth/token': {
      post: {
        tags: ['Authentication'],
        summary: 'Obtain or refresh an access token',
        description:
          'Supports grant_type=client_credentials (with client_id and client_secret) and grant_type=refresh_token (with refresh_token). Access tokens expire in 300 seconds. Refresh tokens can be used to obtain new access tokens.',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['grant_type'],
                properties: {
                  grant_type: { type: 'string', enum: ['client_credentials', 'refresh_token'] },
                  client_id: { type: 'string', description: 'Required for client_credentials grant' },
                  client_secret: { type: 'string', description: 'Required for client_credentials grant' },
                  refresh_token: { type: 'string', description: 'Required for refresh_token grant' },
                  scope: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Token issued successfully',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/TokenResponse' } } },
          },
          '400': { description: 'Invalid grant type or missing parameters' },
          '401': { description: 'Invalid client credentials or refresh token' },
        },
      },
    },
    '/api/v2/accounts': {
      get: {
        tags: ['Accounts'],
        summary: 'List all accounts',
        parameters: [
          { name: 'customerId', in: 'query', schema: { type: 'string' }, description: 'Filter by customer ID' },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'frozen', 'closed'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': {
            description: 'Paginated list of accounts',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: { type: 'array', items: { $ref: '#/components/schemas/Account' } },
                    meta: {
                      type: 'object',
                      properties: {
                        total: { type: 'integer' },
                        limit: { type: 'integer' },
                        offset: { type: 'integer' },
                      },
                    },
                  },
                },
              },
            },
          },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/api/v2/accounts/{accountId}': {
      get: {
        tags: ['Accounts'],
        summary: 'Get account details',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Account details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Account' } } } },
          '404': { description: 'Account not found' },
        },
      },
    },
    '/api/v2/accounts/{accountId}/balance': {
      get: {
        tags: ['Accounts'],
        summary: 'Get real-time account balance',
        parameters: [{ name: 'accountId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': {
            description: 'Current balance',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    accountId: { type: 'string' },
                    balance: { type: 'number' },
                    availableBalance: { type: 'number' },
                    currency: { type: 'string' },
                    asOf: { type: 'string', format: 'date-time' },
                  },
                },
              },
            },
          },
          '404': { description: 'Account not found' },
        },
      },
    },
    '/api/v2/payments': {
      post: {
        tags: ['Payments'],
        summary: 'Initiate a payment (async — confirmed via webhook)',
        description:
          'Creates a payment with status "pending". The final status is delivered asynchronously via a registered webhook callback after approximately 2 seconds.',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentRequest' } } } },
        responses: {
          '202': {
            description: 'Payment accepted for processing (pending webhook confirmation)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } },
          },
          '400': { description: 'Invalid request body' },
          '404': { description: 'Debit account not found' },
          '422': { description: 'Insufficient funds or business rule violation' },
        },
      },
    },
    '/api/v2/payments/{paymentId}': {
      get: {
        tags: ['Payments'],
        summary: 'Get payment status',
        parameters: [{ name: 'paymentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Payment details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } } },
          '404': { description: 'Payment not found' },
        },
      },
    },
    '/api/v2/payments/history': {
      get: {
        tags: ['Payments'],
        summary: 'Get payment history for an account',
        parameters: [
          { name: 'accountId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'processing', 'completed', 'failed'] } },
          { name: 'fromDate', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'toDate', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': {
            description: 'Paginated payment history',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: { type: 'array', items: { $ref: '#/components/schemas/Payment' } },
                    meta: { type: 'object', properties: { total: { type: 'integer' }, limit: { type: 'integer' }, offset: { type: 'integer' } } },
                  },
                },
              },
            },
          },
          '400': { description: 'Missing accountId parameter' },
        },
      },
    },
    '/api/v2/cards': {
      get: {
        tags: ['Cards'],
        summary: 'List cards',
        parameters: [
          { name: 'customerId', in: 'query', schema: { type: 'string' } },
          { name: 'accountId', in: 'query', schema: { type: 'string' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'blocked', 'expired'] } },
        ],
        responses: {
          '200': {
            description: 'List of cards',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Card' } } } },
              },
            },
          },
        },
      },
    },
    '/api/v2/cards/{cardId}': {
      get: {
        tags: ['Cards'],
        summary: 'Get card details',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Card details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } } },
          '404': { description: 'Card not found' },
        },
      },
    },
    '/api/v2/cards/{cardId}/block': {
      post: {
        tags: ['Cards'],
        summary: 'Block a card',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          content: { 'application/json': { schema: { type: 'object', properties: { reason: { type: 'string' } } } } },
        },
        responses: {
          '200': { description: 'Card blocked', content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } } },
          '404': { description: 'Card not found' },
          '409': { description: 'Card already blocked' },
        },
      },
    },
    '/api/v2/cards/{cardId}/unblock': {
      post: {
        tags: ['Cards'],
        summary: 'Unblock a card',
        parameters: [{ name: 'cardId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Card unblocked', content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } } },
          '404': { description: 'Card not found' },
          '409': { description: 'Card is not blocked' },
        },
      },
    },
    '/api/v2/loans': {
      get: {
        tags: ['Loans'],
        summary: 'List loans for a customer',
        parameters: [
          { name: 'customerId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'paid_off', 'defaulted'] } },
        ],
        responses: {
          '200': {
            description: 'List of loans',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Loan' } } } },
              },
            },
          },
          '400': { description: 'Missing customerId parameter' },
        },
      },
    },
    '/api/v2/loans/{loanId}': {
      get: {
        tags: ['Loans'],
        summary: 'Get loan details',
        parameters: [{ name: 'loanId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Loan details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Loan' } } } },
          '404': { description: 'Loan not found' },
        },
      },
    },
    '/api/v2/loans/{loanId}/schedule': {
      get: {
        tags: ['Loans'],
        summary: 'Get loan repayment schedule',
        parameters: [{ name: 'loanId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': {
            description: 'Repayment schedule',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    loanId: { type: 'string' },
                    schedule: { type: 'array', items: { type: 'object' } },
                  },
                },
              },
            },
          },
          '404': { description: 'Loan not found' },
        },
      },
    },
    '/api/v2/customers/{customerId}': {
      get: {
        tags: ['Customer'],
        summary: 'Get customer profile',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Customer profile', content: { 'application/json': { schema: { $ref: '#/components/schemas/Customer' } } } },
          '404': { description: 'Customer not found' },
        },
      },
      patch: {
        tags: ['Customer'],
        summary: 'Update customer profile',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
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
          '200': { description: 'Customer updated', content: { 'application/json': { schema: { $ref: '#/components/schemas/Customer' } } } },
          '404': { description: 'Customer not found' },
        },
      },
    },
    '/api/v2/customers/{customerId}/kyc': {
      get: {
        tags: ['Customer'],
        summary: 'Get KYC verification status',
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': {
            description: 'KYC status',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    customerId: { type: 'string', format: 'uuid' },
                    kycStatus: { type: 'string', enum: ['verified', 'pending', 'rejected'] },
                    verifiedAt: { type: 'string', format: 'date-time', nullable: true },
                  },
                },
              },
            },
          },
          '404': { description: 'Customer not found' },
        },
      },
    },
    '/api/v2/webhooks/register': {
      post: {
        tags: ['Webhooks'],
        summary: 'Register a webhook callback URL',
        description:
          'Registers a URL to receive asynchronous notifications for payment status updates. When a payment is initiated, the server will deliver a POST request to the registered callback URL with the updated payment object after processing completes (approximately 2 seconds).',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/WebhookRegistration' } } },
        },
        responses: {
          '201': {
            description: 'Webhook registered',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/WebhookResponse' } } },
          },
          '400': { description: 'Invalid callback URL or missing events' },
        },
      },
    },
    '/api/v2/webhooks': {
      get: {
        tags: ['Webhooks'],
        summary: 'List registered webhooks',
        responses: {
          '200': {
            description: 'List of webhooks',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { data: { type: 'array', items: { $ref: '#/components/schemas/WebhookResponse' } } },
                },
              },
            },
          },
        },
      },
    },
    '/api/v2/webhooks/{webhookId}': {
      delete: {
        tags: ['Webhooks'],
        summary: 'Delete a registered webhook',
        parameters: [{ name: 'webhookId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '204': { description: 'Webhook deleted' },
          '404': { description: 'Webhook not found' },
        },
      },
    },
  },
};
