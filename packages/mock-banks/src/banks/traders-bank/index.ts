import { type Router, type Express, type Request, type Response } from 'express';
import { v4 as uuid } from 'uuid';
import type pino from 'pino';
import { createBankApp, startBank } from '../../shared/base-bank.js';
import { generateBankData, generateRepaymentSchedule } from '../../shared/data-generator.js';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { tradersBankSpec } from './spec.js';

// ── Config ──────────────────────────────────────────────────────────────────

const CONFIG: BankConfig = {
  name: 'TradersBank',
  port: 3110,
  latencyMin: 40,
  latencyMax: 120,
  failureRate: 0.02,
  rateLimitPerMinute: 120,
};

// ── Auth constants ──────────────────────────────────────────────────────────

const VALID_API_KEY = 'traders-key-2024';
const TIMESTAMP_WINDOW_MS = 5_000;

// ── Supported currencies ────────────────────────────────────────────────────

const SUPPORTED_CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'JPY'] as const;
type Currency = (typeof SUPPORTED_CURRENCIES)[number];

// ── FX rate generation (session-stable) ─────────────────────────────────────

// Base rates relative to EUR — used as anchors. Actual rates are derived with
// a small random spread that stays constant for the lifetime of the process.
const BASE_RATES: Record<Currency, number> = {
  EUR: 1.0,
  USD: 1.0856,
  GBP: 0.8592,
  CHF: 0.9431,
  SEK: 11.4215,
  NOK: 11.7032,
  JPY: 162.48,
};

