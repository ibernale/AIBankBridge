import { type Router, type Express, type Request, type Response } from 'express';
import { v4 as uuid } from 'uuid';
import { graphql, buildSchema } from 'graphql';
import type pino from 'pino';
import { createBankApp, startBank } from '../../shared/base-bank.js';
import { generateBankData, generateRepaymentSchedule } from '../../shared/data-generator.js';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { pacificLedgerSpec } from './spec.js';

const CONFIG: BankConfig = {
  name: 'PacificLedger',
  port: 3106,
  latencyMin: 40,
  latencyMax: 180,
  failureRate: 0.02,
  rateLimitPerMinute: 120,
};

const VALID_API_KEY = 'pacific-key-2024';

// ─── GraphQL Schema Definition ───────────────────────────────────────────────

const SCHEMA_SDL = `
  type Address {
    street: String!
    city: String!
    postalCode: String!
    country: String!
  }

  type Account {
    id: ID!
    customerId: ID!
    iban: String!
    bban: String!
    currency: String!
    balance: Float!
    availableBalance: Float!
    accountType: String!
    status: String!
    name: String!
    openedDate: String!
  }

  type AccountBalance {
    accountId: ID!
    balance: Float!
    availableBalance: Float!
    currency: String!
    asOf: String!
  }

  type Payment {
    id: ID!
    debitAccountId: ID!
    creditAccountId: ID!
    creditorIban: String!
    creditorName: String!
    amount: Float!
    currency: String!
    reference: String!
    status: String!
    createdAt: String!
    executedAt: String
    failureReason: String
  }

  type Card {
    id: ID!
    accountId: ID!
    customerId: ID!
    cardNumber: String!
    maskedNumber: String!
    cardType: String!
    brand: String!
    expiryDate: String!
    status: String!
    dailyLimit: Float!
    monthlyLimit: Float!
  }

  type Loan {
    id: ID!
    customerId: ID!
    accountId: ID!
    loanType: String!
    principalAmount: Float!
    outstandingAmount: Float!
    interestRate: Float!
    currency: String!
    startDate: String!
    endDate: String!
    status: String!
    monthlyPayment: Float!
  }

  type RepaymentScheduleEntry {
    installmentNumber: Int!
    dueDate: String!
    principal: Float!
    interest: Float!
    totalAmount: Float!
    status: String!
  }

  type LoanSchedule {
    loanId: ID!
    schedule: [RepaymentScheduleEntry!]!
  }

  type Customer {
    id: ID!
    firstName: String!
    lastName: String!
    email: String!
    phone: String!
    dateOfBirth: String!
    address: Address!
    kycStatus: String!
    kycVerifiedAt: String
    createdAt: String!
  }

  type KycStatus {
    customerId: ID!
    kycStatus: String!
    verifiedAt: String
  }

  input PaymentInput {
    debitAccountId: ID!
    creditorIban: String!
    creditorName: String!
    amount: Float!
    currency: String!
    reference: String
  }

  input AddressInput {
    street: String
    city: String
    postalCode: String
    country: String
  }

  input CustomerUpdateInput {
    email: String
    phone: String
    address: AddressInput
  }

  type Query {
    accounts: [Account!]!
    account(id: ID!): Account
    accountBalance(id: ID!): AccountBalance
    payments(accountId: ID!): [Payment!]!
    payment(id: ID!): Payment
    paymentHistory(accountId: ID!): [Payment!]!
    cards(customerId: ID!): [Card!]!
    card(id: ID!): Card
    loans(customerId: ID!): [Loan!]!
    loan(id: ID!): Loan
    loanSchedule(loanId: ID!): LoanSchedule
    customer(id: ID!): Customer
    customerKyc(id: ID!): KycStatus
  }

  type Mutation {
    initiatePayment(input: PaymentInput!): Payment!
    blockCard(id: ID!): Card
    unblockCard(id: ID!): Card
    updateCustomer(id: ID!, input: CustomerUpdateInput!): Customer
  }
`;

const schema = buildSchema(SCHEMA_SDL);

