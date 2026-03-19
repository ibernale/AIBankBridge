import { type Router, type Express, type Request, type Response } from 'express';
import { v4 as uuid } from 'uuid';
import { parseStringPromise } from 'xml2js';
import type pino from 'pino';
import { createBankApp, startBank } from '../../shared/base-bank.js';
import { generateBankData, generateRepaymentSchedule } from '../../shared/data-generator.js';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { centralEuroBankSpec } from './spec.js';

const CONFIG: BankConfig = {
  name: 'CentralEuroBank',
  port: 3104,
  latencyMin: 80,
  latencyMax: 200,
  failureRate: 0.02,
  rateLimitPerMinute: 80,
};

// ─── XML Helpers ────────────────────────────────────────────────────────────

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function jsonToXml(obj: unknown, rootTag?: string): string {
  if (obj === null || obj === undefined) {
    return rootTag ? `<${rootTag}/>` : '';
  }

  if (typeof obj === 'string' || typeof obj === 'number' || typeof obj === 'boolean') {
    const val = escapeXml(String(obj));
    return rootTag ? `<${rootTag}>${val}</${rootTag}>` : val;
  }

  if (Array.isArray(obj)) {
    const itemTag = rootTag ?? 'item';
    return obj.map(item => jsonToXml(item, itemTag)).join('');
  }

  if (typeof obj === 'object') {
    const inner = Object.entries(obj as Record<string, unknown>)
      .map(([key, value]) => jsonToXml(value, key))
      .join('');
    return rootTag ? `<${rootTag}>${inner}</${rootTag}>` : inner;
  }

  return '';
}

function wrapResponse(data: Record<string, unknown>): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<response>${jsonToXml(data)}</response>`;
}

function wrapError(statusCode: number, error: string, message: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<response><statusCode>${statusCode}</statusCode><error>${escapeXml(error)}</error><message>${escapeXml(message)}</message></response>`;
}

function sendXml(res: Response, data: Record<string, unknown>, statusCode: number = 200): void {
  res.status(statusCode).set('Content-Type', 'application/xml').send(wrapResponse(data));
}

function sendXmlError(res: Response, statusCode: number, error: string, message: string): void {
  res.status(statusCode).set('Content-Type', 'application/xml').send(wrapError(statusCode, error, message));
}

/**
 * Parse an XML request body. The body comes in as a string (via express.text
 * with type application/xml). Returns the parsed contents inside the
 * <request> root element as a flat key-value object.
 */
async function parseXmlBody(req: Request): Promise<Record<string, string>> {
  const raw = typeof req.body === 'string' ? req.body : '';
  if (!raw.trim()) return {};
  try {
    const parsed = await parseStringPromise(raw, { explicitArray: false, trim: true });
    // xml2js wraps everything in a root element; we expect <request>
    return (parsed?.request as Record<string, string>) ?? {};
  } catch {
    return {};
  }
}

// ─── OAuth2 Password Flow ───────────────────────────────────────────────────

const tokens = new Map<string, { scope: string; expiresAt: number; username: string }>();
const VALID_USERNAME = 'admin';
const VALID_PASSWORD = 'central-pass-2024';
const VALID_CLIENT_ID = 'central-client';
const VALID_CLIENT_SECRET = 'central-secret';

function oauthMiddleware(req: Request, res: Response, next: () => void): void {
  const auth = req.headers['authorization'];
  if (!auth?.startsWith('Bearer ')) {
    sendXmlError(res, 401, 'Unauthorized', 'Missing or invalid Bearer token');
    return;
  }
  const token = auth.slice(7);
  const tokenData = tokens.get(token);
  if (!tokenData || tokenData.expiresAt < Date.now()) {
    tokens.delete(token);
    sendXmlError(res, 401, 'Unauthorized', 'Token expired or invalid');
    return;
  }
  next();
}

