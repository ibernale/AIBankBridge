import { type Router, type Express, type Request, type Response } from 'express';
import { v4 as uuid } from 'uuid';
import type pino from 'pino';
import { createBankApp, startBank } from '../../shared/base-bank.js';
import { generateBankData, generateRepaymentSchedule } from '../../shared/data-generator.js';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { urbanCreditSpec } from './spec.js';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const CONFIG: BankConfig = {
  name: 'UrbanCredit',
  port: 3107,
  latencyMin: 80,
  latencyMax: 250,
  failureRate: 0.03,
  rateLimitPerMinute: 80,
};

// ---------------------------------------------------------------------------
// Basic Auth
// ---------------------------------------------------------------------------

const VALID_USERNAME = 'urban-user';
const VALID_PASSWORD = 'urban-pass-2024';

function basicAuthMiddleware(req: Request, res: Response, next: () => void): void {
  const auth = req.headers['authorization'];
  if (!auth?.startsWith('Basic ')) {
    res.status(401).json({ err_code: 'UNAUTHORIZED', err_msg: 'Missing or invalid Basic Auth header' });
    return;
  }

  const decoded = Buffer.from(auth.slice(6), 'base64').toString('utf-8');
  const [username, password] = decoded.split(':');

  if (username !== VALID_USERNAME || password !== VALID_PASSWORD) {
    res.status(401).json({ err_code: 'UNAUTHORIZED', err_msg: 'Invalid credentials' });
    return;
  }

  next();
}

// ---------------------------------------------------------------------------
// Helper functions — European format quirks
// ---------------------------------------------------------------------------

/**
 * Format a number as a European-style amount string.
 * 1234.56  -> "1.234,56"
 * 50000    -> "50.000,00"
 * 0.5      -> "0,50"
 */
