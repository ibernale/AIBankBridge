import { type Router, type Express, type Request, type Response, type NextFunction } from 'express';
import { v4 as uuid } from 'uuid';
import type pino from 'pino';
import { createBankApp, startBank } from '../../shared/base-bank.js';
import { generateBankData, generateRepaymentSchedule } from '../../shared/data-generator.js';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { mediterraneoBankSpec } from './spec.js';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const CONFIG: BankConfig = {
  name: 'MediterraneoBank',
  port: 3102,
  latencyMin: 60,
  latencyMax: 200,
  failureRate: 0.02,
  rateLimitPerMinute: 100,
};

// ---------------------------------------------------------------------------
// Auth – API Key via X-API-Key header
// ---------------------------------------------------------------------------

const VALID_API_KEY = 'med-api-key-2024-secure';

function apiKeyMiddleware(req: Request, res: Response, next: NextFunction): void {
  const key = req.headers['x-api-key'] as string | undefined;
  if (!key) {
    res.status(401).json(wrapError(401, 'UNAUTHORIZED', 'Missing X-API-Key header'));
    return;
  }
  if (key !== VALID_API_KEY) {
    res.status(401).json(wrapError(401, 'INVALID_API_KEY', 'The provided API key is invalid'));
    return;
  }
  next();
}

// ---------------------------------------------------------------------------
// Verbose response helpers
// ---------------------------------------------------------------------------

function wrapResult(result: unknown): object {
  return {
    result,
    metadata: {
      timestamp: new Date().toISOString(),
      requestId: uuid(),
    },
  };
}

function wrapError(statusCode: number, errorCode: string, errorMessage: string): object {
  return {
    result: {
      errorCode,
      errorMessage,
      statusCode,
    },
    metadata: {
      timestamp: new Date().toISOString(),
      requestId: uuid(),
    },
  };
}

// ---------------------------------------------------------------------------
// Cents conversion helpers
// ---------------------------------------------------------------------------

/** Convert a decimal amount (e.g. 100.50) to integer cents (10050). */
function toCents(amount: number): number {
  return Math.round(amount * 100);
}

// ---------------------------------------------------------------------------
// Data mappers – convert internal types to verbose, cents-based responses
// ---------------------------------------------------------------------------

function mapAccount(a: BankDataSet['accounts'][number]) {
  return {
    accountId: a.id,
    customerId: a.customerId,
    iban: a.iban,
    // No bban exposed – IBAN only
    currency: a.currency,
    balanceCents: toCents(a.balance),
    availableBalanceCents: toCents(a.availableBalance),
    accountType: a.accountType,
    accountStatus: a.status,
    accountName: a.name,
    openedDate: a.openedDate,
  };
}

function mapPayment(p: BankDataSet['payments'][number]) {
  return {
    paymentId: p.id,
    debitAccountId: p.debitAccountId,
    creditAccountId: p.creditAccountId,
    creditorIban: p.creditorIban,
    creditorName: p.creditorName,
    amountCents: toCents(p.amount),
    currency: p.currency,
    paymentReference: p.reference,
    paymentStatus: p.status,
    createdAt: p.createdAt,
    executedAt: p.executedAt,
    failureReason: p.failureReason,
  };
}

function mapCard(c: BankDataSet['cards'][number]) {
  return {
    cardId: c.id,
    accountId: c.accountId,
    customerId: c.customerId,
    maskedCardNumber: c.maskedNumber,
    cardType: c.cardType,
    cardBrand: c.brand,
    expiryDate: c.expiryDate,
    cardStatus: c.status,
    dailyLimitCents: toCents(c.dailyLimit),
    monthlyLimitCents: toCents(c.monthlyLimit),
  };
}

function mapLoan(l: BankDataSet['loans'][number]) {
  return {
    loanId: l.id,
    customerId: l.customerId,
    accountId: l.accountId,
    loanType: l.loanType,
    principalAmountCents: toCents(l.principalAmount),
    outstandingAmountCents: toCents(l.outstandingAmount),
    interestRate: l.interestRate,
    currency: l.currency,
    startDate: l.startDate,
    endDate: l.endDate,
    loanStatus: l.status,
    monthlyPaymentCents: toCents(l.monthlyPayment),
  };
}

function mapCustomer(c: BankDataSet['customers'][number]) {
  return {
    customerId: c.id,
    firstName: c.firstName,
    lastName: c.lastName,
    emailAddress: c.email,
    phoneNumber: c.phone,
    dateOfBirth: c.dateOfBirth,
    residentialAddress: {
      streetAddress: c.address.street,
      city: c.address.city,
      postalCode: c.address.postalCode,
      countryCode: c.address.country,
    },
    kycStatus: c.kycStatus,
    kycVerifiedAt: c.kycVerifiedAt,
    customerSince: c.createdAt,
  };
}