function setupAuth(app: Express, _logger: pino.Logger): void {
  // OAuth token endpoint uses JSON (standard OAuth2 response), not XML
  app.post('/oauth/token', (req: Request, res: Response) => {
    const { grant_type, username, password, client_id, client_secret, scope } = req.body as Record<string, string>;

    if (grant_type !== 'password') {
      res.status(400).json({ error: 'unsupported_grant_type', error_description: 'Only grant_type=password is supported' });
      return;
    }
    if (client_id !== VALID_CLIENT_ID || client_secret !== VALID_CLIENT_SECRET) {
      res.status(401).json({ error: 'invalid_client', error_description: 'Bad client credentials' });
      return;
    }
    if (username !== VALID_USERNAME || password !== VALID_PASSWORD) {
      res.status(401).json({ error: 'invalid_grant', error_description: 'Bad username or password' });
      return;
    }

    const accessToken = uuid();
    const expiresIn = 3600;
    tokens.set(accessToken, {
      scope: scope ?? 'accounts:read payments:write cards:read loans:read customer:read customer:write',
      expiresAt: Date.now() + expiresIn * 1000,
      username,
    });

    res.json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: expiresIn,
      scope: scope ?? 'accounts:read payments:write cards:read loans:read customer:read customer:write',
    });
  });
}

