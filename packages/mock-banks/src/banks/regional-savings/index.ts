import { type Router, type Express, type Request, type Response, type NextFunction } from 'express';
import { v4 as uuid } from 'uuid';
import crypto from 'crypto';
import type pino from 'pino';
import { createBankApp, startBank } from '../../shared/base-bank.js';
import { generateBankData, generateRepaymentSchedule } from '../../shared/data-generator.js';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { regionalSavingsSpec } from './spec.js';

// ─── Configuration ───────────────────────────────────────────────────────────

const CONFIG: BankConfig = {
  name: 'RegionalSavings',
  port: 3109,
  latencyMin: 40,
  latencyMax: 120,
  failureRate: 0.02,
  rateLimitPerMinute: 100,
};

const VALID_API_KEY = 'regional-key-2024';
const HMAC_SECRET = 'regional-hmac-secret-2024-very-secure';
const TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000; // 5 minutes

// ─── Non-standard error codes ────────────────────────────────────────────────

const ErrorCodes = {
  NOT_FOUND: { errorCode: 'RS_001', errorMessage: 'Resource not found' },
  VALIDATION: { errorCode: 'RS_002', errorMessage: 'Validation error' },
  AUTH: { errorCode: 'RS_003', errorMessage: 'Authentication failed' },
  RATE_LIMIT: { errorCode: 'RS_004', errorMessage: 'Rate limit exceeded' },
  INTERNAL: { errorCode: 'RS_005', errorMessage: 'Internal server error' },
} as const;

// ─── Response helpers ────────────────────────────────────────────────────────

function successResponse(data: unknown, cursor?: { next: string | null; hasMore: boolean }) {
  const resp: Record<string, unknown> = { success: true, data };
  if (cursor) {
    resp['cursor'] = cursor;
  }
  return resp;
}

function errorResponse(code: keyof typeof ErrorCodes, messageOverride?: string) {
  const err = ErrorCodes[code];
  return {
    success: false,
    errorCode: err.errorCode,
    errorMessage: messageOverride ?? err.errorMessage,
  };
}

// ─── Cursor-based pagination helpers ─────────────────────────────────────────

function decodeCursor(cursorStr: string | undefined): number {
  if (!cursorStr) return 0;
  try {
    const decoded = Buffer.from(cursorStr, 'base64').toString('utf-8');
    const parsed = JSON.parse(decoded) as { offset: number };
    return typeof parsed.offset === 'number' && parsed.offset >= 0 ? parsed.offset : 0;
  } catch {
    return 0;
  }
}

function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset })).toString('base64');
}

function paginate<T>(items: T[], cursor: string | undefined, limit: number) {
  const offset = decodeCursor(cursor);
  const page = items.slice(offset, offset + limit);
  const nextOffset = offset + limit;
  const hasMore = nextOffset < items.length;
  return {
    page,
    cursor: {
      next: hasMore ? encodeCursor(nextOffset) : null,
      hasMore,
    },
  };
}

// ─── HMAC-SHA256 Auth middleware ──────────────────────────────────────────────

function hmacAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
  const apiKey = req.headers['x-api-key'] as string | undefined;
  const timestamp = req.headers['x-timestamp'] as string | undefined;
  const signature = req.headers['x-signature'] as string | undefined;

  // Check required headers
  if (!apiKey || !timestamp || !signature) {
    res.status(200).json(errorResponse('AUTH', 'Missing required auth headers: X-Api-Key, X-Timestamp, X-Signature'));
    return;
  }

  // Validate API key
  if (apiKey !== VALID_API_KEY) {
    res.status(200).json(errorResponse('AUTH', 'Invalid API key'));
    return;
  }

  // Validate timestamp is within tolerance
  const requestTime = new Date(timestamp).getTime();
  if (isNaN(requestTime)) {
    res.status(200).json(errorResponse('AUTH', 'Invalid timestamp format. Use ISO 8601.'));
    return;
  }
  const now = Date.now();
  if (Math.abs(now - requestTime) > TIMESTAMP_TOLERANCE_MS) {
    res.status(200).json(errorResponse('AUTH', 'Request timestamp is outside the 5-minute tolerance window'));
    return;
  }

  // Compute expected signature: HMAC-SHA256 of method+path+timestamp+body
  const method = req.method.toUpperCase();
  const path = req.originalUrl;
  const body = req.body ? (typeof req.body === 'string' ? req.body : JSON.stringify(req.body)) : '';
  const payload = `${method}${path}${timestamp}${body}`;

  const expectedSignature = crypto
    .createHmac('sha256', HMAC_SECRET)
    .update(payload)
    .digest('hex');

  // Timing-safe comparison to prevent timing attacks
  const sigBuffer = Buffer.from(signature, 'hex');
  const expectedBuffer = Buffer.from(expectedSignature, 'hex');
  if (sigBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(sigBuffer, expectedBuffer)) {
    res.status(200).json(errorResponse('AUTH', 'Invalid HMAC signature'));
    return;
  }

  next();
}