// ─── Resolver Factory ────────────────────────────────────────────────────────

function createRootResolver(data: BankDataSet, logger: pino.Logger) {
  return {
    // ── Queries ──────────────────────────────────────────────────────────

    accounts: () => {
      logger.info({ count: data.accounts.length }, 'GraphQL: accounts');
      return data.accounts;
    },

    account: ({ id }: { id: string }) => {
      const account = data.accounts.find(a => a.id === id);
      if (!account) {
        logger.warn({ id }, 'GraphQL: account not found');
      }
      return account ?? null;
    },

    accountBalance: ({ id }: { id: string }) => {
      const account = data.accounts.find(a => a.id === id);
      if (!account) return null;
      return {
        accountId: account.id,
        balance: account.balance,
        availableBalance: account.availableBalance,
        currency: account.currency,
        asOf: new Date().toISOString(),
      };
    },

    payments: ({ accountId }: { accountId: string }) => {
      const filtered = data.payments.filter(p => p.debitAccountId === accountId);
      logger.info({ accountId, count: filtered.length }, 'GraphQL: payments');
      return filtered;
    },

    payment: ({ id }: { id: string }) => {
      return data.payments.find(p => p.id === id) ?? null;
    },

    paymentHistory: ({ accountId }: { accountId: string }) => {
      const filtered = data.payments.filter(p => p.debitAccountId === accountId);
      logger.info({ accountId, count: filtered.length }, 'GraphQL: paymentHistory');
      return filtered;
    },

    cards: ({ customerId }: { customerId: string }) => {
      const filtered = data.cards.filter(c => c.customerId === customerId);
      logger.info({ customerId, count: filtered.length }, 'GraphQL: cards');
      return filtered;
    },

    card: ({ id }: { id: string }) => {
      return data.cards.find(c => c.id === id) ?? null;
    },

    loans: ({ customerId }: { customerId: string }) => {
      const filtered = data.loans.filter(l => l.customerId === customerId);
      logger.info({ customerId, count: filtered.length }, 'GraphQL: loans');
      return filtered;
    },

    loan: ({ id }: { id: string }) => {
      return data.loans.find(l => l.id === id) ?? null;
    },

    loanSchedule: ({ loanId }: { loanId: string }) => {
      const loan = data.loans.find(l => l.id === loanId);
      if (!loan) return null;
      const schedule = generateRepaymentSchedule(loan);
      return { loanId: loan.id, schedule };
    },

    customer: ({ id }: { id: string }) => {
      return data.customers.find(c => c.id === id) ?? null;
    },

    customerKyc: ({ id }: { id: string }) => {
      const customer = data.customers.find(c => c.id === id);
      if (!customer) return null;
      return {
        customerId: customer.id,
        kycStatus: customer.kycStatus,
        verifiedAt: customer.kycVerifiedAt,
      };
    },

    // ── Mutations ────────────────────────────────────────────────────────

    initiatePayment: ({ input }: { input: {
      debitAccountId: string;
      creditorIban: string;
      creditorName: string;
      amount: number;
      currency: string;
      reference?: string;
    }}) => {
      const debitAccount = data.accounts.find(a => a.id === input.debitAccountId);
      if (!debitAccount) {
        throw new Error('Debit account not found');
      }
      if (debitAccount.availableBalance < input.amount) {
        throw new Error('Insufficient funds');
      }

      const payment = {
        id: uuid(),
        debitAccountId: input.debitAccountId,
        creditAccountId: uuid(),
        creditorIban: input.creditorIban,
        creditorName: input.creditorName,
        amount: input.amount,
        currency: input.currency,
        reference: input.reference ?? '',
        status: 'processing' as const,
        createdAt: new Date().toISOString(),
        executedAt: null,
        failureReason: null,
      };

      data.payments.push(payment);
      debitAccount.availableBalance -= payment.amount;
      logger.info({ paymentId: payment.id, amount: payment.amount }, 'GraphQL: payment initiated');
      return payment;
    },

    blockCard: ({ id }: { id: string }) => {
      const card = data.cards.find(c => c.id === id);
      if (!card) {
        throw new Error('Card not found');
      }
      card.status = 'blocked';
      logger.info({ cardId: card.id }, 'GraphQL: card blocked');
      return card;
    },

    unblockCard: ({ id }: { id: string }) => {
      const card = data.cards.find(c => c.id === id);
      if (!card) {
        throw new Error('Card not found');
      }
      card.status = 'active';
      logger.info({ cardId: card.id }, 'GraphQL: card unblocked');
      return card;
    },

    updateCustomer: ({ id, input }: { id: string; input: {
      email?: string;
      phone?: string;
      address?: { street?: string; city?: string; postalCode?: string; country?: string };
    }}) => {
      const customer = data.customers.find(c => c.id === id);
      if (!customer) {
        throw new Error('Customer not found');
      }
      if (input.email) customer.email = input.email;
      if (input.phone) customer.phone = input.phone;
      if (input.address) {
        customer.address = { ...customer.address, ...input.address };
      }
      logger.info({ customerId: customer.id }, 'GraphQL: customer updated');
      return customer;
    },
  };
}