// ─── RPC Routes ─────────────────────────────────────────────────────────────

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  // All /rpc/* routes require OAuth
  router.use('/rpc', oauthMiddleware);

  // === ACCOUNTS ===

  router.post('/rpc/getAccounts', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const limit = parseInt(params['limit'] as string) || 20;
    const offset = parseInt(params['offset'] as string) || 0;

    let filtered = data.accounts;
    if (params['customerId']) filtered = filtered.filter(a => a.customerId === params['customerId']);
    if (params['status']) filtered = filtered.filter(a => a.status === params['status']);

    const page = filtered.slice(offset, offset + limit);
    logger.info({ count: page.length, total: filtered.length }, 'RPC getAccounts');
    sendXml(res, { accounts: { account: page }, total: filtered.length, limit, offset });
  });

  router.post('/rpc/getAccountById', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const account = data.accounts.find(a => a.id === params['accountId']);
    if (!account) {
      sendXmlError(res, 404, 'Not Found', 'Account not found');
      return;
    }
    sendXml(res, { account });
  });

  router.post('/rpc/getAccountBalance', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const account = data.accounts.find(a => a.id === params['accountId']);
    if (!account) {
      sendXmlError(res, 404, 'Not Found', 'Account not found');
      return;
    }
    sendXml(res, {
      balance: {
        accountId: account.id,
        balance: account.balance,
        availableBalance: account.availableBalance,
        currency: account.currency,
        asOf: new Date().toISOString(),
      },
    });
  });

  // === PAYMENTS ===

  router.post('/rpc/initiatePayment', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const { debitAccountId, creditorIban, creditorName, amount, currency, reference } = params;

    if (!debitAccountId || !creditorIban || !creditorName || !amount || !currency) {
      sendXmlError(res, 400, 'Bad Request', 'Missing required fields: debitAccountId, creditorIban, creditorName, amount, currency');
      return;
    }

    const debitAccount = data.accounts.find(a => a.id === debitAccountId);
    if (!debitAccount) {
      sendXmlError(res, 404, 'Not Found', 'Debit account not found');
      return;
    }

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      sendXmlError(res, 400, 'Bad Request', 'Invalid amount');
      return;
    }
    if (debitAccount.availableBalance < numAmount) {
      sendXmlError(res, 422, 'Unprocessable Entity', 'Insufficient funds');
      return;
    }

    const payment = {
      id: uuid(),
      debitAccountId,
      creditAccountId: uuid(),
      creditorIban,
      creditorName,
      amount: numAmount,
      currency,
      reference: reference ?? '',
      status: 'processing' as const,
      createdAt: new Date().toISOString(),
      executedAt: null,
      failureReason: null,
    };

    data.payments.push(payment);
    debitAccount.availableBalance -= numAmount;
    logger.info({ paymentId: payment.id, amount: numAmount }, 'RPC initiatePayment');
    sendXml(res, { payment });
  });

  router.post('/rpc/getPaymentStatus', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const payment = data.payments.find(p => p.id === params['paymentId']);
    if (!payment) {
      sendXmlError(res, 404, 'Not Found', 'Payment not found');
      return;
    }
    sendXml(res, { payment });
  });

  router.post('/rpc/getPaymentHistory', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const accountId = params['accountId'];
    const limit = parseInt(params['limit'] as string) || 20;
    const offset = parseInt(params['offset'] as string) || 0;

    if (!accountId) {
      sendXmlError(res, 400, 'Bad Request', 'accountId is required');
      return;
    }

    const filtered = data.payments.filter(p => p.debitAccountId === accountId);
    const page = filtered.slice(offset, offset + limit);
    sendXml(res, { payments: { payment: page }, total: filtered.length });
  });

  // === CARDS ===

  router.post('/rpc/getCards', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    let filtered = data.cards;
    if (params['customerId']) filtered = filtered.filter(c => c.customerId === params['customerId']);
    if (params['accountId']) filtered = filtered.filter(c => c.accountId === params['accountId']);
    sendXml(res, { cards: { card: filtered } });
  });

  router.post('/rpc/getCardById', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const card = data.cards.find(c => c.id === params['cardId']);
    if (!card) {
      sendXmlError(res, 404, 'Not Found', 'Card not found');
      return;
    }
    sendXml(res, { card });
  });

  router.post('/rpc/blockCard', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const card = data.cards.find(c => c.id === params['cardId']);
    if (!card) {
      sendXmlError(res, 404, 'Not Found', 'Card not found');
      return;
    }
    card.status = 'blocked';
    logger.info({ cardId: card.id }, 'RPC blockCard');
    sendXml(res, { card });
  });

  router.post('/rpc/unblockCard', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const card = data.cards.find(c => c.id === params['cardId']);
    if (!card) {
      sendXmlError(res, 404, 'Not Found', 'Card not found');
      return;
    }
    card.status = 'active';
    logger.info({ cardId: card.id }, 'RPC unblockCard');
    sendXml(res, { card });
  });

  // === LOANS ===

  router.post('/rpc/getLoans', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    if (!params['customerId']) {
      sendXmlError(res, 400, 'Bad Request', 'customerId is required');
      return;
    }
    const filtered = data.loans.filter(l => l.customerId === params['customerId']);
    sendXml(res, { loans: { loan: filtered } });
  });

  router.post('/rpc/getLoanById', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const loan = data.loans.find(l => l.id === params['loanId']);
    if (!loan) {
      sendXmlError(res, 404, 'Not Found', 'Loan not found');
      return;
    }
    sendXml(res, { loan });
  });

  router.post('/rpc/getLoanSchedule', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const loan = data.loans.find(l => l.id === params['loanId']);
    if (!loan) {
      sendXmlError(res, 404, 'Not Found', 'Loan not found');
      return;
    }
    const schedule = generateRepaymentSchedule(loan);
    sendXml(res, { loanId: loan.id, schedule: { installment: schedule } });
  });

  // === CUSTOMER ===

  router.post('/rpc/getCustomerProfile', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const customer = data.customers.find(c => c.id === params['customerId']);
    if (!customer) {
      sendXmlError(res, 404, 'Not Found', 'Customer not found');
      return;
    }
    sendXml(res, { customer });
  });

  router.post('/rpc/updateCustomerProfile', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const customer = data.customers.find(c => c.id === params['customerId']);
    if (!customer) {
      sendXmlError(res, 404, 'Not Found', 'Customer not found');
      return;
    }
    if (params['email']) customer.email = params['email'];
    if (params['phone']) customer.phone = params['phone'];
    // Address may come as nested XML; xml2js parses it as an object
    if (params['address'] && typeof params['address'] === 'object') {
      const addr = params['address'] as unknown as Record<string, string>;
      if (addr['street']) customer.address.street = addr['street'];
      if (addr['city']) customer.address.city = addr['city'];
      if (addr['postalCode']) customer.address.postalCode = addr['postalCode'];
      if (addr['country']) customer.address.country = addr['country'];
    }
    logger.info({ customerId: customer.id }, 'RPC updateCustomerProfile');
    sendXml(res, { customer });
  });

  router.post('/rpc/getCustomerKyc', async (req: Request, res: Response) => {
    const params = await parseXmlBody(req);
    const customer = data.customers.find(c => c.id === params['customerId']);
    if (!customer) {
      sendXmlError(res, 404, 'Not Found', 'Customer not found');
      return;
    }
    sendXml(res, {
      kyc: {
        customerId: customer.id,
        kycStatus: customer.kycStatus,
        verifiedAt: customer.kycVerifiedAt,
      },
    });
  });
}

// ─── Factory & Startup ──────────────────────────────────────────────────────

export function createCentralEuroBank() {
  const data = generateBankData(1004);
  return createBankApp({
    config: CONFIG,
    data,
    openApiSpec: centralEuroBankSpec,
    setupRoutes,
    setupAuth,
  });
}

export { CONFIG as centralEuroBankConfig };

// Direct execution
if (process.argv[1]?.includes('central-euro-bank')) {
  const app = createCentralEuroBank();
  startBank(app, CONFIG);
}
