export const urbanCreditSpec = {
  openapi: '3.0.3',
  info: {
    title: 'UrbanCredit Legacy API',
    version: '1.0.0',
    description:
      'UrbanCredit — a legacy REST banking API. Uses Basic Auth, DD/MM/YYYY date format, and European-style amount strings (period for thousands, comma for decimals, e.g. "1.234,56").',
    contact: { name: 'UrbanCredit IT Dept', email: 'api@urbancredit.example' },
  },
  servers: [{ url: 'http://localhost:3107', description: 'Development' }],
  security: [{ basicAuth: [] }],
  components: {
    securitySchemes: {
      basicAuth: {
        type: 'http',
        scheme: 'basic',
        description: 'HTTP Basic Authentication. Credentials: urban-user / urban-pass-2024',
      },
    },
    schemas: {
      Account: {
        type: 'object',
        properties: {
          acc_no: { type: 'string', format: 'uuid', description: 'Account identifier' },
          cust_ref: { type: 'string', format: 'uuid', description: 'Customer reference' },
          iban: { type: 'string' },
          bban: { type: 'string' },
          ccy: { type: 'string', description: 'Currency code' },
          bal: { type: 'string', description: 'Balance in European format (e.g. "1.234,56")' },
          avail_bal: { type: 'string', description: 'Available balance in European format' },
          acc_type: { type: 'string', enum: ['checking', 'savings', 'business'] },
          acc_status: { type: 'string', enum: ['active', 'frozen', 'closed'] },
          acc_name: { type: 'string' },
          opened_dt: { type: 'string', description: 'Date in DD/MM/YYYY format' },
        },
      },
      BalanceResponse: {
        type: 'object',
        properties: {
          acc_no: { type: 'string', format: 'uuid' },
          bal: { type: 'string', description: 'Balance in European format' },
          avail_bal: { type: 'string', description: 'Available balance in European format' },
          ccy: { type: 'string' },
          as_of: { type: 'string', description: 'Timestamp in DD/MM/YYYY format' },
        },
      },
      Payment: {
        type: 'object',
        properties: {
          pay_ref: { type: 'string', format: 'uuid', description: 'Payment reference' },
          dbt_acc: { type: 'string', format: 'uuid', description: 'Debit account number' },
          crd_acc: { type: 'string', format: 'uuid' },
          crd_iban: { type: 'string' },
          crd_name: { type: 'string', description: 'Creditor name' },
          amt: { type: 'string', description: 'Amount in European format' },
          ccy: { type: 'string' },
          remit_info: { type: 'string', description: 'Remittance information / reference' },
          pay_status: { type: 'string', enum: ['pending', 'processing', 'completed', 'failed', 'requires_confirmation'] },
          created_dt: { type: 'string', description: 'Date in DD/MM/YYYY format' },
          exec_dt: { type: 'string', nullable: true, description: 'Execution date in DD/MM/YYYY format' },
          fail_reason: { type: 'string', nullable: true },
        },
      },
      PaymentRequest: {
        type: 'object',
        required: ['dbt_acc', 'crd_iban', 'crd_name', 'amt', 'ccy'],
        properties: {
          dbt_acc: { type: 'string', format: 'uuid', description: 'Debit account number' },
          crd_iban: { type: 'string' },
          crd_name: { type: 'string' },
          amt: { type: 'string', description: 'Amount in European format (e.g. "1.234,56")' },
          ccy: { type: 'string' },
          remit_info: { type: 'string' },
        },
      },
      Card: {
        type: 'object',
        properties: {
          card_ref: { type: 'string', format: 'uuid' },
          acc_no: { type: 'string', format: 'uuid' },
          cust_ref: { type: 'string', format: 'uuid' },
          card_no: { type: 'string' },
          masked_no: { type: 'string' },
          card_type: { type: 'string', enum: ['debit', 'credit'] },
          card_brand: { type: 'string', enum: ['visa', 'mastercard'] },
          expiry_dt: { type: 'string', description: 'Expiry in MM/YYYY format' },
          card_status: { type: 'string', enum: ['active', 'blocked', 'expired'] },
          daily_lmt: { type: 'string', description: 'Daily limit in European format' },
          monthly_lmt: { type: 'string', description: 'Monthly limit in European format' },
        },
      },
      Loan: {
        type: 'object',
        properties: {
          loan_ref: { type: 'string', format: 'uuid' },
          cust_ref: { type: 'string', format: 'uuid' },
          acc_no: { type: 'string', format: 'uuid' },
          loan_type: { type: 'string', enum: ['personal', 'mortgage', 'business', 'auto'] },
          principal_amt: { type: 'string', description: 'Principal in European format' },
          outstanding_amt: { type: 'string', description: 'Outstanding in European format' },
          int_rate: { type: 'number' },
          ccy: { type: 'string' },
          start_dt: { type: 'string', description: 'DD/MM/YYYY' },
          end_dt: { type: 'string', description: 'DD/MM/YYYY' },
          loan_status: { type: 'string', enum: ['active', 'paid_off', 'defaulted'] },
          mthly_pay: { type: 'string', description: 'Monthly payment in European format' },
        },
      },
      RepaymentEntry: {
        type: 'object',
        properties: {
          instalment_no: { type: 'integer' },
          due_dt: { type: 'string', description: 'DD/MM/YYYY' },
          principal_amt: { type: 'string' },
          interest_amt: { type: 'string' },
          total_amt: { type: 'string' },
          instalment_status: { type: 'string', enum: ['paid', 'pending', 'overdue'] },
        },
      },
      Customer: {
        type: 'object',
        properties: {
          cust_ref: { type: 'string', format: 'uuid' },
          first_nm: { type: 'string' },
          last_nm: { type: 'string' },
          email_addr: { type: 'string' },
          phone_no: { type: 'string' },
          birth_dt: { type: 'string', description: 'DD/MM/YYYY' },
          addr: {
            type: 'object',
            properties: {
              street: { type: 'string' },
              city: { type: 'string' },
              post_code: { type: 'string' },
              country_cd: { type: 'string' },
            },
          },
          kyc_status: { type: 'string', enum: ['verified', 'pending', 'rejected'] },
          kyc_verified_dt: { type: 'string', nullable: true, description: 'DD/MM/YYYY' },
          created_dt: { type: 'string', description: 'DD/MM/YYYY' },
        },
      },
      KycResponse: {
        type: 'object',
        properties: {
          cust_ref: { type: 'string', format: 'uuid' },
          kyc_status: { type: 'string', enum: ['verified', 'pending', 'rejected'] },
          verified_dt: { type: 'string', nullable: true, description: 'DD/MM/YYYY' },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          err_code: { type: 'string' },
          err_msg: { type: 'string' },
        },
      },
      PaginatedResponse: {
        type: 'object',
        properties: {
          records: { type: 'array', items: {} },
          total_count: { type: 'integer' },
          limit: { type: 'integer' },
          offset: { type: 'integer' },
        },
      },
    },
  },
  paths: {
    '/api/v1/accounts': {
      get: {
        summary: 'List accounts',
        operationId: 'listAccounts',
        tags: ['Accounts'],
        parameters: [
          { name: 'cust_ref', in: 'query', schema: { type: 'string' }, description: 'Filter by customer reference' },
          { name: 'acc_status', in: 'query', schema: { type: 'string' }, description: 'Filter by account status' },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': {
            description: 'Paginated list of accounts',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PaginatedResponse' } } },
          },
          '401': { description: 'Unauthorized', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        },
      },
    },
    '/api/v1/accounts/{acc_no}': {
      get: {
        summary: 'Get account details',
        operationId: 'getAccount',
        tags: ['Accounts'],
        parameters: [{ name: 'acc_no', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Account details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Account' } } } },
          '404': { description: 'Not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        },
      },
    },
    '/api/v1/accounts/{acc_no}/balance': {
      get: {
        summary: 'Get account balance',
        operationId: 'getAccountBalance',
        tags: ['Accounts'],
        parameters: [{ name: 'acc_no', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Balance info', content: { 'application/json': { schema: { $ref: '#/components/schemas/BalanceResponse' } } } },
          '404': { description: 'Not found' },
        },
      },
    },
    '/api/v1/payments': {
      post: {
        summary: 'Initiate a payment',
        operationId: 'initiatePayment',
        tags: ['Payments'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentRequest' } } },
        },
        responses: {
          '201': { description: 'Payment initiated', content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } } },
          '400': { description: 'Bad request' },
          '422': { description: 'Insufficient funds' },
        },
      },
    },
    '/api/v1/payments/{pay_ref}': {
      get: {
        summary: 'Get payment status',
        operationId: 'getPayment',
        tags: ['Payments'],
        parameters: [{ name: 'pay_ref', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Payment details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } } },
          '404': { description: 'Not found' },
        },
      },
    },
    '/api/v1/payments/history': {
      get: {
        summary: 'Get payment history for an account',
        operationId: 'getPaymentHistory',
        tags: ['Payments'],
        parameters: [
          { name: 'acc_no', in: 'query', required: true, schema: { type: 'string' }, description: 'Account number' },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': { description: 'Payment history', content: { 'application/json': { schema: { $ref: '#/components/schemas/PaginatedResponse' } } } },
          '400': { description: 'Missing acc_no' },
        },
      },
    },
    '/api/v1/cards': {
      get: {
        summary: 'List cards',
        operationId: 'listCards',
        tags: ['Cards'],
        parameters: [
          { name: 'cust_ref', in: 'query', schema: { type: 'string' } },
          { name: 'acc_no', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'List of cards', content: { 'application/json': { schema: { type: 'object', properties: { records: { type: 'array', items: { $ref: '#/components/schemas/Card' } } } } } } },
        },
      },
    },
    '/api/v1/cards/{card_ref}': {
      get: {
        summary: 'Get card details',
        operationId: 'getCard',
        tags: ['Cards'],
        parameters: [{ name: 'card_ref', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Card details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } } },
          '404': { description: 'Not found' },
        },
      },
    },
    '/api/v1/cards/{card_ref}/block': {
      post: {
        summary: 'Block a card',
        operationId: 'blockCard',
        tags: ['Cards'],
        parameters: [{ name: 'card_ref', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Card blocked', content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } } },
          '404': { description: 'Not found' },
        },
      },
    },
    '/api/v1/cards/{card_ref}/unblock': {
      post: {
        summary: 'Unblock a card',
        operationId: 'unblockCard',
        tags: ['Cards'],
        parameters: [{ name: 'card_ref', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Card unblocked', content: { 'application/json': { schema: { $ref: '#/components/schemas/Card' } } } },
          '404': { description: 'Not found' },
        },
      },
    },
    '/api/v1/loans': {
      get: {
        summary: 'List loans',
        operationId: 'listLoans',
        tags: ['Loans'],
        parameters: [{ name: 'cust_ref', in: 'query', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'List of loans', content: { 'application/json': { schema: { type: 'object', properties: { records: { type: 'array', items: { $ref: '#/components/schemas/Loan' } } } } } } },
          '400': { description: 'Missing cust_ref' },
        },
      },
    },
    '/api/v1/loans/{loan_ref}': {
      get: {
        summary: 'Get loan details',
        operationId: 'getLoan',
        tags: ['Loans'],
        parameters: [{ name: 'loan_ref', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Loan details', content: { 'application/json': { schema: { $ref: '#/components/schemas/Loan' } } } },
          '404': { description: 'Not found' },
        },
      },
    },
    '/api/v1/loans/{loan_ref}/schedule': {
      get: {
        summary: 'Get loan repayment schedule',
        operationId: 'getLoanSchedule',
        tags: ['Loans'],
        parameters: [{ name: 'loan_ref', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Repayment schedule',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    loan_ref: { type: 'string' },
                    schedule: { type: 'array', items: { $ref: '#/components/schemas/RepaymentEntry' } },
                  },
                },
              },
            },
          },
          '404': { description: 'Not found' },
        },
      },
    },
    '/api/v1/customers/{cust_ref}': {
      get: {
        summary: 'Get customer profile',
        operationId: 'getCustomer',
        tags: ['Customer'],
        parameters: [{ name: 'cust_ref', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Customer profile', content: { 'application/json': { schema: { $ref: '#/components/schemas/Customer' } } } },
          '404': { description: 'Not found' },
        },
      },
      patch: {
        summary: 'Update customer profile',
        operationId: 'updateCustomer',
        tags: ['Customer'],
        parameters: [{ name: 'cust_ref', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  email_addr: { type: 'string' },
                  phone_no: { type: 'string' },
                  addr: {
                    type: 'object',
                    properties: {
                      street: { type: 'string' },
                      city: { type: 'string' },
                      post_code: { type: 'string' },
                      country_cd: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Updated customer', content: { 'application/json': { schema: { $ref: '#/components/schemas/Customer' } } } },
          '404': { description: 'Not found' },
        },
      },
    },
    '/api/v1/customers/{cust_ref}/kyc': {
      get: {
        summary: 'Get customer KYC status',
        operationId: 'getCustomerKyc',
        tags: ['Customer'],
        parameters: [{ name: 'cust_ref', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'KYC status', content: { 'application/json': { schema: { $ref: '#/components/schemas/KycResponse' } } } },
          '404': { description: 'Not found' },
        },
      },
    },
  },
};
