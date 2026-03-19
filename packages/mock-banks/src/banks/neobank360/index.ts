import { type Router, type Express, type Request, type Response } from 'express';
import { v4 as uuid } from 'uuid';
import type pino from 'pino';
import { createBankApp, startBank } from '../../shared/base-bank.js';
import { generateBankData, generateRepaymentSchedule } from '../../shared/data-generator.js';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { neoBank360Spec } from './spec.js';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const CONFIG: BankConfig = {
  name: 'NeoBank360',
  port: 3108,
  latencyMin: 20,
  latencyMax: 80,
  failureRate: 0.01,
  rateLimitPerMinute: 120,
};

// ---------------------------------------------------------------------------
// OAuth2 token store (access + refresh)
// ---------------------------------------------------------------------------

interface TokenEntry {
  scope: string;
  expiresAt: number;
}

const accessTokens = new Map<string, TokenEntry>();
const refreshTokens = new Map<string, { scope: string; clientId: string }>();

const VALID_CLIENT_ID = 'neo-client';
const VALID_CLIENT_SECRET = 'neo-secret-2024';
const ACCESS_TOKEN_TTL = 300; // 5 minutes

// ---------------------------------------------------------------------------
// Webhook store
// ---------------------------------------------------------------------------

interface WebhookEntry {
  id: string;
  callbackUrl: string;
  events: string[];
  secret: string | null;
  createdAt: string;
  active: boolean;
}

const webhooks = new Map<string, WebhookEntry>();

// ---------------------------------------------------------------------------
// Auth middleware
// ---------------------------------------------------------------------------

function oauthMiddleware(req: Request, res: Response, next: () => void): void {
  const auth = req.headers['authorization'];
  if (!auth?.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing or invalid Bearer token',
      statusCode: 401,
      timestamp: new Date().toISOString(),
    });
    return;
  }
  const token = auth.slice(7);
  const entry = accessTokens.get(token);
  if (!entry || entry.expiresAt < Date.now()) {
    accessTokens.delete(token);
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Token expired or invalid',
      statusCode: 401,
      timestamp: new Date().toISOString(),
    });
    return;
  }
  next();
}

// ---------------------------------------------------------------------------
// Auth setup — mounted before routes so /oauth/token is unprotected
// ---------------------------------------------------------------------------

function setupAuth(app: Express, logger: pino.Logger): void {
  app.post('/oauth/token', (req: Request, res: Response) => {
    const { grant_type, client_id, client_secret, refresh_token, scope } = req.body as Record<string, string>;

    if (grant_type === 'client_credentials') {
      if (client_id !== VALID_CLIENT_ID || client_secret !== VALID_CLIENT_SECRET) {
        res.status(401).json({ error: 'invalid_client', message: 'Invalid client credentials' });
        return;
      }

      const accessToken = uuid();
      const refreshToken = uuid();
      const resolvedScope = scope ?? 'accounts:read payments:write cards:read cards:write loans:read customer:read customer:write webhooks:manage';

      accessTokens.set(accessToken, {
        scope: resolvedScope,
        expiresAt: Date.now() + ACCESS_TOKEN_TTL * 1000,
      });

      refreshTokens.set(refreshToken, {
        scope: resolvedScope,
        clientId: VALID_CLIENT_ID,
      });

      logger.info('Access token issued via client_credentials');

      res.json({
        accessToken,
        refreshToken,
        tokenType: 'Bearer',
        expiresIn: ACCESS_TOKEN_TTL,
        scope: resolvedScope,
      });
      return;
    }

    if (grant_type === 'refresh_token') {
      if (!refresh_token) {
        res.status(400).json({ error: 'invalid_request', message: 'refresh_token is required' });
        return;
      }

      const stored = refreshTokens.get(refresh_token);
      if (!stored) {
        res.status(401).json({ error: 'invalid_grant', message: 'Invalid or expired refresh token' });
        return;
      }

      // Rotate: invalidate old refresh token, issue new pair
      refreshTokens.delete(refresh_token);

      const newAccessToken = uuid();
      const newRefreshToken = uuid();

      accessTokens.set(newAccessToken, {
        scope: stored.scope,
        expiresAt: Date.now() + ACCESS_TOKEN_TTL * 1000,
      });

      refreshTokens.set(newRefreshToken, {
        scope: stored.scope,
        clientId: stored.clientId,
      });

      logger.info('Access token refreshed via refresh_token grant');

      res.json({
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        tokenType: 'Bearer',
        expiresIn: ACCESS_TOKEN_TTL,
        scope: stored.scope,
      });
      return;
    }

    res.status(400).json({ error: 'unsupported_grant_type', message: `Grant type "${grant_type}" is not supported` });
  });
}