function mapScheduleEntry(e: { installmentNumber: number; dueDate: string; principal: number; interest: number; totalAmount: number; status: string }) {
  return {
    installmentNumber: e.installmentNumber,
    dueDate: e.dueDate,
    principalCents: toCents(e.principal),
    interestCents: toCents(e.interest),
    totalAmountCents: toCents(e.totalAmount),
    installmentStatus: e.status,
  };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  // All /api routes require API key
  router.use('/api', apiKeyMiddleware);

  // ======================== ACCOUNTS ========================

  router.get('/api/v1/accounts', (req: Request, res: Response) => {
    const { customerId, accountStatus } = req.query;
    const limit = parseInt(req.query['limit'] as string) || 20;
    const offset = parseInt(req.query['offset'] as string) || 0;

    let filtered = data.accounts;
    if (customerId) filtered = filtered.filter(a => a.customerId === customerId);
    if (accountStatus) filtered = filtered.filter(a => a.status === accountStatus);

    const page = filtered.slice(offset, offset + limit);
    logger.info({ count: page.length, total: filtered.length }, 'List accounts');

    res.json(wrapResult({
      accounts: page.map(mapAccount),
      totalCount: filtered.length,
      limit,
      offset,
    }));
  });

  router.get('/api/v1/accounts/:accountId', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['accountId']);
    if (!account) {
      res.status(404).json(wrapError(404, 'ACCOUNT_NOT_FOUND', 'No account found with the given identifier'));
      return;
    }
    res.json(wrapResult(mapAccount(account)));
  });

  router.get('/api/v1/accounts/:accountId/balance', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['accountId']);
    if (!account) {
      res.status(404).json(wrapError(404, 'ACCOUNT_NOT_FOUND', 'No account found with the given identifier'));
      return;
    }
    res.json(wrapResult({
      accountId: account.id,
      balanceCents: toCents(account.balance),
      availableBalanceCents: toCents(account.availableBalance),
      currency: account.currency,
      balanceAsOf: new Date().toISOString(),
    }));
  });

  // ======================== PAYMENTS ========================

  router.post('/api/v1/payments', (req: Request, res: Response) => {
    const { debitAccountId, creditorIban, creditorName, amountCents, currency, paymentReference } = req.body as Record<string, unknown>;

    if (!debitAccountId || !creditorIban || !creditorName || !amountCents || !currency) {
      res.status(400).json(wrapError(400, 'MISSING_REQUIRED_FIELDS', 'Fields debitAccountId, creditorIban, creditorName, amountCents, and currency are required'));
      return;
    }

    if (typeof amountCents !== 'number' || !Number.isInteger(amountCents) || (amountCents as number) <= 0) {
      res.status(400).json(wrapError(400, 'INVALID_AMOUNT', 'amountCents must be a positive integer'));
      return;
    }

    // Validate IBAN format (basic check)
    if (typeof creditorIban !== 'string' || !/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(creditorIban as string)) {
      res.status(400).json(wrapError(400, 'INVALID_IBAN', 'creditorIban must be a valid IBAN'));
      return;
    }

    const debitAccount = data.accounts.find(a => a.id === debitAccountId);
    if (!debitAccount) {
      res.status(404).json(wrapError(404, 'DEBIT_ACCOUNT_NOT_FOUND', 'The specified debit account does not exist'));
      return;
    }

    // Convert incoming cents to decimal for internal balance comparison
    const amountDecimal = (amountCents as number) / 100;
    if (debitAccount.availableBalance < amountDecimal) {
      res.status(422).json(wrapError(422, 'INSUFFICIENT_FUNDS', 'The debit account does not have sufficient available balance'));
      return;
    }

    const payment = {
      id: uuid(),
      debitAccountId: debitAccountId as string,
      creditAccountId: uuid(),
      creditorIban: creditorIban as string,
      creditorName: creditorName as string,
      amount: amountDecimal,
      currency: currency as string,
      reference: (paymentReference as string) ?? '',
      status: 'processing' as const,
      createdAt: new Date().toISOString(),
      executedAt: null,
      failureReason: null,
    };

    data.payments.push(payment);
    debitAccount.availableBalance -= amountDecimal;

    logger.info({ paymentId: payment.id, amountCents }, 'Payment initiated');
    res.status(201).json(wrapResult(mapPayment(payment)));
  });

  // Register /history before /:paymentId to avoid route collision
  router.get('/api/v1/payments/history', (req: Request, res: Response) => {
    const { accountId } = req.query;
    const limit = parseInt(req.query['limit'] as string) || 20;
    const offset = parseInt(req.query['offset'] as string) || 0;

    if (!accountId) {
      res.status(400).json(wrapError(400, 'MISSING_ACCOUNT_ID', 'Query parameter accountId is required'));
      return;
    }

    const filtered = data.payments.filter(p => p.debitAccountId === accountId);
    const page = filtered.slice(offset, offset + limit);

    res.json(wrapResult({
      payments: page.map(mapPayment),
      totalCount: filtered.length,
    }));
  });

  router.get('/api/v1/payments/:paymentId', (req: Request, res: Response) => {
    const payment = data.payments.find(p => p.id === req.params['paymentId']);
    if (!payment) {
      res.status(404).json(wrapError(404, 'PAYMENT_NOT_FOUND', 'No payment found with the given identifier'));
      return;
    }
    res.json(wrapResult(mapPayment(payment)));
  });

  // ======================== CARDS ========================

  router.get('/api/v1/cards', (req: Request, res: Response) => {
    const { customerId, accountId } = req.query;
    let filtered = data.cards;
    if (customerId) filtered = filtered.filter(c => c.customerId === customerId);
    if (accountId) filtered = filtered.filter(c => c.accountId === accountId);

    res.json(wrapResult({
      cards: filtered.map(mapCard),
      totalCount: filtered.length,
    }));
  });

  router.get('/api/v1/cards/:cardId', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json(wrapError(404, 'CARD_NOT_FOUND', 'No card found with the given identifier'));
      return;
    }
    res.json(wrapResult(mapCard(card)));
  });

  router.post('/api/v1/cards/:cardId/block', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json(wrapError(404, 'CARD_NOT_FOUND', 'No card found with the given identifier'));
      return;
    }
    if (card.status === 'blocked') {
      res.status(409).json(wrapError(409, 'CARD_ALREADY_BLOCKED', 'The card is already blocked'));
      return;
    }
    card.status = 'blocked';
    logger.info({ cardId: card.id }, 'Card blocked');
    res.json(wrapResult(mapCard(card)));
  });

  router.post('/api/v1/cards/:cardId/unblock', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json(wrapError(404, 'CARD_NOT_FOUND', 'No card found with the given identifier'));
      return;
    }
    if (card.status === 'active') {
      res.status(409).json(wrapError(409, 'CARD_ALREADY_ACTIVE', 'The card is already active'));
      return;
    }
    card.status = 'active';
    logger.info({ cardId: card.id }, 'Card unblocked');
    res.json(wrapResult(mapCard(card)));
  });

  // ======================== LOANS ========================

  router.get('/api/v1/loans', (req: Request, res: Response) => {
    const { customerId } = req.query;
    if (!customerId) {
      res.status(400).json(wrapError(400, 'MISSING_CUSTOMER_ID', 'Query parameter customerId is required'));
      return;
    }
    const filtered = data.loans.filter(l => l.customerId === customerId);
    res.json(wrapResult({
      loans: filtered.map(mapLoan),
      totalCount: filtered.length,
    }));
  });

  router.get('/api/v1/loans/:loanId', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loanId']);
    if (!loan) {
      res.status(404).json(wrapError(404, 'LOAN_NOT_FOUND', 'No loan found with the given identifier'));
      return;
    }
    res.json(wrapResult(mapLoan(loan)));
  });

  router.get('/api/v1/loans/:loanId/repayment-schedule', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loanId']);
    if (!loan) {
      res.status(404).json(wrapError(404, 'LOAN_NOT_FOUND', 'No loan found with the given identifier'));
      return;
    }
    const schedule = generateRepaymentSchedule(loan);
    res.json(wrapResult({
      loanId: loan.id,
      repaymentSchedule: schedule.map(mapScheduleEntry),
    }));
  });

  // ======================== CUSTOMER ========================

  router.get('/api/v1/customers/:customerId', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json(wrapError(404, 'CUSTOMER_NOT_FOUND', 'No customer found with the given identifier'));
      return;
    }
    res.json(wrapResult(mapCustomer(customer)));
  });

  router.patch('/api/v1/customers/:customerId', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json(wrapError(404, 'CUSTOMER_NOT_FOUND', 'No customer found with the given identifier'));
      return;
    }

    const updates = req.body as Record<string, unknown>;
    if (updates['emailAddress']) customer.email = updates['emailAddress'] as string;
    if (updates['phoneNumber']) customer.phone = updates['phoneNumber'] as string;
    if (updates['residentialAddress']) {
      const addr = updates['residentialAddress'] as Record<string, string>;
      if (addr['streetAddress']) customer.address.street = addr['streetAddress'];
      if (addr['city']) customer.address.city = addr['city'];
      if (addr['postalCode']) customer.address.postalCode = addr['postalCode'];
      if (addr['countryCode']) customer.address.country = addr['countryCode'];
    }

    logger.info({ customerId: customer.id }, 'Customer contact details updated');
    res.json(wrapResult(mapCustomer(customer)));
  });

  router.get('/api/v1/customers/:customerId/kyc-status', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json(wrapError(404, 'CUSTOMER_NOT_FOUND', 'No customer found with the given identifier'));
      return;
    }
    res.json(wrapResult({
      customerId: customer.id,
      kycStatus: customer.kycStatus,
      kycVerifiedAt: customer.kycVerifiedAt,
      lastCheckedAt: new Date().toISOString(),
    }));
  });
}

// ---------------------------------------------------------------------------
// Factory & export
// ---------------------------------------------------------------------------

export function createMediterraneoBank() {
  const data = generateBankData(1002);
  return createBankApp({
    config: CONFIG,
    data,
    openApiSpec: mediterraneoBankSpec,
    setupRoutes,
  });
}

export { CONFIG as mediterraneoBankConfig };

// Direct execution
if (process.argv[1]?.includes('mediterraneo-bank')) {
  const app = createMediterraneoBank();
  startBank(app, CONFIG);
}
