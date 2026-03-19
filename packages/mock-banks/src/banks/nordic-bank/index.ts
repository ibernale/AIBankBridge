import { type Router, type Express, type Request, type Response } from 'express';
import { v4 as uuid } from 'uuid';
import type pino from 'pino';
import { createBankApp, startBank } from '../../shared/base-bank.js';
import { generateBankData, generateRepaymentSchedule } from '../../shared/data-generator.js';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { nordicBankSpec } from './spec.js';

const CONFIG: BankConfig = {
  name: 'NordicBank',
  port: 3101,
  latencyMin: 50,
  latencyMax: 150,
  failureRate: 0.02,
  rateLimitPerMinute: 100,
};

// Simple in-memory token store
const tokens = new Map<string, { scope: string; expiresAt: number }>();
const VALID_CLIENT_ID = 'nordic-client';
const VALID_CLIENT_SECRET = 'nordic-secret-key-2024';

function oauthMiddleware(req: Request, res: Response, next: () => void): void {
  const auth = req.headers['authorization'];
  if (!auth?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized', message: 'Missing or invalid Bearer token' });
    return;
  }
  const token = auth.slice(7);
  const tokenData = tokens.get(token);
  if (!tokenData || tokenData.expiresAt < Date.now()) {
    tokens.delete(token);
    res.status(401).json({ error: 'Unauthorized', message: 'Token expired or invalid' });
    return;
  }
  next();
}