function formatEuropeanAmount(num: number): string {
  const fixed = num.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  // Add period as thousands separator
  const withSeparators = intPart!.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${withSeparators},${decPart}`;
}

/**
 * Parse a European-style amount string back to a number.
 * "1.234,56" -> 1234.56
 */
function parseEuropeanAmount(str: string): number {
  // Remove thousands separator (period), replace decimal comma with period
  const normalized = str.replace(/\./g, '').replace(',', '.');
  return parseFloat(normalized);
}

/**
 * Format an ISO date string (or full ISO datetime) as DD/MM/YYYY.
 * "2024-01-15"              -> "15/01/2024"
 * "2024-01-15T10:30:00.000Z" -> "15/01/2024"
 */
function formatDDMMYYYY(isoDate: string): string {
  const dateStr = isoDate.split('T')[0]!;
  const [year, month, day] = dateStr.split('-');
  return `${day}/${month}/${year}`;
}

// ---------------------------------------------------------------------------
// Data transformation helpers — map internal types to legacy field names
// ---------------------------------------------------------------------------

function mapAccount(a: BankDataSet['accounts'][number]) {
  return {
    acc_no: a.id,
    cust_ref: a.customerId,
    iban: a.iban,
    bban: a.bban,
    ccy: a.currency,
    bal: formatEuropeanAmount(a.balance),
    avail_bal: formatEuropeanAmount(a.availableBalance),
    acc_type: a.accountType,
    acc_status: a.status,
    acc_name: a.name,
    opened_dt: formatDDMMYYYY(a.openedDate),
  };
}

function mapPayment(p: BankDataSet['payments'][number]) {
  return {
    pay_ref: p.id,
    dbt_acc: p.debitAccountId,
    crd_acc: p.creditAccountId,
    crd_iban: p.creditorIban,
    crd_name: p.creditorName,
    amt: formatEuropeanAmount(p.amount),
    ccy: p.currency,
    remit_info: p.reference,
    pay_status: p.status,
    created_dt: formatDDMMYYYY(p.createdAt),
    exec_dt: p.executedAt ? formatDDMMYYYY(p.executedAt) : null,
    fail_reason: p.failureReason,
  };
}

function mapCard(c: BankDataSet['cards'][number]) {
  return {
    card_ref: c.id,
    acc_no: c.accountId,
    cust_ref: c.customerId,
    card_no: c.cardNumber,
    masked_no: c.maskedNumber,
    card_type: c.cardType,
    card_brand: c.brand,
    expiry_dt: c.expiryDate,
    card_status: c.status,
    daily_lmt: formatEuropeanAmount(c.dailyLimit),
    monthly_lmt: formatEuropeanAmount(c.monthlyLimit),
  };
}

function mapLoan(l: BankDataSet['loans'][number]) {
  return {
    loan_ref: l.id,
    cust_ref: l.customerId,
    acc_no: l.accountId,
    loan_type: l.loanType,
    principal_amt: formatEuropeanAmount(l.principalAmount),
    outstanding_amt: formatEuropeanAmount(l.outstandingAmount),
    int_rate: l.interestRate,
    ccy: l.currency,
    start_dt: formatDDMMYYYY(l.startDate),
    end_dt: formatDDMMYYYY(l.endDate),
    loan_status: l.status,
    mthly_pay: formatEuropeanAmount(l.monthlyPayment),
  };
}

function mapCustomer(c: BankDataSet['customers'][number]) {
  return {
    cust_ref: c.id,
    first_nm: c.firstName,
    last_nm: c.lastName,
    email_addr: c.email,
    phone_no: c.phone,
    birth_dt: formatDDMMYYYY(c.dateOfBirth),
    addr: {
      street: c.address.street,
      city: c.address.city,
      post_code: c.address.postalCode,
      country_cd: c.address.country,
    },
    kyc_status: c.kycStatus,
    kyc_verified_dt: c.kycVerifiedAt ? formatDDMMYYYY(c.kycVerifiedAt) : null,
    created_dt: formatDDMMYYYY(c.createdAt),
  };
}

function mapRepaymentEntry(e: ReturnType<typeof generateRepaymentSchedule>[number]) {
  return {
    instalment_no: e.installmentNumber,
    due_dt: formatDDMMYYYY(e.dueDate),
    principal_amt: formatEuropeanAmount(e.principal),
    interest_amt: formatEuropeanAmount(e.interest),
    total_amt: formatEuropeanAmount(e.totalAmount),
    instalment_status: e.status,
  };
}

// ---------------------------------------------------------------------------
// Auth setup (applied before routes in base-bank)
// ---------------------------------------------------------------------------

function setupAuth(_app: Express, _logger: pino.Logger): void {
  // No separate auth endpoint needed for Basic Auth — middleware is applied
  // directly on the API router below.
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  // All /api routes require Basic Auth
  router.use('/api', basicAuthMiddleware);

  // ========================= ACCOUNTS =========================

  router.get('/api/v1/accounts', (req: Request, res: Response) => {
    const { cust_ref, acc_status } = req.query;
    const limit = parseInt(req.query['limit'] as string) || 20;
    const offset = parseInt(req.query['offset'] as string) || 0;

    let filtered = data.accounts;
    if (cust_ref) filtered = filtered.filter(a => a.customerId === cust_ref);
    if (acc_status) filtered = filtered.filter(a => a.status === acc_status);

    const page = filtered.slice(offset, offset + limit);
    logger.info({ count: page.length, total: filtered.length }, 'List accounts');
    res.json({
      records: page.map(mapAccount),
      total_count: filtered.length,
      limit,
      offset,
    });
  });

  router.get('/api/v1/accounts/:acc_no', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['acc_no']);
    if (!account) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Account not found' });
      return;
    }
    res.json(mapAccount(account));
  });

  router.get('/api/v1/accounts/:acc_no/balance', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['acc_no']);
    if (!account) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Account not found' });
      return;
    }
    res.json({
      acc_no: account.id,
      bal: formatEuropeanAmount(account.balance),
      avail_bal: formatEuropeanAmount(account.availableBalance),
      ccy: account.currency,
      as_of: formatDDMMYYYY(new Date().toISOString()),
    });
  });

  // ========================= PAYMENTS =========================

  router.post('/api/v1/payments', (req: Request, res: Response) => {
    const { dbt_acc, crd_iban, crd_name, amt, ccy, remit_info } = req.body as Record<string, unknown>;

    if (!dbt_acc || !crd_iban || !crd_name || !amt || !ccy) {
      res.status(400).json({ err_code: 'BAD_REQUEST', err_msg: 'Missing required fields: dbt_acc, crd_iban, crd_name, amt, ccy' });
      return;
    }

    const debitAccount = data.accounts.find(a => a.id === dbt_acc);
    if (!debitAccount) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Debit account not found' });
      return;
    }

    // Parse European-format amount
    const parsedAmount = parseEuropeanAmount(amt as string);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      res.status(400).json({ err_code: 'BAD_REQUEST', err_msg: 'Invalid amount format. Expected European format, e.g. "1.234,56"' });
      return;
    }

    if (debitAccount.availableBalance < parsedAmount) {
      res.status(422).json({ err_code: 'INSUFFICIENT_FUNDS', err_msg: 'Insufficient funds in debit account' });
      return;
    }

    const payment = {
      id: uuid(),
      debitAccountId: dbt_acc as string,
      creditAccountId: uuid(),
      creditorIban: crd_iban as string,
      creditorName: crd_name as string,
      amount: parsedAmount,
      currency: ccy as string,
      reference: (remit_info as string) ?? '',
      status: 'processing' as const,
      createdAt: new Date().toISOString(),
      executedAt: null,
      failureReason: null,
    };

    data.payments.push(payment);
    debitAccount.availableBalance -= parsedAmount;
    logger.info({ paymentId: payment.id, amount: parsedAmount }, 'Payment initiated');
    res.status(201).json(mapPayment(payment));
  });

  router.get('/api/v1/payments/:pay_ref', (req: Request, res: Response) => {
    const payment = data.payments.find(p => p.id === req.params['pay_ref']);
    if (!payment) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Payment not found' });
      return;
    }
    res.json(mapPayment(payment));
  });

  router.get('/api/v1/payments/history', (req: Request, res: Response) => {
    const { acc_no } = req.query;
    const limit = parseInt(req.query['limit'] as string) || 20;
    const offset = parseInt(req.query['offset'] as string) || 0;

    if (!acc_no) {
      res.status(400).json({ err_code: 'BAD_REQUEST', err_msg: 'acc_no query parameter is required' });
      return;
    }

    const filtered = data.payments.filter(p => p.debitAccountId === acc_no);
    const page = filtered.slice(offset, offset + limit);
    res.json({
      records: page.map(mapPayment),
      total_count: filtered.length,
      limit,
      offset,
    });
  });

  // ========================= CARDS =========================

  router.get('/api/v1/cards', (req: Request, res: Response) => {
    const { cust_ref, acc_no } = req.query;
    let filtered = data.cards;
    if (cust_ref) filtered = filtered.filter(c => c.customerId === cust_ref);
    if (acc_no) filtered = filtered.filter(c => c.accountId === acc_no);
    res.json({ records: filtered.map(mapCard) });
  });

  router.get('/api/v1/cards/:card_ref', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['card_ref']);
    if (!card) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Card not found' });
      return;
    }
    res.json(mapCard(card));
  });

  router.post('/api/v1/cards/:card_ref/block', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['card_ref']);
    if (!card) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Card not found' });
      return;
    }
    card.status = 'blocked';
    logger.info({ cardId: card.id }, 'Card blocked');
    res.json(mapCard(card));
  });

  router.post('/api/v1/cards/:card_ref/unblock', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['card_ref']);
    if (!card) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Card not found' });
      return;
    }
    card.status = 'active';
    logger.info({ cardId: card.id }, 'Card unblocked');
    res.json(mapCard(card));
  });

  // ========================= LOANS =========================

  router.get('/api/v1/loans', (req: Request, res: Response) => {
    const { cust_ref } = req.query;
    if (!cust_ref) {
      res.status(400).json({ err_code: 'BAD_REQUEST', err_msg: 'cust_ref query parameter is required' });
      return;
    }
    const filtered = data.loans.filter(l => l.customerId === cust_ref);
    res.json({ records: filtered.map(mapLoan) });
  });

  router.get('/api/v1/loans/:loan_ref', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loan_ref']);
    if (!loan) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Loan not found' });
      return;
    }
    res.json(mapLoan(loan));
  });

  router.get('/api/v1/loans/:loan_ref/schedule', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loan_ref']);
    if (!loan) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Loan not found' });
      return;
    }
    const schedule = generateRepaymentSchedule(loan);
    res.json({
      loan_ref: loan.id,
      schedule: schedule.map(mapRepaymentEntry),
    });
  });

  // ========================= CUSTOMER =========================

  router.get('/api/v1/customers/:cust_ref', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['cust_ref']);
    if (!customer) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Customer not found' });
      return;
    }
    res.json(mapCustomer(customer));
  });

  router.patch('/api/v1/customers/:cust_ref', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['cust_ref']);
    if (!customer) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Customer not found' });
      return;
    }
    const updates = req.body as Record<string, unknown>;
    if (updates['email_addr']) customer.email = updates['email_addr'] as string;
    if (updates['phone_no']) customer.phone = updates['phone_no'] as string;
    if (updates['addr']) {
      const addr = updates['addr'] as Record<string, string>;
      if (addr['street']) customer.address.street = addr['street'];
      if (addr['city']) customer.address.city = addr['city'];
      if (addr['post_code']) customer.address.postalCode = addr['post_code'];
      if (addr['country_cd']) customer.address.country = addr['country_cd'];
    }
    logger.info({ customerId: customer.id }, 'Customer updated');
    res.json(mapCustomer(customer));
  });

  router.get('/api/v1/customers/:cust_ref/kyc', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['cust_ref']);
    if (!customer) {
      res.status(404).json({ err_code: 'NOT_FOUND', err_msg: 'Customer not found' });
      return;
    }
    res.json({
      cust_ref: customer.id,
      kyc_status: customer.kycStatus,
      verified_dt: customer.kycVerifiedAt ? formatDDMMYYYY(customer.kycVerifiedAt) : null,
    });
  });
}

// ---------------------------------------------------------------------------
// Factory & export
// ---------------------------------------------------------------------------

export function createUrbanCredit() {
  const data = generateBankData(1007);
  return createBankApp({
    config: CONFIG,
    data,
    openApiSpec: urbanCreditSpec,
    setupRoutes,
    setupAuth,
  });
}

export { CONFIG as urbanCreditConfig };

// Direct execution
if (process.argv[1]?.includes('urban-credit')) {
  const app = createUrbanCredit();
  startBank(app, CONFIG);
}
