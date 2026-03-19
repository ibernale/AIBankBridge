import { type Router, type Express, type Request, type Response } from 'express';
import { v4 as uuid } from 'uuid';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type pino from 'pino';
import { createBankApp, startBank } from '../../shared/base-bank.js';
import { generateBankData, generateRepaymentSchedule } from '../../shared/data-generator.js';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { atlanticFinanceSpec } from './spec.js';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const CONFIG: BankConfig = {
  name: 'AtlanticFinance',
  port: 3103,
  latencyMin: 40,
  latencyMax: 180,
  failureRate: 0.02,
  rateLimitPerMinute: 120,
};

// ---------------------------------------------------------------------------
// RS256 key pair (generated once at startup)
// ---------------------------------------------------------------------------

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

// ---------------------------------------------------------------------------
// Auth constants
// ---------------------------------------------------------------------------

const VALID_CLIENT_ID = 'atlantic-client';
const VALID_CLIENT_SECRET = 'atlantic-secret-2024';
const DEFAULT_SCOPE = 'accounts:read payments:write cards:read loans:read customer:read customer:write';

// ---------------------------------------------------------------------------
// HATEOAS helper
// ---------------------------------------------------------------------------

function link(href: string, method: string = 'GET') {
  return { href, method };
}

const BASE = '';  // relative links — works behind any host

function accountLinks(accountId: string) {
  return {
    self: link(`/api/v1/accounts/${accountId}`),
    balance: link(`/api/v1/accounts/${accountId}/balance`),
    cards: link(`/api/v1/cards?accountId=${accountId}`),
    payments: link(`/api/v1/payments/history?accountId=${accountId}`),
  };
}

function paymentLinks(paymentId: string, status: string, debitAccountId: string) {
  const links: Record<string, { href: string; method: string }> = {
    self: link(`/api/v1/payments/${paymentId}`),
    debitAccount: link(`/api/v1/accounts/${debitAccountId}`),
  };
  if (status === 'requires_confirmation') {
    links['confirm'] = link(`/api/v1/payments/${paymentId}/confirm`, 'POST');
  }
  return links;
}

function cardLinks(cardId: string, accountId: string, status: string) {
  const links: Record<string, { href: string; method: string }> = {
    self: link(`/api/v1/cards/${cardId}`),
    account: link(`/api/v1/accounts/${accountId}`),
  };
  if (status === 'active') {
    links['block'] = link(`/api/v1/cards/${cardId}/block`, 'POST');
  }
  if (status === 'blocked') {
    links['unblock'] = link(`/api/v1/cards/${cardId}/unblock`, 'POST');
  }
  return links;
}

function loanLinks(loanId: string, accountId: string) {
  return {
    self: link(`/api/v1/loans/${loanId}`),
    schedule: link(`/api/v1/loans/${loanId}/schedule`),
    account: link(`/api/v1/accounts/${accountId}`),
  };
}

function customerLinks(customerId: string) {
  return {
    self: link(`/api/v1/customers/${customerId}`),
    kyc: link(`/api/v1/customers/${customerId}/kyc`),
    accounts: link(`/api/v1/accounts?customerId=${customerId}`),
  };
}

// ---------------------------------------------------------------------------
// JWT auth middleware
// ---------------------------------------------------------------------------

function jwtMiddleware(req: Request, res: Response, next: () => void): void {
  const auth = req.headers['authorization'];
  if (!auth?.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing or invalid Bearer token',
      _links: { documentation: link('/openapi.json') },
    });
    return;
  }

  const token = auth.slice(7);
  try {
    jwt.verify(token, publicKey, { algorithms: ['RS256'] });
    next();
  } catch {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Token expired or invalid',
      _links: { documentation: link('/openapi.json') },
    });
  }
}

// ---------------------------------------------------------------------------
// Auth setup — token endpoint
// ---------------------------------------------------------------------------

