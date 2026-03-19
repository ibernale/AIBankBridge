import { type Router, type Express, type Request, type Response, type NextFunction } from 'express';
import { v4 as uuid } from 'uuid';
import type pino from 'pino';
import { createBankApp, startBank } from '../../shared/base-bank.js';
import { generateBankData, generateRepaymentSchedule } from '../../shared/data-generator.js';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { islandTrustSpec } from './spec.js';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const CONFIG: BankConfig = {
  name: 'IslandTrust',
  port: 3105,
  latencyMin: 30,
  latencyMax: 120,
  failureRate: 0.01,
  rateLimitPerMinute: 120,
};

// ---------------------------------------------------------------------------
// mTLS simulation — check X-Client-Cert-DN header
// ---------------------------------------------------------------------------

const VALID_CERT_DN = 'CN=island-trust-client,O=BankBridge';

function mtlsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const certDn = req.headers['x-client-cert-dn'] as string | undefined;
  if (!certDn || certDn !== VALID_CERT_DN) {
    res.status(403).json({ error: 'Forbidden', message: 'Invalid or missing client certificate' });
    return;
  }
  next();
}

// ---------------------------------------------------------------------------
// Pagination helper — wraps any array slice into the standard page envelope
// ---------------------------------------------------------------------------

interface PageParams {
  pageNumber: number;
  pageSize: number;
}

function parsePageParams(query: Request['query']): PageParams {
  const pageNumber = Math.max(1, parseInt(query['pageNumber'] as string) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(query['pageSize'] as string) || 10));
  return { pageNumber, pageSize };
}

function paginate<T>(items: T[], params: PageParams) {
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / params.pageSize));
  const start = (params.pageNumber - 1) * params.pageSize;
  const pageItems = items.slice(start, start + params.pageSize);
  return {
    page: {
      items: pageItems,
      pageNumber: params.pageNumber,
      pageSize: params.pageSize,
      totalItems,
      totalPages,
    },
  };
}

/** Convenience: wrap a single item (or empty) into a 1-item page. */
function paginateOne<T>(item: T | undefined) {
  if (!item) {
    return {
      page: { items: [] as T[], pageNumber: 1, pageSize: 1, totalItems: 0, totalPages: 0 },
    };
  }
  return {
    page: { items: [item], pageNumber: 1, pageSize: 1, totalItems: 1, totalPages: 1 },
  };
}

// ---------------------------------------------------------------------------
// Auth setup — mTLS is applied at the router level, no token endpoint needed
// ---------------------------------------------------------------------------