// ---------------------------------------------------------------------------
// Webhook delivery simulation
// ---------------------------------------------------------------------------

function simulateWebhookDelivery(payment: { id: string; status: string; [key: string]: unknown }, data: BankDataSet, logger: pino.Logger): void {
  setTimeout(() => {
    // Update payment status to completed
    const stored = data.payments.find(p => p.id === payment.id);
    if (stored) {
      stored.status = 'completed';
      stored.executedAt = new Date().toISOString();
    }

    // Log webhook delivery for every registered webhook that listens to payment.completed
    for (const [, wh] of webhooks) {
      if (!wh.active) continue;
      if (wh.events.includes('payment.completed')) {
        logger.info(
          {
            webhookId: wh.id,
            callbackUrl: wh.callbackUrl,
            paymentId: payment.id,
            event: 'payment.completed',
          },
          'Webhook delivery simulated (not actually calling URL)',
        );
      }
    }
  }, 2000);
}

// ---------------------------------------------------------------------------
// Route setup
// ---------------------------------------------------------------------------

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  // All /api routes require OAuth
  router.use('/api', oauthMiddleware);

  // =======================================================================
  // ACCOUNTS
  // =======================================================================

  router.get('/api/v2/accounts', (req: Request, res: Response) => {
    const { customerId, status } = req.query;
    const limit = Math.min(parseInt(req.query['limit'] as string) || 20, 100);
    const offset = parseInt(req.query['offset'] as string) || 0;

    let filtered = data.accounts;
    if (customerId) filtered = filtered.filter(a => a.customerId === customerId);
    if (status) filtered = filtered.filter(a => a.status === status);

    const page = filtered.slice(offset, offset + limit);
    logger.info({ count: page.length, total: filtered.length }, 'List accounts');

    res.json({
      data: page,
      meta: { total: filtered.length, limit, offset },
    });
  });

  router.get('/api/v2/accounts/:accountId', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['accountId']);
    if (!account) {
      res.status(404).json({ error: 'NotFound', message: 'Account not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    res.json(account);
  });

  router.get('/api/v2/accounts/:accountId/balance', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['accountId']);
    if (!account) {
      res.status(404).json({ error: 'NotFound', message: 'Account not found', statusCode: 404, timestamp: new Date().toISOString() });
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

  // =======================================================================
  // PAYMENTS (async with webhook confirmation)
  // =======================================================================

  router.post('/api/v2/payments', (req: Request, res: Response) => {
    const { debitAccountId, creditorIban, creditorName, amount, currency, reference } = req.body as Record<string, unknown>;

    if (!debitAccountId || !creditorIban || !creditorName || !amount || !currency) {
      res.status(400).json({
        error: 'BadRequest',
        message: 'Missing required fields: debitAccountId, creditorIban, creditorName, amount, currency',
        statusCode: 400,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const debitAccount = data.accounts.find(a => a.id === debitAccountId);
    if (!debitAccount) {
      res.status(404).json({ error: 'NotFound', message: 'Debit account not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }

    if (debitAccount.availableBalance < (amount as number)) {
      res.status(422).json({
        error: 'UnprocessableEntity',
        message: 'Insufficient funds',
        statusCode: 422,
        timestamp: new Date().toISOString(),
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
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
      executedAt: null,
      failureReason: null,
    };

    data.payments.push(payment);
    debitAccount.availableBalance -= payment.amount;

    logger.info({ paymentId: payment.id, amount: payment.amount, status: 'pending' }, 'Payment initiated (pending webhook confirmation)');

    // Schedule async completion via webhook
    simulateWebhookDelivery(payment, data, logger);

    // 202 Accepted — async processing
    res.status(202).json(payment);
  });

  router.get('/api/v2/payments/:paymentId', (req: Request, res: Response) => {
    const payment = data.payments.find(p => p.id === req.params['paymentId']);
    if (!payment) {
      res.status(404).json({ error: 'NotFound', message: 'Payment not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    res.json(payment);
  });

  router.get('/api/v2/payments/history', (req: Request, res: Response) => {
    const { accountId, status: statusFilter, fromDate, toDate } = req.query;
    const limit = Math.min(parseInt(req.query['limit'] as string) || 20, 100);
    const offset = parseInt(req.query['offset'] as string) || 0;

    if (!accountId) {
      res.status(400).json({ error: 'BadRequest', message: 'accountId query parameter is required', statusCode: 400, timestamp: new Date().toISOString() });
      return;
    }

    let filtered = data.payments.filter(p => p.debitAccountId === accountId);
    if (statusFilter) filtered = filtered.filter(p => p.status === statusFilter);
    if (fromDate) filtered = filtered.filter(p => p.createdAt >= (fromDate as string));
    if (toDate) filtered = filtered.filter(p => p.createdAt <= (toDate as string));

    const page = filtered.slice(offset, offset + limit);
    res.json({
      data: page,
      meta: { total: filtered.length, limit, offset },
    });
  });

  // =======================================================================
  // CARDS
  // =======================================================================

  router.get('/api/v2/cards', (req: Request, res: Response) => {
    const { customerId, accountId, status: statusFilter } = req.query;
    let filtered = data.cards;
    if (customerId) filtered = filtered.filter(c => c.customerId === customerId);
    if (accountId) filtered = filtered.filter(c => c.accountId === accountId);
    if (statusFilter) filtered = filtered.filter(c => c.status === statusFilter);
    res.json({ data: filtered });
  });

  router.get('/api/v2/cards/:cardId', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json({ error: 'NotFound', message: 'Card not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    res.json(card);
  });

  router.post('/api/v2/cards/:cardId/block', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json({ error: 'NotFound', message: 'Card not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    if (card.status === 'blocked') {
      res.status(409).json({ error: 'Conflict', message: 'Card is already blocked', statusCode: 409, timestamp: new Date().toISOString() });
      return;
    }
    card.status = 'blocked';
    logger.info({ cardId: card.id }, 'Card blocked');
    res.json(card);
  });

  router.post('/api/v2/cards/:cardId/unblock', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(404).json({ error: 'NotFound', message: 'Card not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    if (card.status !== 'blocked') {
      res.status(409).json({ error: 'Conflict', message: 'Card is not blocked', statusCode: 409, timestamp: new Date().toISOString() });
      return;
    }
    card.status = 'active';
    logger.info({ cardId: card.id }, 'Card unblocked');
    res.json(card);
  });

  // =======================================================================
  // LOANS
  // =======================================================================

  router.get('/api/v2/loans', (req: Request, res: Response) => {
    const { customerId, status: statusFilter } = req.query;
    if (!customerId) {
      res.status(400).json({ error: 'BadRequest', message: 'customerId query parameter is required', statusCode: 400, timestamp: new Date().toISOString() });
      return;
    }
    let filtered = data.loans.filter(l => l.customerId === customerId);
    if (statusFilter) filtered = filtered.filter(l => l.status === statusFilter);
    res.json({ data: filtered });
  });

  router.get('/api/v2/loans/:loanId', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loanId']);
    if (!loan) {
      res.status(404).json({ error: 'NotFound', message: 'Loan not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    res.json(loan);
  });

  router.get('/api/v2/loans/:loanId/schedule', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loanId']);
    if (!loan) {
      res.status(404).json({ error: 'NotFound', message: 'Loan not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    const schedule = generateRepaymentSchedule(loan);
    res.json({ loanId: loan.id, schedule });
  });

  // =======================================================================
  // CUSTOMER
  // =======================================================================

  router.get('/api/v2/customers/:customerId', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json({ error: 'NotFound', message: 'Customer not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    res.json(customer);
  });

  router.patch('/api/v2/customers/:customerId', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json({ error: 'NotFound', message: 'Customer not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    const updates = req.body as Record<string, unknown>;
    if (updates['email']) customer.email = updates['email'] as string;
    if (updates['phone']) customer.phone = updates['phone'] as string;
    if (updates['address']) customer.address = { ...customer.address, ...(updates['address'] as Record<string, string>) };

    logger.info({ customerId: customer.id }, 'Customer profile updated');
    res.json(customer);
  });

  router.get('/api/v2/customers/:customerId/kyc', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(404).json({ error: 'NotFound', message: 'Customer not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    res.json({
      customerId: customer.id,
      kycStatus: customer.kycStatus,
      verifiedAt: customer.kycVerifiedAt,
    });
  });

  // =======================================================================
  // WEBHOOKS
  // =======================================================================

  router.post('/api/v2/webhooks/register', (req: Request, res: Response) => {
    const { callbackUrl, events, secret } = req.body as Record<string, unknown>;

    if (!callbackUrl || !events || !Array.isArray(events) || events.length === 0) {
      res.status(400).json({
        error: 'BadRequest',
        message: 'callbackUrl (string) and events (non-empty array) are required',
        statusCode: 400,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const allowedEvents = ['payment.completed', 'payment.failed', 'payment.pending'];
    const invalidEvents = (events as string[]).filter(e => !allowedEvents.includes(e));
    if (invalidEvents.length > 0) {
      res.status(400).json({
        error: 'BadRequest',
        message: `Invalid event types: ${invalidEvents.join(', ')}. Allowed: ${allowedEvents.join(', ')}`,
        statusCode: 400,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const webhook: WebhookEntry = {
      id: uuid(),
      callbackUrl: callbackUrl as string,
      events: events as string[],
      secret: (secret as string) ?? null,
      createdAt: new Date().toISOString(),
      active: true,
    };

    webhooks.set(webhook.id, webhook);
    logger.info({ webhookId: webhook.id, callbackUrl: webhook.callbackUrl, events: webhook.events }, 'Webhook registered');

    res.status(201).json(webhook);
  });

  router.get('/api/v2/webhooks', (_req: Request, res: Response) => {
    const all = Array.from(webhooks.values());
    res.json({ data: all });
  });

  router.delete('/api/v2/webhooks/:webhookId', (req: Request, res: Response) => {
    const id = req.params['webhookId']!;
    if (!webhooks.has(id)) {
      res.status(404).json({ error: 'NotFound', message: 'Webhook not found', statusCode: 404, timestamp: new Date().toISOString() });
      return;
    }
    webhooks.delete(id);
    logger.info({ webhookId: id }, 'Webhook deleted');
    res.status(204).send();
  });
}

// ---------------------------------------------------------------------------
// Factory & config export
// ---------------------------------------------------------------------------

export function createNeoBank360() {
  const data = generateBankData(1008);
  return createBankApp({
    config: CONFIG,
    data,
    openApiSpec: neoBank360Spec,
    setupRoutes,
    setupAuth,
  });
}

export { CONFIG as neoBank360Config };

// Direct execution
if (process.argv[1]?.includes('neobank360')) {
  const app = createNeoBank360();
  startBank(app, CONFIG);
}
