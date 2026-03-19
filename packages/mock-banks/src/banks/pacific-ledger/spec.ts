export const pacificLedgerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'PacificLedger GraphQL API',
    version: '1.0.0',
    description:
      'PacificLedger — a GraphQL-only banking API. All operations are performed via a single `/graphql` endpoint using queries and mutations. Authentication is via API key passed as a query parameter or header.',
    contact: { name: 'PacificLedger API Team', email: 'api@pacificledger.example' },
  },
  servers: [{ url: 'http://localhost:3106', description: 'Development' }],
  security: [{ apiKey: [] }],
  components: {
    securitySchemes: {
      apiKey: {
        type: 'apiKey',
        in: 'query',
        name: 'apiKey',
        description:
          'API key passed as query parameter `?apiKey=xxx` or as header `x-api-key: xxx`.',
      },
    },
    schemas: {
      GraphQLRequest: {
        type: 'object',
        required: ['query'],
        properties: {
          query: {
            type: 'string',
            description: 'The GraphQL query or mutation string.',
          },
          variables: {
            type: 'object',
            description: 'Optional variables for the GraphQL operation.',
            additionalProperties: true,
          },
          operationName: {
            type: 'string',
            description: 'Optional name of the operation to execute.',
          },
        },
      },
      GraphQLResponse: {
        type: 'object',
        properties: {
          data: {
            type: 'object',
            description: 'The result of the GraphQL execution.',
            nullable: true,
          },
          errors: {
            type: 'array',
            description: 'Errors encountered during execution.',
            items: {
              type: 'object',
              properties: {
                message: { type: 'string' },
                locations: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      line: { type: 'integer' },
                      column: { type: 'integer' },
                    },
                  },
                },
                path: {
                  type: 'array',
                  items: { type: 'string' },
                },
              },
            },
          },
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
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string' },
          message: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/graphql': {
      post: {
        tags: ['GraphQL'],
        summary: 'Execute a GraphQL query or mutation',
        description: `All banking operations are performed through this single endpoint using GraphQL.

**Available Queries:**
- \`accounts\` — List all accounts
- \`account(id: ID!)\` — Get account by ID
- \`accountBalance(id: ID!)\` — Get account balance
- \`payments(accountId: ID!)\` — List payments for an account
- \`payment(id: ID!)\` — Get payment by ID
- \`paymentHistory(accountId: ID!)\` — Get payment history for an account
- \`cards(customerId: ID!)\` — List cards for a customer
- \`card(id: ID!)\` — Get card by ID
- \`loans(customerId: ID!)\` — List loans for a customer
- \`loan(id: ID!)\` — Get loan by ID
- \`loanSchedule(loanId: ID!)\` — Get repayment schedule for a loan
- \`customer(id: ID!)\` — Get customer profile
- \`customerKyc(id: ID!)\` — Get customer KYC status

**Available Mutations:**
- \`initiatePayment(input: PaymentInput!)\` — Initiate a new payment
- \`blockCard(id: ID!)\` — Block a card
- \`unblockCard(id: ID!)\` — Unblock a card
- \`updateCustomer(id: ID!, input: CustomerUpdateInput!)\` — Update customer details`,
        parameters: [
          {
            name: 'apiKey',
            in: 'query',
            required: false,
            description: 'API key for authentication (alternatively use x-api-key header)',
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/GraphQLRequest' },
              examples: {
                listAccounts: {
                  summary: 'List all accounts',
                  value: {
                    query: '{ accounts { id customerId iban currency balance status name } }',
                  },
                },
                getAccount: {
                  summary: 'Get account by ID',
                  value: {
                    query: 'query GetAccount($id: ID!) { account(id: $id) { id iban currency balance availableBalance accountType status name openedDate } }',
                    variables: { id: 'some-account-id' },
                  },
                },
                getBalance: {
                  summary: 'Get account balance',
                  value: {
                    query: 'query GetBalance($id: ID!) { accountBalance(id: $id) { accountId balance availableBalance currency asOf } }',
                    variables: { id: 'some-account-id' },
                  },
                },
                listPayments: {
                  summary: 'List payments for an account',
                  value: {
                    query: 'query ListPayments($accountId: ID!) { payments(accountId: $accountId) { id amount currency status createdAt creditorName } }',
                    variables: { accountId: 'some-account-id' },
                  },
                },
                initiatePayment: {
                  summary: 'Initiate a payment',
                  value: {
                    query: 'mutation InitiatePayment($input: PaymentInput!) { initiatePayment(input: $input) { id status amount currency createdAt } }',
                    variables: {
                      input: {
                        debitAccountId: 'some-account-id',
                        creditorIban: 'DE89370400440532013000',
                        creditorName: 'John Doe',
                        amount: 100.0,
                        currency: 'EUR',
                        reference: 'Invoice 12345',
                      },
                    },
                  },
                },
                blockCard: {
                  summary: 'Block a card',
                  value: {
                    query: 'mutation BlockCard($id: ID!) { blockCard(id: $id) { id status maskedNumber } }',
                    variables: { id: 'some-card-id' },
                  },
                },
                getCustomer: {
                  summary: 'Get customer profile',
                  value: {
                    query: 'query GetCustomer($id: ID!) { customer(id: $id) { id firstName lastName email phone address { street city postalCode country } kycStatus } }',
                    variables: { id: 'some-customer-id' },
                  },
                },
                getLoans: {
                  summary: 'List loans for a customer',
                  value: {
                    query: 'query GetLoans($customerId: ID!) { loans(customerId: $customerId) { id loanType principalAmount outstandingAmount interestRate status monthlyPayment } }',
                    variables: { customerId: 'some-customer-id' },
                  },
                },
                getLoanSchedule: {
                  summary: 'Get loan repayment schedule',
                  value: {
                    query: 'query GetSchedule($loanId: ID!) { loanSchedule(loanId: $loanId) { loanId schedule { installmentNumber dueDate principal interest totalAmount status } } }',
                    variables: { loanId: 'some-loan-id' },
                  },
                },
                updateCustomer: {
                  summary: 'Update customer details',
                  value: {
                    query: 'mutation UpdateCustomer($id: ID!, $input: CustomerUpdateInput!) { updateCustomer(id: $id, input: $input) { id email phone address { street city postalCode country } } }',
                    variables: {
                      id: 'some-customer-id',
                      input: {
                        email: 'newemail@example.com',
                        phone: '+1234567890',
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'GraphQL response (may contain data, errors, or both)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/GraphQLResponse' },
              },
            },
          },
          '401': {
            description: 'Unauthorized — missing or invalid API key',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Error' },
              },
            },
          },
        },
      },
    },
  },
};