function setupAuth(app: Express, _logger: pino.Logger): void {
  app.post('/auth/token', (req: Request, res: Response) => {
    const { client_id, client_secret, scope } = req.body as Record<string, string>;

    if (client_id !== VALID_CLIENT_ID || client_secret !== VALID_CLIENT_SECRET) {
      res.status(401).json({
        error: 'invalid_client',
        message: 'Invalid client_id or client_secret',
        _links: { documentation: link('/openapi.json') },
      });
      return;
    }

    const expiresIn = 3600;
    const tokenScope = scope ?? DEFAULT_SCOPE;

    const accessToken = jwt.sign(
      {
        sub: client_id,
        scope: tokenScope,
        jti: uuid(),
      },
      privateKey,
      {
        algorithm: 'RS256',
        expiresIn,
        issuer: 'atlantic-finance',
      },
    );

    res.json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: expiresIn,
      scope: tokenScope,
      _links: {
        self: link('/auth/token', 'POST'),
        api: link('/api/v1'),
      },
    });
  });

  // Expose the public key so consumers can verify tokens
  app.get('/auth/jwks', (_req: Request, res: Response) => {
    res.json({ publicKey });
  });
}

// ---------------------------------------------------------------------------
// Route setup
// ---------------------------------------------------------------------------

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  // All /api routes require JWT
  router.use('/api', jwtMiddleware);

  // =========================================================================
  // ACCOUNTS
  // =========================================================================

  router.get('/api/v1/accounts', (req: Request, res: Response) => {
    const { customerId, status } = req.query;
    const limit = parseInt(req.query['limit'] as string) || 20;
    const offset = parseInt(req.query['offset'] as string) || 0;

    let filtered = data.accounts;
    if (customerId) filtered = filtered.filter(a => a.customerId === customerId);
    if (status) filtered = filtered.filter(a => a.status === status);

    const page = filtered.slice(offset, offset + limit);
    const enriched = page.map(a => ({ ...a, _links: accountLinks(a.id) }));

    logger.info({ count: page.length, total: filtered.length }, 'List accounts');

    const _links: Record<string, { href: string; method: string }> = {
      self: link(`/api/v1/accounts?limit=${limit}&offset=${offset}`),
    };
    if (offset + limit < filtered.length) {
      _links['next'] = link(`/api/v1/accounts?limit=${limit}&offset=${offset + limit}`);
    }
    if (offset > 0) {
      _links['prev'] = link(`/api/v1/accounts?limit=${limit}&offset=${Math.max(0, offset - limit)}`);
    }

    res.json({ data: enriched, total: filtered.length, limit, offset, _links });
  });

  router.get('/api/v1/accounts/:accountId', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['accountId']);
    if (!account) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Account not found',
        _links: { accounts: link('/api/v1/accounts') },
      });
      return;
    }
    res.json({ ...account, _links: accountLinks(account.id) });
  });

  router.get('/api/v1/accounts/:accountId/balance', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['accountId']);
    if (!account) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Account not found',
        _links: { accounts: link('/api/v1/accounts') },
      });
      return;
    }
    res.json({
      accountId: account.id,
      balance: account.balance,
      availableBalance: account.availableBalance,
      currency: account.currency,
      asOf: new Date().toISOString(),
      _links: {
        self: link(`/api/v1/accounts/${account.id}/balance`),
        account: link(`/api/v1/accounts/${account.id}`),
      },
    });
  });

  // =========================================================================
  // PAYMENTS — two-step: initiate then confirm
  // =========================================================================

  router.post('/api/v1/payments/initiate', (req: Request, res: Response) => {
    const { debitAccountId, creditorIban, creditorName, amount, currency, reference } =
      req.body as Record<string, unknown>;

    if (!debitAccountId || !creditorIban || !creditorName || !amount || !currency) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'Missing required fields: debitAccountId, creditorIban, creditorName, amount, currency',
        _links: { documentation: link('/openapi.json') },
      });
      return;
    }

    const debitAccount = data.accounts.find(a => a.id === debitAccountId);
    if (!debitAccount) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Debit account not found',
        _links: { accounts: link('/api/v1/accounts') },
      });
      return;
    }

    if (debitAccount.availableBalance < (amount as number)) {
      res.status(422).json({
        error: 'Unprocessable Entity',
        message: 'Insufficient funds',
        _links: {
          balance: link(`/api/v1/accounts/${debitAccount.id}/balance`),
        },
      });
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
      status: 'requires_confirmation' as const,
      createdAt: new Date().toISOString(),
      executedAt: null,
      failureReason: null,
    };

    data.payments.push(payment);
    logger.info({ paymentId: payment.id, amount: payment.amount }, 'Payment initiated — awaiting confirmation');

    res.status(201).json({
      ...payment,
      _links: paymentLinks(payment.id, payment.status, payment.debitAccountId),
    });
  });

  router.post('/api/v1/payments/:paymentId/confirm', (req: Request, res: Response) => {
    const payment = data.payments.find(p => p.id === req.params['paymentId']);
    if (!payment) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Payment not found',
        _links: { payments: link('/api/v1/payments/history') },
      });
      return;
    }

    if (payment.status !== 'requires_confirmation') {
      res.status(409).json({
        error: 'Conflict',
        message: `Payment cannot be confirmed — current status is '${payment.status}'`,
        _links: {
          self: link(`/api/v1/payments/${payment.id}`),
        },
      });
      return;
    }

    payment.status = 'processing';
    const debitAccount = data.accounts.find(a => a.id === payment.debitAccountId);
    if (debitAccount) {
      debitAccount.availableBalance -= payment.amount;
    }

    logger.info({ paymentId: payment.id }, 'Payment confirmed — processing');

    res.json({
      ...payment,
      _links: paymentLinks(payment.id, payment.status, payment.debitAccountId),
    });
  });

  router.get('/api/v1/payments/:paymentId', (req: Request, res: Response) => {
    const payment = data.payments.find(p => p.id === req.params['paymentId']);
    if (!payment) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Payment not found',
        _links: { payments: link('/api/v1/payments/history') },
      });
      return;
    }
    res.json({
      ...payment,
      _links: paymentLinks(payment.id, payment.status, payment.debitAccountId),
    });
  });

  router.get('/api/v1/payments/history', (req: Request, res: Response) => {
    const { accountId } = req.query;
    const limit = parseInt(req.query['limit'] as string) || 20;
    const offset = parseInt(req.query['offset'] as string) || 0;

    if (!accountId) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'accountId query parameter is required',
        _links: { documentation: link('/openapi.json') },
      });
      return;
    }

    const filtered = data.payments.filter(p => p.debitAccountId === accountId);
    const page = filtered.slice(offset, offset + limit);
    const enriched = page.map(p => ({
      ...p,
      _links: paymentLinks(p.id, p.status, p.debitAccountId),
    }));

    const _links: Record<string, { href: string; method: string }> = {
      self: link(`/api/v1/payments/history?accountId=${accountId}&limit=${limit}&offset=${offset}`),
    };
    if (offset + limit < filtered.length) {
      _links['next'] = link(
        `/api/v1/payments/history?accountId=${accountId}&limit=${limit}&offset=${offset + limit}`,
      );
    }
    if (offset > 0) {
      _links['prev'] = link(
        `/api/v1/payments/history?accountId=${accountId}&limit=${limit}&offset=${Math.max(0, offset - limit)}`,
      );
    }

    res.json({ data: enriched, total: filtered.length, limit, offset, _links });
  });

  // =========================================================================
  // CARDS
  // =========================================================================

  router.get('/api/v1/cards', (req: Request, res: Response) => {
    const { customerId, accountId } = req.query;
    let filtered = data.cards;
    if (customerId) filtered = filtered.filter(c => c.customerId === customerId);
    if (accountId) filtered = filtered.filter(c => c.accountId === accountId);

    const enriched = filtered.map(c => ({
      ...c,
      _links: cardLinks(c.id, c.accountId, c.status),
    }));

    res.json({
      data: enriched,
      total: enriched.length,
      _links: { self: link('/api/v1/cards') },
    });
  });

  router.get('/api/v1/cards/:cardId', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Card not found',
        _links: { cards: link('/api/v1/cards') },
      });
      return;
    }
    res.json({ ...card, _links: cardLinks(card.id, card.accountId, card.status) });
  });

  router.post('/api/v1/cards/:cardId/block', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Card not found',
        _links: { cards: link('/api/v1/cards') },
      });
      return;
    }
    card.status = 'blocked';
    logger.info({ cardId: card.id }, 'Card blocked');
    res.json({ ...card, _links: cardLinks(card.id, card.accountId, card.status) });
  });

  router.post('/api/v1/cards/:cardId/unblock', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Card not found',
        _links: { cards: link('/api/v1/cards') },
      });
      return;
    }
    card.status = 'active';
    logger.info({ cardId: card.id }, 'Card unblocked');
    res.json({ ...card, _links: cardLinks(card.id, card.accountId, card.status) });
  });

  // =========================================================================
  // LOANS
  // =========================================================================

  router.get('/api/v1/loans', (req: Request, res: Response) => {
    const { customerId } = req.query;
    if (!customerId) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'customerId query parameter is required',
        _links: { documentation: link('/openapi.json') },
      });
      return;
    }

    const filtered = data.loans.filter(l => l.customerId === customerId);
    const enriched = filtered.map(l => ({
      ...l,
      _links: loanLinks(l.id, l.accountId),
    }));

    res.json({
      data: enriched,
      total: enriched.length,
      _links: { self: link(`/api/v1/loans?customerId=${customerId}`) },
    });
  });

  router.get('/api/v1/loans/:loanId', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loanId']);
    if (!loan) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Loan not found',
        _links: { loans: link('/api/v1/loans') },
      });
      return;
    }
    res.json({ ...loan, _links: loanLinks(loan.id, loan.accountId) });
  });

  router.get('/api/v1/loans/:loanId/schedule', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loanId']);
    if (!loan) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Loan not found',
        _links: { loans: link('/api/v1/loans') },
      });
      return;
    }
    const schedule = generateRepaymentSchedule(loan);
    res.json({
      loanId: loan.id,
      schedule,
      _links: {
        self: link(`/api/v1/loans/${loan.id}/schedule`),
        loan: link(`/api/v1/loans/${loan.id}`),
      },
    });
  });

  // =========================================================================
  // CUSTOMER
  // =========================================================================

  router.get('/api/v1/customers/:customerId', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Customer not found',
        _links: { documentation: link('/openapi.json') },
      });
      return;
    }
    res.json({ ...customer, _links: customerLinks(customer.id) });
  });

  router.patch('/api/v1/customers/:customerId', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Customer not found',
        _links: { documentation: link('/openapi.json') },
      });
      return;
    }

    const updates = req.body as Record<string, unknown>;
    if (updates['email']) customer.email = updates['email'] as string;
    if (updates['phone']) customer.phone = updates['phone'] as string;
    if (updates['address']) {
      customer.address = { ...customer.address, ...(updates['address'] as Record<string, string>) };
    }

    logger.info({ customerId: customer.id }, 'Customer contact details updated');
    res.json({ ...customer, _links: customerLinks(customer.id) });
  });

  router.get('/api/v1/customers/:customerId/kyc', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json({
        error: 'Not Found',
        message: 'Customer not found',
        _links: { documentation: link('/openapi.json') },
      });
      return;
    }
    res.json({
      customerId: customer.id,
      kycStatus: customer.kycStatus,
      verifiedAt: customer.kycVerifiedAt,
      _links: {
        self: link(`/api/v1/customers/${customer.id}/kyc`),
        customer: link(`/api/v1/customers/${customer.id}`),
      },
    });
  });
}

// ---------------------------------------------------------------------------
// Factory & export
// ---------------------------------------------------------------------------

export function createAtlanticFinance() {
  const data = generateBankData(1003);
  return createBankApp({
    config: CONFIG,
    data,
    openApiSpec: atlanticFinanceSpec,
    setupRoutes,
    setupAuth,
  });
}

export { CONFIG as atlanticFinanceConfig };

// Direct execution
if (process.argv[1]?.includes('atlantic-finance')) {
  const app = createAtlanticFinance();
  startBank(app, CONFIG);
}