function setupAuth(_app: Express, _logger: pino.Logger): void {
  // No auth endpoints for mTLS — authentication is at the transport layer.
  // The middleware simply validates the forwarded header.
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  // All /api routes require valid client certificate
  router.use('/api', mtlsMiddleware);

  // === ACCOUNTS ===
  router.get('/api/v1/accounts', (req: Request, res: Response) => {
    const { id, customerId, status } = req.query;
    const pp = parsePageParams(req.query);

    let filtered = data.accounts;
    if (id) filtered = filtered.filter(a => a.id === id);
    if (customerId) filtered = filtered.filter(a => a.customerId === customerId);
    if (status) filtered = filtered.filter(a => a.status === status);

    logger.info({ total: filtered.length, pageNumber: pp.pageNumber }, 'List accounts');
    res.json(paginate(filtered, pp));
  });

  // Balance lookup — always paginated
  router.get('/api/v1/accounts/balance', (req: Request, res: Response) => {
    const { accountId } = req.query;
    if (!accountId) {
      res.status(400).json({ error: 'Bad Request', message: 'accountId is required' });
      return;
    }
    const account = data.accounts.find(a => a.id === accountId);
    if (!account) {
      res.json(paginateOne(undefined));
      return;
    }
    res.json(paginateOne({
      accountId: account.id,
      balance: account.balance,
      availableBalance: account.availableBalance,
      currency: account.currency,
    }));
  });

  // === PAYMENTS ===
  router.get('/api/v1/payments', (req: Request, res: Response) => {
    const { id, accountId, status } = req.query;
    const pp = parsePageParams(req.query);

    let filtered = data.payments;
    if (id) filtered = filtered.filter(p => p.id === id);
    if (accountId) filtered = filtered.filter(p => p.debitAccountId === accountId);
    if (status) filtered = filtered.filter(p => p.status === status);

    logger.info({ total: filtered.length, pageNumber: pp.pageNumber }, 'List payments');
    res.json(paginate(filtered, pp));
  });

  router.post('/api/v1/payments', (req: Request, res: Response) => {
    const { debitAccountId, creditorIban, creditorName, amount, currency, reference } = req.body as Record<string, unknown>;

    if (!debitAccountId || !creditorIban || !creditorName || !amount || !currency) {
      res.status(400).json({ error: 'Bad Request', message: 'Missing required fields' });
      return;
    }

    const debitAccount = data.accounts.find(a => a.id === debitAccountId);
    if (!debitAccount) {
      res.status(404).json({ error: 'Not Found', message: 'Debit account not found' });
      return;
    }
    if (debitAccount.availableBalance < (amount as number)) {
      res.status(422).json({ error: 'Unprocessable Entity', message: 'Insufficient funds' });
      return;
    }

    const payment = {
      id: uuid(),
      debitAccountId: debitAccountId as string,
      creditAccountId: uuid(),
      creditorIban: creditorIban as string,
      creditorName: creditorName as string,
      amount: amount as number,
      currency: currency as string,
      reference: (reference as string) ?? '',
      status: 'processing' as const,
      createdAt: new Date().toISOString(),
      executedAt: null,
      failureReason: null,
    };

    data.payments.push(payment);
    debitAccount.availableBalance -= payment.amount;
    logger.info({ paymentId: payment.id, amount: payment.amount }, 'Payment initiated');
    res.status(201).json(paginateOne(payment));
  });

  // === CARDS ===
  router.get('/api/v1/cards', (req: Request, res: Response) => {
    const { id, customerId, accountId } = req.query;
    const pp = parsePageParams(req.query);

    let filtered = data.cards;
    if (id) filtered = filtered.filter(c => c.id === id);
    if (customerId) filtered = filtered.filter(c => c.customerId === customerId);
    if (accountId) filtered = filtered.filter(c => c.accountId === accountId);

    logger.info({ total: filtered.length, pageNumber: pp.pageNumber }, 'List cards');
    res.json(paginate(filtered, pp));
  });

  router.post('/api/v1/cards/block', (req: Request, res: Response) => {
    const { cardId } = req.body as Record<string, string>;
    if (!cardId) {
      res.status(400).json({ error: 'Bad Request', message: 'cardId is required' });
      return;
    }
    const card = data.cards.find(c => c.id === cardId);
    if (!card) {
      res.status(404).json({ error: 'Not Found', message: 'Card not found' });
      return;
    }
    card.status = 'blocked';
    logger.info({ cardId: card.id }, 'Card blocked');
    res.json(paginateOne(card));
  });

  router.post('/api/v1/cards/unblock', (req: Request, res: Response) => {
    const { cardId } = req.body as Record<string, string>;
    if (!cardId) {
      res.status(400).json({ error: 'Bad Request', message: 'cardId is required' });
      return;
    }
    const card = data.cards.find(c => c.id === cardId);
    if (!card) {
      res.status(404).json({ error: 'Not Found', message: 'Card not found' });
      return;
    }
    card.status = 'active';
    logger.info({ cardId: card.id }, 'Card unblocked');
    res.json(paginateOne(card));
  });

  // === LOANS ===
  router.get('/api/v1/loans', (req: Request, res: Response) => {
    const { id, customerId } = req.query;
    const pp = parsePageParams(req.query);

    if (!customerId && !id) {
      res.status(400).json({ error: 'Bad Request', message: 'customerId is required' });
      return;
    }

    let filtered = data.loans;
    if (id) filtered = filtered.filter(l => l.id === id);
    if (customerId) filtered = filtered.filter(l => l.customerId === customerId);

    logger.info({ total: filtered.length, pageNumber: pp.pageNumber }, 'List loans');
    res.json(paginate(filtered, pp));
  });

  router.get('/api/v1/loans/schedule', (req: Request, res: Response) => {
    const { loanId } = req.query;
    const pp = parsePageParams(req.query);

    if (!loanId) {
      res.status(400).json({ error: 'Bad Request', message: 'loanId is required' });
      return;
    }

    const loan = data.loans.find(l => l.id === loanId);
    if (!loan) {
      res.status(404).json({ error: 'Not Found', message: 'Loan not found' });
      return;
    }

    const schedule = generateRepaymentSchedule(loan);
    logger.info({ loanId: loan.id, entries: schedule.length }, 'Repayment schedule');
    res.json(paginate(schedule, pp));
  });

  // === CUSTOMER ===
  router.get('/api/v1/customers', (req: Request, res: Response) => {
    const { id } = req.query;
    const pp = parsePageParams(req.query);

    let filtered = data.customers;
    if (id) filtered = filtered.filter(c => c.id === id);

    logger.info({ total: filtered.length, pageNumber: pp.pageNumber }, 'List customers');
    res.json(paginate(filtered, pp));
  });

  router.patch('/api/v1/customers', (req: Request, res: Response) => {
    const { id } = req.query;
    if (!id) {
      res.status(400).json({ error: 'Bad Request', message: 'id query parameter is required' });
      return;
    }

    const customer = data.customers.find(c => c.id === id);
    if (!customer) {
      res.status(404).json({ error: 'Not Found', message: 'Customer not found' });
      return;
    }

    const updates = req.body as Record<string, unknown>;
    if (updates['email']) customer.email = updates['email'] as string;
    if (updates['phone']) customer.phone = updates['phone'] as string;
    if (updates['address']) customer.address = { ...customer.address, ...(updates['address'] as Record<string, string>) };

    logger.info({ customerId: customer.id }, 'Customer updated');
    res.json(paginateOne(customer));
  });

  router.get('/api/v1/customers/kyc', (req: Request, res: Response) => {
    const { customerId } = req.query;
    if (!customerId) {
      res.status(400).json({ error: 'Bad Request', message: 'customerId is required' });
      return;
    }

    const customer = data.customers.find(c => c.id === customerId);
    if (!customer) {
      res.status(404).json({ error: 'Not Found', message: 'Customer not found' });
      return;
    }

    res.json(paginateOne({
      customerId: customer.id,
      kycStatus: customer.kycStatus,
      verifiedAt: customer.kycVerifiedAt,
    }));
  });
}

// ---------------------------------------------------------------------------
// Factory & export
// ---------------------------------------------------------------------------

export function createIslandTrust() {
  const data = generateBankData(1005);
  return createBankApp({
    config: CONFIG,
    data,
    openApiSpec: islandTrustSpec,
    setupRoutes,
    setupAuth,
  });
}

export { CONFIG as islandTrustConfig };

// Direct execution
if (process.argv[1]?.includes('island-trust')) {
  const app = createIslandTrust();
  startBank(app, CONFIG);
}