// ─── Route setup ─────────────────────────────────────────────────────────────

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  // All API routes require HMAC auth
  router.use('/api', hmacAuthMiddleware);

  // === ACCOUNTS ===

  router.get('/api/v1/accounts', (req: Request, res: Response) => {
    const { customerId, status, cursor } = req.query;
    const limit = Math.min(parseInt(req.query['limit'] as string) || 20, 100);

    let filtered = data.accounts;
    if (customerId) filtered = filtered.filter(a => a.customerId === customerId);
    if (status) filtered = filtered.filter(a => a.status === status);

    const result = paginate(filtered, cursor as string | undefined, limit);
    logger.info({ count: result.page.length, total: filtered.length }, 'List accounts');
    res.status(200).json(successResponse(result.page, result.cursor));
  });

  router.get('/api/v1/accounts/:accountId', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['accountId']);
    if (!account) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Account not found'));
      return;
    }
    res.status(200).json(successResponse(account));
  });

  router.get('/api/v1/accounts/:accountId/balance', (req: Request, res: Response) => {
    const account = data.accounts.find(a => a.id === req.params['accountId']);
    if (!account) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Account not found'));
      return;
    }
    res.status(200).json(successResponse({
      accountId: account.id,
      balance: account.balance,
      availableBalance: account.availableBalance,
      currency: account.currency,
      asOf: new Date().toISOString(),
    }));
  });

  // === PAYMENTS ===

  router.post('/api/v1/payments', (req: Request, res: Response) => {
    const { debitAccountId, creditorIban, creditorName, amount, currency, reference } = req.body as Record<string, unknown>;

    if (!debitAccountId || !creditorIban || !creditorName || !amount || !currency) {
      res.status(200).json(errorResponse('VALIDATION', 'Missing required fields: debitAccountId, creditorIban, creditorName, amount, currency'));
      return;
    }

    if (typeof amount !== 'number' || amount <= 0) {
      res.status(200).json(errorResponse('VALIDATION', 'Amount must be a positive number'));
      return;
    }

    const debitAccount = data.accounts.find(a => a.id === debitAccountId);
    if (!debitAccount) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Debit account not found'));
      return;
    }

    if (debitAccount.availableBalance < (amount as number)) {
      res.status(200).json(errorResponse('VALIDATION', 'Insufficient funds'));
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
    res.status(200).json(successResponse(payment));
  });

  router.get('/api/v1/payments/:paymentId', (req: Request, res: Response) => {
    const payment = data.payments.find(p => p.id === req.params['paymentId']);
    if (!payment) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Payment not found'));
      return;
    }
    res.status(200).json(successResponse(payment));
  });

  // Note: this route must be registered before /:paymentId to avoid conflicts
  router.get('/api/v1/payments/history', (req: Request, res: Response) => {
    const { accountId, cursor } = req.query;
    const limit = Math.min(parseInt(req.query['limit'] as string) || 20, 100);

    if (!accountId) {
      res.status(200).json(errorResponse('VALIDATION', 'accountId query parameter is required'));
      return;
    }

    const filtered = data.payments.filter(p => p.debitAccountId === accountId);
    const result = paginate(filtered, cursor as string | undefined, limit);
    res.status(200).json(successResponse(result.page, result.cursor));
  });

  // === CARDS ===

  router.get('/api/v1/cards', (req: Request, res: Response) => {
    const { customerId, accountId, cursor } = req.query;
    const limit = Math.min(parseInt(req.query['limit'] as string) || 20, 100);

    let filtered = data.cards;
    if (customerId) filtered = filtered.filter(c => c.customerId === customerId);
    if (accountId) filtered = filtered.filter(c => c.accountId === accountId);

    const result = paginate(filtered, cursor as string | undefined, limit);
    res.status(200).json(successResponse(result.page, result.cursor));
  });

  router.get('/api/v1/cards/:cardId', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Card not found'));
      return;
    }
    res.status(200).json(successResponse(card));
  });

  router.post('/api/v1/cards/:cardId/block', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Card not found'));
      return;
    }
    if (card.status === 'blocked') {
      res.status(200).json(errorResponse('VALIDATION', 'Card is already blocked'));
      return;
    }
    card.status = 'blocked';
    logger.info({ cardId: card.id }, 'Card blocked');
    res.status(200).json(successResponse(card));
  });

  router.post('/api/v1/cards/:cardId/unblock', (req: Request, res: Response) => {
    const card = data.cards.find(c => c.id === req.params['cardId']);
    if (!card) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Card not found'));
      return;
    }
    if (card.status !== 'blocked') {
      res.status(200).json(errorResponse('VALIDATION', 'Card is not blocked'));
      return;
    }
    card.status = 'active';
    logger.info({ cardId: card.id }, 'Card unblocked');
    res.status(200).json(successResponse(card));
  });

  // === LOANS ===

  router.get('/api/v1/loans', (req: Request, res: Response) => {
    const { customerId, cursor } = req.query;
    const limit = Math.min(parseInt(req.query['limit'] as string) || 20, 100);

    if (!customerId) {
      res.status(200).json(errorResponse('VALIDATION', 'customerId query parameter is required'));
      return;
    }

    const filtered = data.loans.filter(l => l.customerId === customerId);
    const result = paginate(filtered, cursor as string | undefined, limit);
    res.status(200).json(successResponse(result.page, result.cursor));
  });

  router.get('/api/v1/loans/:loanId', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loanId']);
    if (!loan) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Loan not found'));
      return;
    }
    res.status(200).json(successResponse(loan));
  });

  router.get('/api/v1/loans/:loanId/schedule', (req: Request, res: Response) => {
    const loan = data.loans.find(l => l.id === req.params['loanId']);
    if (!loan) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Loan not found'));
      return;
    }
    const schedule = generateRepaymentSchedule(loan);
    res.status(200).json(successResponse({ loanId: loan.id, schedule }));
  });

  // === CUSTOMER ===

  router.get('/api/v1/customers/:customerId', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Customer not found'));
      return;
    }
    res.status(200).json(successResponse(customer));
  });

  router.patch('/api/v1/customers/:customerId', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Customer not found'));
      return;
    }

    const updates = req.body as Record<string, unknown>;
    const allowedFields = ['email', 'phone', 'address'];
    const invalidFields = Object.keys(updates).filter(k => !allowedFields.includes(k));
    if (invalidFields.length > 0) {
      res.status(200).json(errorResponse('VALIDATION', `Invalid fields: ${invalidFields.join(', ')}. Allowed: ${allowedFields.join(', ')}`));
      return;
    }

    if (updates['email']) customer.email = updates['email'] as string;
    if (updates['phone']) customer.phone = updates['phone'] as string;
    if (updates['address']) customer.address = { ...customer.address, ...(updates['address'] as Record<string, string>) };

    logger.info({ customerId: customer.id }, 'Customer updated');
    res.status(200).json(successResponse(customer));
  });

  router.get('/api/v1/customers/:customerId/kyc', (req: Request, res: Response) => {
    const customer = data.customers.find(c => c.id === req.params['customerId']);
    if (!customer) {
      res.status(200).json(errorResponse('NOT_FOUND', 'Customer not found'));
      return;
    }
    res.status(200).json(successResponse({
      customerId: customer.id,
      kycStatus: customer.kycStatus,
      verifiedAt: customer.kycVerifiedAt,
    }));
  });
}

// ─── Factory & Export ────────────────────────────────────────────────────────

export function createRegionalSavings() {
  const data = generateBankData(1009);
  return createBankApp({
    config: CONFIG,
    data,
    openApiSpec: regionalSavingsSpec,
    setupRoutes,
  });
}

export { CONFIG as regionalSavingsConfig };

// Direct execution
if (process.argv[1]?.includes('regional-savings')) {
  const app = createRegionalSavings();
  startBank(app, CONFIG);
}