function setupAuth(app: Express, _logger: pino.Logger): void {
  app.post('/oauth/token', (req: Request, res: Response) => {
    const { grant_type, client_id, client_secret, scope } = req.body as Record<string, string>;

    if (grant_type !== 'client_credentials') {
      res.status(400).json({ error: 'unsupported_grant_type' });
      return;
    }
    if (client_id !== VALID_CLIENT_ID || client_secret !== VALID_CLIENT_SECRET) {
      res.status(401).json({ error: 'invalid_client' });
      return;
    }

    const accessToken = uuid();
    const expiresIn = 3600;
    tokens.set(accessToken, {
      scope: scope ?? 'accounts:read payments:write cards:read loans:read customer:read',
      expiresAt: Date.now() + expiresIn * 1000,
    });

    res.json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: expiresIn,
      scope: scope ?? 'accounts:read payments:write cards:read loans:read customer:read',
    });
  });
}

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  // All API routes require OAuth
  router.use('/api', oauthMiddleware);

  // === ACCOUNTS ===
  router.get('/api/v1/accounts', (req: Request, res: Response) => {
    const { customerId, status } = req.query;
    const limit = parseInt(req.query['limit'] as string) || 20;
    const offset = parseInt(req.query['offset'] as string) || 0;

    let filtered = data.accounts;
    if (customerId) filtered = filtered.filter(a => a.customerId === customerId);
    if (status) filtered = filtered.filter(a => a.status === status);

    const page = filtered.slice(offset, offset + limit);
    logger.info({ count: page.length, total: filtered.length }, 'List accounts');
    res.json({ data: page, total: filtered.length, limit, offset });
  });

  router.get('/api/v1/accounts/:accountId', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['accountId']);
    if (!account) {
      res.status(404).json({ error: 'Not Found', message: 'Account not found' });
      return;
    }
    res.json(account);
  });

  router.get('/api/v1/accounts/:accountId/balance', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['accountId']);
    if (!account) {
      res.status(404).json({ error: 'Not Found', message: 'Account not found' });
      return;
    }
    res.json({
      accountId: account.id,
      balance: account.balance,
      availableBalance: account.availableBalance,
      currency: account.currency,
      asOf: new Date().toISOString(),
    });
  });

  // === PAYMENTS ===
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
    res.status(201).json(payment);
  });

  router.get('/api/v1/payments/:paymentId', (req: Request, res: Response) => {
    const payment = data.payments.find(p => p.id === req.params['paymentId']);
    if (!payment) {
      res.status(404).json({ error: 'Not Found', message: 'Payment not found' });
      return;
    }
    res.json(payment);
  });

  router.get('/api/v1/payments/history', (req: Request, res: Response) => {
    const { accountId } = req.query;
    const limit = parseInt(req.query['limit'] as string) || 20;
    const offset = parseInt(req.query['offset'] as string) || 0;

    if (!accountId) {
      res.status(400).json({ error: 'Bad Request', message: 'accountId is required' });
      return;
    }

    const filtered = data.payments.filter(p => p.debitAccountId === accountId);
    const page = filtered.slice(offset, offset + limit);
    res.json({ data: page, total: filtered.length });
  });

  // === CARDS ===
  router.get('/api/v1/cards', (req: Request, res: Response) => {
    const { customerId, accountId } = req.query;
    let filtered = data.cards;
    if (customerId) filtered = filtered.filter(c => c.customerId === customerId);
    if (accountId) filtered = filtered.filter(c => c.accountId === accountId);
    res.json({ data: filtered });
  });

  router.get('/api/v1/cards/:cardId', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json({ error: 'Not Found', message: 'Card not found' });
      return;
    }
    res.json(card);
  });

  router.post('/api/v1/cards/:cardId/block', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json({ error: 'Not Found', message: 'Card not found' });
      return;
    }
    card.status = 'blocked';
    logger.info({ cardId: card.id }, 'Card blocked');
    res.json(card);
  });

  router.post('/api/v1/cards/:cardId/unblock', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json({ error: 'Not Found', message: 'Card not found' });
      return;
    }
    card.status = 'active';
    logger.info({ cardId: card.id }, 'Card unblocked');
    res.json(card);
  });

  // === LOANS ===
  router.get('/api/v1/loans', (req: Request, res: Response) => {
    const { customerId } = req.query;
    if (!customerId) {
      res.status(400).json({ error: 'Bad Request', message: 'customerId is required' });
      return;
    }
    const filtered = data.loans.filter(l => l.customerId === customerId);
    res.json({ data: filtered });
  });

  router.get('/api/v1/loans/:loanId', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loanId']);
    if (!loan) {
      res.status(404).json({ error: 'Not Found', message: 'Loan not found' });
      return;
    }
    res.json(loan);
  });

  router.get('/api/v1/loans/:loanId/schedule', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loanId']);
    if (!loan) {
      res.status(404).json({ error: 'Not Found', message: 'Loan not found' });
      return;
    }
    const schedule = generateRepaymentSchedule(loan);
    res.json({ loanId: loan.id, schedule });
  });

  // === CUSTOMER ===
  router.get('/api/v1/customers/:customerId', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json({ error: 'Not Found', message: 'Customer not found' });
      return;
    }
    res.json(customer);
  });

  router.patch('/api/v1/customers/:customerId', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json({ error: 'Not Found', message: 'Customer not found' });
      return;
    }
    const updates = req.body as Record<string, unknown>;
    if (updates['email']) customer.email = updates['email'] as string;
    if (updates['phone']) customer.phone = updates['phone'] as string;
    if (updates['address']) customer.address = { ...customer.address, ...(updates['address'] as Record<string, string>) };
    logger.info({ customerId: customer.id }, 'Customer updated');
    res.json(customer);
  });

  router.get('/api/v1/customers/:customerId/kyc', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json({ error: 'Not Found', message: 'Customer not found' });
      return;
    }
    res.json({
      customerId: customer.id,
      kycStatus: customer.kycStatus,
      verifiedAt: customer.kycVerifiedAt,
    });
  });
}

export function createNordicBank() {
  const data = generateBankData(1001);
  return createBankApp({
    config: CONFIG,
    data,
    openApiSpec: nordicBankSpec,
    setupRoutes,
    setupAuth,
  });
}

export { CONFIG as nordicBankConfig };

// Direct execution
if (process.argv[1]?.includes('nordic-bank')) {
  const app = createNordicBank();
  startBank(app, CONFIG);
}