// Generate session-stable spread using a simple seeded PRNG
function seededRandom(seed: number): number {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

const SESSION_SEED = Date.now();

// Pre-compute session-stable rates for every pair
const fxRateCache = new Map<string, number>();

function getPairKey(from: string, to: string): string {
  return `${from}/${to}`;
}

function getFxRate(from: string, to: string): number {
  if (from === to) return 1;
  const key = getPairKey(from, to);
  const cached = fxRateCache.get(key);
  if (cached !== undefined) return cached;

  // Derive rate: convert from -> EUR -> to, then apply a session-stable micro-spread
  const fromBase = BASE_RATES[from as Currency] ?? 1;
  const toBase = BASE_RATES[to as Currency] ?? 1;
  const rawRate = toBase / fromBase;

  // Apply a +-0.3 % spread that's stable for this session + pair
  const pairSeed = SESSION_SEED + from.charCodeAt(0) * 100 + to.charCodeAt(0);
  const spread = 1 + (seededRandom(pairSeed) - 0.5) * 0.006;
  const rate = parseFloat((rawRate * spread).toFixed(6));

  fxRateCache.set(key, rate);
  // Also store the inverse
  fxRateCache.set(getPairKey(to, from), parseFloat((1 / rate).toFixed(6)));

  return rate;
}

// ── FX quote store ──────────────────────────────────────────────────────────

interface FxQuote {
  quoteId: string;
  from: string;
  to: string;
  amount: number;
  rate: number;
  convertedAmount: number;
  validUntil: string; // ISO
}

const fxQuotes = new Map<string, FxQuote>();
const FX_QUOTE_TTL_MS = 30_000; // 30 seconds

// ── Auth middleware ──────────────────────────────────────────────────────────

function apiKeyTimestampAuth(req: Request, res: Response, next: () => void): void {
  // Validate API key
  const apiKey = req.headers['x-api-key'] as string | undefined;
  if (!apiKey || apiKey !== VALID_API_KEY) {
    res.status(401).json({ error: 'Unauthorized', message: 'Invalid or missing API key' });
    return;
  }

  // Validate request timestamp
  const timestamp = req.headers['x-request-timestamp'] as string | undefined;
  if (!timestamp) {
    res.status(401).json({ error: 'Unauthorized', message: 'Missing X-Request-Timestamp header' });
    return;
  }

  const requestTime = new Date(timestamp).getTime();
  if (isNaN(requestTime)) {
    res.status(401).json({ error: 'Unauthorized', message: 'Invalid timestamp format. Use ISO 8601.' });
    return;
  }

  const drift = Math.abs(Date.now() - requestTime);
  if (drift > TIMESTAMP_WINDOW_MS) {
    res.status(401).json({
      error: 'Unauthorized',
      message: `Request timestamp is ${Math.round(drift / 1000)}s away from server time. Maximum allowed drift is ${TIMESTAMP_WINDOW_MS / 1000}s.`,
    });
    return;
  }

  next();
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function isSupportedCurrency(c: string): c is Currency {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(c);
}

// ── Routes ──────────────────────────────────────────────────────────────────

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  // All /api routes require API key + timestamp auth
  router.use('/api', apiKeyTimestampAuth);

  // ═══════════════════════════════════════════════════════════════════════════
  // ACCOUNTS
  // ═══════════════════════════════════════════════════════════════════════════

  router.get('/api/v1/accounts', (req: Request, res: Response) => {
    const { customerId, status, currency } = req.query;
    const limit = parseInt(req.query['limit'] as string) || 20;
    const offset = parseInt(req.query['offset'] as string) || 0;

    let filtered = data.accounts;
    if (customerId) filtered = filtered.filter(a => a.customerId === customerId);
    if (status) filtered = filtered.filter(a => a.status === status);
    if (currency) filtered = filtered.filter(a => a.currency === currency);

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

  // ═══════════════════════════════════════════════════════════════════════════
  // FX — Rates & Quotes
  // ═══════════════════════════════════════════════════════════════════════════

  router.get('/api/v1/fx/rates', (req: Request, res: Response) => {
    const from = (req.query['from'] as string ?? '').toUpperCase();
    const to = (req.query['to'] as string ?? '').toUpperCase();

    if (!from || !to) {
      res.status(400).json({ error: 'Bad Request', message: 'Both "from" and "to" query parameters are required' });
      return;
    }
    if (!isSupportedCurrency(from) || !isSupportedCurrency(to)) {
      res.status(400).json({ error: 'Bad Request', message: `Unsupported currency. Supported: ${SUPPORTED_CURRENCIES.join(', ')}` });
      return;
    }
    if (from === to) {
      res.status(400).json({ error: 'Bad Request', message: '"from" and "to" must be different currencies' });
      return;
    }

    const rate = getFxRate(from, to);
    const validUntil = new Date(Date.now() + 60_000).toISOString(); // valid 60s
    logger.info({ from, to, rate }, 'FX rate requested');
    res.json({ from, to, rate, validUntil });
  });

  router.post('/api/v1/fx/quote', (req: Request, res: Response) => {
    const { from, to, amount } = req.body as Record<string, unknown>;

    if (!from || !to || amount == null) {
      res.status(400).json({ error: 'Bad Request', message: 'Fields "from", "to", and "amount" are required' });
      return;
    }

    const fromStr = (from as string).toUpperCase();
    const toStr = (to as string).toUpperCase();
    const amountNum = Number(amount);

    if (!isSupportedCurrency(fromStr) || !isSupportedCurrency(toStr)) {
      res.status(400).json({ error: 'Bad Request', message: `Unsupported currency. Supported: ${SUPPORTED_CURRENCIES.join(', ')}` });
      return;
    }
    if (fromStr === toStr) {
      res.status(400).json({ error: 'Bad Request', message: '"from" and "to" must be different currencies' });
      return;
    }
    if (isNaN(amountNum) || amountNum <= 0) {
      res.status(400).json({ error: 'Bad Request', message: '"amount" must be a positive number' });
      return;
    }

    const rate = getFxRate(fromStr, toStr);
    const convertedAmount = parseFloat((amountNum * rate).toFixed(2));
    const validUntil = new Date(Date.now() + FX_QUOTE_TTL_MS).toISOString();
    const quoteId = uuid();

    const quote: FxQuote = { quoteId, from: fromStr, to: toStr, amount: amountNum, rate, convertedAmount, validUntil };
    fxQuotes.set(quoteId, quote);

    // Auto-expire after TTL
    setTimeout(() => fxQuotes.delete(quoteId), FX_QUOTE_TTL_MS);

    logger.info({ quoteId, from: fromStr, to: toStr, amount: amountNum, rate, convertedAmount }, 'FX quote issued');
    res.json(quote);
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // PAYMENTS
  // ═══════════════════════════════════════════════════════════════════════════

  router.post('/api/v1/payments', (req: Request, res: Response) => {
    const { debitAccountId, creditorIban, creditorName, amount, currency, destinationCurrency, fxQuoteId, reference } =
      req.body as Record<string, unknown>;

    if (!debitAccountId || !creditorIban || !creditorName || !amount || !currency) {
      res.status(400).json({ error: 'Bad Request', message: 'Missing required fields: debitAccountId, creditorIban, creditorName, amount, currency' });
      return;
    }

    const debitAccount = data.accounts.find(a => a.id === debitAccountId);
    if (!debitAccount) {
      res.status(404).json({ error: 'Not Found', message: 'Debit account not found' });
      return;
    }

    const amountNum = Number(amount);
    const sourceCurrency = debitAccount.currency;
    const destCurrency = ((destinationCurrency as string) ?? sourceCurrency).toUpperCase();
    const isCrossCurrency = sourceCurrency.toUpperCase() !== destCurrency;

    let appliedRate: number | null = null;
    let convertedAmount: number | null = null;
    let usedQuoteId: string | null = null;

    if (isCrossCurrency) {
      // Cross-currency: require fxQuoteId
      if (!fxQuoteId) {
        res.status(422).json({ error: 'Unprocessable Entity', message: 'FX quote required for cross-currency payments' });
        return;
      }

      const quote = fxQuotes.get(fxQuoteId as string);
      if (!quote) {
        res.status(422).json({ error: 'Unprocessable Entity', message: 'FX quote not found or already used' });
        return;
      }

      // Check quote is still valid
      if (new Date(quote.validUntil).getTime() < Date.now()) {
        fxQuotes.delete(fxQuoteId as string);
        res.status(422).json({ error: 'Unprocessable Entity', message: 'FX quote has expired. Please request a new quote.' });
        return;
      }

      // Validate quote matches the payment
      if (quote.from.toUpperCase() !== sourceCurrency.toUpperCase() || quote.to.toUpperCase() !== destCurrency) {
        res.status(422).json({ error: 'Unprocessable Entity', message: 'FX quote currency pair does not match payment currencies' });
        return;
      }

      appliedRate = quote.rate;
      convertedAmount = parseFloat((amountNum * quote.rate).toFixed(2));
      usedQuoteId = quote.quoteId;

      // Consume the quote (one-time use)
      fxQuotes.delete(fxQuoteId as string);
    }

    // Check sufficient funds (always in source currency)
    if (debitAccount.availableBalance < amountNum) {
      res.status(422).json({ error: 'Unprocessable Entity', message: 'Insufficient funds' });
      return;
    }

    const payment = {
      id: uuid(),
      debitAccountId: debitAccountId as string,
      creditAccountId: uuid(),
      creditorIban: creditorIban as string,
      creditorName: creditorName as string,
      amount: amountNum,
      currency: (currency as string).toUpperCase(),
      destinationCurrency: destCurrency,
      fxQuoteId: usedQuoteId,
      fxRate: appliedRate,
      convertedAmount,
      reference: (reference as string) ?? '',
      status: 'processing' as const,
      createdAt: new Date().toISOString(),
      executedAt: null,
      failureReason: null,
    };

    data.payments.push(payment as any);
    debitAccount.availableBalance -= amountNum;
    logger.info(
      { paymentId: payment.id, amount: amountNum, crossCurrency: isCrossCurrency, fxRate: appliedRate },
      'Payment initiated',
    );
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

  // ═══════════════════════════════════════════════════════════════════════════
  // CARDS
  // ═══════════════════════════════════════════════════════════════════════════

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

  // ═══════════════════════════════════════════════════════════════════════════
  // LOANS
  // ═══════════════════════════════════════════════════════════════════════════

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

  // ═══════════════════════════════════════════════════════════════════════════
  // CUSTOMER
  // ═══════════════════════════════════════════════════════════════════════════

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

// ── Factory & export ────────────────────────────────────────────────────────

export function createTradersBank() {
  const data = generateBankData(1010);
  return createBankApp({
    config: CONFIG,
    data,
    openApiSpec: tradersBankSpec,
    setupRoutes,
  });
}

export { CONFIG as tradersBankConfig };

// Direct execution
if (process.argv[1]?.includes('traders-bank')) {
  const app = createTradersBank();
  startBank(app, CONFIG);
}