// ─── API Key Middleware ──────────────────────────────────────────────────────

function apiKeyMiddleware(req: Request, res: Response, next: () => void): void {
  const keyFromQuery = req.query['apiKey'] as string | undefined;
  const keyFromHeader = req.headers['x-api-key'] as string | undefined;
  const apiKey = keyFromQuery ?? keyFromHeader;

  if (apiKey !== VALID_API_KEY) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing or invalid API key. Pass apiKey query parameter or x-api-key header.',
    });
    return;
  }
  next();
}

// ─── Route Setup ─────────────────────────────────────────────────────────────

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  const rootValue = createRootResolver(data, logger);

  // All /graphql requests require valid API key
  router.use('/graphql', apiKeyMiddleware);

  router.post('/graphql', async (req: Request, res: Response) => {
    const { query, variables, operationName } = req.body as {
      query?: string;
      variables?: Record<string, unknown>;
      operationName?: string;
    };

    if (!query) {
      res.status(400).json({
        errors: [{ message: 'Missing required field: query' }],
      });
      return;
    }

    try {
      const result = await graphql({
        schema,
        source: query,
        rootValue,
        variableValues: variables,
        operationName,
      });

      res.json(result);
    } catch (err) {
      logger.error({ err }, 'GraphQL execution error');
      res.status(500).json({
        errors: [{ message: 'Internal server error during GraphQL execution' }],
      });
    }
  });

  // Support GET requests for queries (query in query string)
  router.get('/graphql', async (req: Request, res: Response) => {
    const query = req.query['query'] as string | undefined;
    const variablesRaw = req.query['variables'] as string | undefined;
    const operationName = req.query['operationName'] as string | undefined;

    if (!query) {
      res.status(400).json({
        errors: [{ message: 'Missing required query parameter: query' }],
      });
      return;
    }

    let variables: Record<string, unknown> | undefined;
    if (variablesRaw) {
      try {
        variables = JSON.parse(variablesRaw);
      } catch {
        res.status(400).json({
          errors: [{ message: 'Invalid JSON in variables query parameter' }],
        });
        return;
      }
    }

    try {
      const result = await graphql({
        schema,
        source: query,
        rootValue,
        variableValues: variables,
        operationName,
      });

      res.json(result);
    } catch (err) {
      logger.error({ err }, 'GraphQL execution error');
      res.status(500).json({
        errors: [{ message: 'Internal server error during GraphQL execution' }],
      });
    }
  });
}

// ─── Exports ─────────────────────────────────────────────────────────────────

export function createPacificLedger() {
  const data = generateBankData(1006);
  return createBankApp({
    config: CONFIG,
    data,
    openApiSpec: pacificLedgerSpec,
    setupRoutes,
  });
}

export { CONFIG as pacificLedgerConfig };

// Direct execution
if (process.argv[1]?.includes('pacific-ledger')) {
  const app = createPacificLedger();
  startBank(app, CONFIG);
}
