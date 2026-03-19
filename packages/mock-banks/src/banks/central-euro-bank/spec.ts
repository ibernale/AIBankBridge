export const centralEuroBankSpec = {
  openapi: '3.0.3',
  info: {
    title: 'CentralEuroBank RPC API',
    version: '1.0.0',
    description:
      'CentralEuroBank — an RPC-style banking API over HTTP using XML request/response bodies. ' +
      'All operations are POST requests to /rpc/{action}. Authentication uses OAuth2 password flow.',
    contact: { name: 'CentralEuroBank API Team', email: 'api@centraleurobank.example' },
  },
  servers: [{ url: 'http://localhost:3104', description: 'Development' }],
  security: [{ oauth2: ['accounts:read', 'payments:write', 'cards:read', 'loans:read', 'customer:read'] }],
  components: {
    securitySchemes: {
      oauth2: {
        type: 'oauth2',
        flows: {
          password: {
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
        description: 'Returned within <response><account>...</account></response> XML envelope',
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
        description: 'Returned as <response><error>...</error><message>...</message></response>',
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
        summary: 'Get access token (OAuth2 password flow)',
        description:
          'Authenticates using OAuth2 resource owner password credentials grant. ' +
          'Accepts form-encoded body with grant_type=password, username, password, client_id, and client_secret.',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/x-www-form-urlencoded': {
              schema: {
                type: 'object',
                required: ['grant_type', 'username', 'password', 'client_id', 'client_secret'],
                properties: {
                  grant_type: { type: 'string', enum: ['password'] },
                  username: { type: 'string' },
                  password: { type: 'string' },
                  client_id: { type: 'string' },
                  client_secret: { type: 'string' },
                  scope: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Token issued',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    access_token: { type: 'string' },
                    token_type: { type: 'string' },
                    expires_in: { type: 'integer' },
                    scope: { type: 'string' },
                  },
                },
              },
            },
          },
          '400': { description: 'Unsupported grant type' },
          '401': { description: 'Invalid credentials' },
        },
      },
    },

    // === ACCOUNTS ===
    '/rpc/getAccounts': {
      post: {
        tags: ['Accounts'],
        summary: 'List all accounts',
        description: 'RPC action: getAccounts. Send optional filters in XML <request> body.',
        requestBody: {
          required: false,
          content: {
            'application/xml': {
              schema: {
                type: 'object',
                properties: {
                  customerId: { type: 'string' },
                  status: { type: 'string', enum: ['active', 'frozen', 'closed'] },
                  limit: { type: 'integer', default: 20 },
                  offset: { type: 'integer', default: 0 },
                },
              },
              example: '<request><customerId>uuid</customerId><limit>20</limit><offset>0</offset></request>',
            },
          },
        },
        responses: {
          '200': {
            description: 'List of accounts in XML',
            content: {
              'application/xml': {
                schema: { type: 'object', properties: { accounts: { type: 'array', items: { $ref: '#/components/schemas/Account' } }, total: { type: 'integer' } } },
              },
            },
          },
        },
      },
    },
    '/rpc/getAccountById': {
      post: {
        tags: ['Accounts'],
        summary: 'Get account details',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['accountId'], properties: { accountId: { type: 'string' } } },
              example: '<request><accountId>uuid</accountId></request>',
            },
          },
        },
        responses: {
          '200': { description: 'Account details in XML', content: { 'application/xml': { schema: { $ref: '#/components/schemas/Account' } } } },
          '404': { description: 'Account not found' },
        },
      },
    },
    '/rpc/getAccountBalance': {
      post: {
        tags: ['Accounts'],
        summary: 'Get account balance',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['accountId'], properties: { accountId: { type: 'string' } } },
              example: '<request><accountId>uuid</accountId></request>',
            },
          },
        },
        responses: {
          '200': {
            description: 'Balance in XML',
            content: {
              'application/xml': {
                schema: { type: 'object', properties: { accountId: { type: 'string' }, balance: { type: 'number' }, availableBalance: { type: 'number' }, currency: { type: 'string' }, asOf: { type: 'string', format: 'date-time' } } },
              },
            },
          },
          '404': { description: 'Account not found' },
        },
      },
    },

    // === PAYMENTS ===
    '/rpc/initiatePayment': {
      post: {
        tags: ['Payments'],
        summary: 'Initiate a payment',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { $ref: '#/components/schemas/PaymentRequest' },
              example: '<request><debitAccountId>uuid</debitAccountId><creditorIban>DE...</creditorIban><creditorName>Name</creditorName><amount>100.00</amount><currency>EUR</currency><reference>Ref</reference></request>',
            },
          },
        },
        responses: {
          '200': { description: 'Payment initiated', content: { 'application/xml': { schema: { $ref: '#/components/schemas/Payment' } } } },
          '400': { description: 'Invalid request' },
          '422': { description: 'Insufficient funds' },
        },
      },
    },
    '/rpc/getPaymentStatus': {
      post: {
        tags: ['Payments'],
        summary: 'Get payment status',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['paymentId'], properties: { paymentId: { type: 'string' } } },
              example: '<request><paymentId>uuid</paymentId></request>',
            },
          },
        },
        responses: {
          '200': { description: 'Payment details in XML', content: { 'application/xml': { schema: { $ref: '#/components/schemas/Payment' } } } },
          '404': { description: 'Payment not found' },
        },
      },
    },
    '/rpc/getPaymentHistory': {
      post: {
        tags: ['Payments'],
        summary: 'Get payment history for an account',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: {
                type: 'object',
                required: ['accountId'],
                properties: {
                  accountId: { type: 'string' },
                  limit: { type: 'integer', default: 20 },
                  offset: { type: 'integer', default: 0 },
                },
              },
              example: '<request><accountId>uuid</accountId><limit>20</limit><offset>0</offset></request>',
            },
          },
        },
        responses: {
          '200': { description: 'Payment history in XML', content: { 'application/xml': { schema: { type: 'object', properties: { payments: { type: 'array', items: { $ref: '#/components/schemas/Payment' } }, total: { type: 'integer' } } } } } },
        },
      },
    },

    // === CARDS ===
    '/rpc/getCards': {
      post: {
        tags: ['Cards'],
        summary: 'List cards',
        requestBody: {
          required: false,
          content: {
            'application/xml': {
              schema: { type: 'object', properties: { customerId: { type: 'string' }, accountId: { type: 'string' } } },
              example: '<request><customerId>uuid</customerId></request>',
            },
          },
        },
        responses: {
          '200': { description: 'List of cards in XML', content: { 'application/xml': { schema: { type: 'object', properties: { cards: { type: 'array', items: { $ref: '#/components/schemas/Card' } } } } } } },
        },
      },
    },
    '/rpc/getCardById': {
      post: {
        tags: ['Cards'],
        summary: 'Get card details',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['cardId'], properties: { cardId: { type: 'string' } } },
              example: '<request><cardId>uuid</cardId></request>',
            },
          },
        },
        responses: {
          '200': { description: 'Card details in XML', content: { 'application/xml': { schema: { $ref: '#/components/schemas/Card' } } } },
          '404': { description: 'Card not found' },
        },
      },
    },
    '/rpc/blockCard': {
      post: {
        tags: ['Cards'],
        summary: 'Block a card',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['cardId'], properties: { cardId: { type: 'string' } } },
              example: '<request><cardId>uuid</cardId></request>',
            },
          },
        },
        responses: {
          '200': { description: 'Card blocked', content: { 'application/xml': { schema: { $ref: '#/components/schemas/Card' } } } },
          '404': { description: 'Card not found' },
        },
      },
    },
    '/rpc/unblockCard': {
      post: {
        tags: ['Cards'],
        summary: 'Unblock a card',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['cardId'], properties: { cardId: { type: 'string' } } },
              example: '<request><cardId>uuid</cardId></request>',
            },
          },
        },
        responses: {
          '200': { description: 'Card unblocked', content: { 'application/xml': { schema: { $ref: '#/components/schemas/Card' } } } },
          '404': { description: 'Card not found' },
        },
      },
    },

    // === LOANS ===
    '/rpc/getLoans': {
      post: {
        tags: ['Loans'],
        summary: 'List loans for a customer',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['customerId'], properties: { customerId: { type: 'string' } } },
              example: '<request><customerId>uuid</customerId></request>',
            },
          },
        },
        responses: {
          '200': { description: 'List of loans in XML', content: { 'application/xml': { schema: { type: 'object', properties: { loans: { type: 'array', items: { $ref: '#/components/schemas/Loan' } } } } } } },
        },
      },
    },
    '/rpc/getLoanById': {
      post: {
        tags: ['Loans'],
        summary: 'Get loan details',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['loanId'], properties: { loanId: { type: 'string' } } },
              example: '<request><loanId>uuid</loanId></request>',
            },
          },
        },
        responses: {
          '200': { description: 'Loan details in XML', content: { 'application/xml': { schema: { $ref: '#/components/schemas/Loan' } } } },
          '404': { description: 'Loan not found' },
        },
      },
    },
    '/rpc/getLoanSchedule': {
      post: {
        tags: ['Loans'],
        summary: 'Get repayment schedule',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['loanId'], properties: { loanId: { type: 'string' } } },
              example: '<request><loanId>uuid</loanId></request>',
            },
          },
        },
        responses: {
          '200': {
            description: 'Repayment schedule in XML',
            content: {
              'application/xml': {
                schema: { type: 'object', properties: { loanId: { type: 'string' }, schedule: { type: 'array', items: { type: 'object' } } } },
              },
            },
          },
          '404': { description: 'Loan not found' },
        },
      },
    },

    // === CUSTOMER ===
    '/rpc/getCustomerProfile': {
      post: {
        tags: ['Customer'],
        summary: 'Get customer profile',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['customerId'], properties: { customerId: { type: 'string' } } },
              example: '<request><customerId>uuid</customerId></request>',
            },
          },
        },
        responses: {
          '200': { description: 'Customer profile in XML', content: { 'application/xml': { schema: { $ref: '#/components/schemas/Customer' } } } },
          '404': { description: 'Customer not found' },
        },
      },
    },
    '/rpc/updateCustomerProfile': {
      post: {
        tags: ['Customer'],
        summary: 'Update customer contact details',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: {
                type: 'object',
                required: ['customerId'],
                properties: {
                  customerId: { type: 'string' },
                  email: { type: 'string' },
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
              example: '<request><customerId>uuid</customerId><email>new@email.com</email></request>',
            },
          },
        },
        responses: {
          '200': { description: 'Customer updated in XML', content: { 'application/xml': { schema: { $ref: '#/components/schemas/Customer' } } } },
          '404': { description: 'Customer not found' },
        },
      },
    },
    '/rpc/getCustomerKyc': {
      post: {
        tags: ['Customer'],
        summary: 'Get KYC status',
        requestBody: {
          required: true,
          content: {
            'application/xml': {
              schema: { type: 'object', required: ['customerId'], properties: { customerId: { type: 'string' } } },
              example: '<request><customerId>uuid</customerId></request>',
            },
          },
        },
        responses: {
          '200': {
            description: 'KYC status in XML',
            content: {
              'application/xml': {
                schema: { type: 'object', properties: { customerId: { type: 'string' }, kycStatus: { type: 'string' }, verifiedAt: { type: 'string', nullable: true } } },
              },
            },
          },
          '404': { description: 'Customer not found' },
        },
      },
    },
  },
};
