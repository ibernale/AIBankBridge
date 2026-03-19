import type { Express, Router } from 'express';
import type pino from 'pino';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { createBankApp } from '../../shared/base-bank.js';
import { openApiSpec } from './spec.js';
import { generateBankData } from '../../shared/data-generator.js';

/**
 * PSD2 Open Banking Sandbox — Follows Berlin Group NextGenPSD2 standard.
 *
 * Includes OAuth2 token endpoint + consent management.
 * Mock mode returns realistic PSD2-format responses.
 */

// In-memory consent + token store
const consents = new Map<string, { status: string; validUntil: string; access: unknown }>();
const tokens = new Map<string, { clientId: string; expiresAt: number }>();

function setupAuth(app: Express, logger: pino.Logger): void {
  // OAuth2 token endpoint
  app.post('/oauth/token', (req, res) => {
    const { grant_type, client_id, client_secret } = req.body ?? {};
    if (grant_type !== 'client_credentials' || !client_id || !client_secret) {
      return res.status(400).json({ error: 'invalid_request' });
    }
    const accessToken = `psd2_${crypto.randomUUID().replace(/-/g, '')}`;
    tokens.set(accessToken, { clientId: client_id, expiresAt: Date.now() + 3600_000 });
    logger.info({ clientId: client_id }, 'PSD2: Token issued');
    res.json({ access_token: accessToken, token_type: 'Bearer', expires_in: 3600, scope: 'accounts payments' });
  });

  // Bearer token validation middleware for API routes
  app.use('/api/v1', (req, res, next) => {
    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer ')) {
      return res.status(401).json({ tppMessages: [{ category: 'ERROR', code: 'TOKEN_INVALID', text: 'Bearer token required' }] });
    }
    const token = auth.slice(7);
    const tokenData = tokens.get(token);
    if (!tokenData || tokenData.expiresAt < Date.now()) {
      return res.status(401).json({ tppMessages: [{ category: 'ERROR', code: 'TOKEN_EXPIRED', text: 'Token expired' }] });
    }
    next();
  });
}

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  logger.info('PSD2 sandbox: MOCK MODE (Berlin Group NextGenPSD2)');

  // POST /api/v1/consents — Create consent
  router.post('/api/v1/consents', (req, res) => {
    const consentId = `consent-${crypto.randomUUID().slice(0, 8)}`;
    const validUntil = req.body?.validUntil ?? new Date(Date.now() + 90 * 86400_000).toISOString().slice(0, 10);
    consents.set(consentId, { status: 'valid', validUntil, access: req.body?.access ?? {} });
    logger.info({ consentId }, 'PSD2: Consent created');
    res.status(201).json({ consentId, consentStatus: 'valid', validUntil, _links: { scaRedirect: { href: `https://sandbox.bank.example/authorize?consent=${consentId}` } } });
  });

  // GET /api/v1/accounts — List accounts (requires Consent-ID)
  router.get('/api/v1/accounts', (req, res) => {
    const consentId = req.headers['consent-id'] as string;
    if (!consentId || !consents.has(consentId)) {
      return res.status(401).json({ tppMessages: [{ category: 'ERROR', code: 'CONSENT_INVALID', text: 'Valid Consent-ID header required' }] });
    }
    const accounts = data.accounts.map(a => ({
      resourceId: a.id, iban: a.iban, currency: a.currency, name: a.name, status: 'enabled',
      balances: [
        { balanceAmount: { amount: a.balance.toFixed(2), currency: a.currency }, balanceType: 'closingBooked' },
        { balanceAmount: { amount: a.availableBalance.toFixed(2), currency: a.currency }, balanceType: 'expected' },
      ],
    }));
    res.json({ accounts });
  });

  // GET /api/v1/accounts/:id
  router.get('/api/v1/accounts/:accountId', (req, res) => {
    const a = data.accounts.find(a => a.id === req.params['accountId']);
    if (!a) return res.status(404).json({ tppMessages: [{ category: 'ERROR', code: 'RESOURCE_UNKNOWN' }] });
    res.json({ resourceId: a.id, iban: a.iban, currency: a.currency, name: a.name, status: 'enabled' });
  });

  // GET /api/v1/accounts/:id/balances
  router.get('/api/v1/accounts/:accountId/balances', (req, res) => {
    const a = data.accounts.find(a => a.id === req.params['accountId']);
    if (!a) return res.status(404).json({ tppMessages: [{ category: 'ERROR', code: 'RESOURCE_UNKNOWN' }] });
    res.json({
      account: { iban: a.iban },
      balances: [
        { balanceAmount: { amount: a.balance.toFixed(2), currency: a.currency }, balanceType: 'closingBooked' },
        { balanceAmount: { amount: a.availableBalance.toFixed(2), currency: a.currency }, balanceType: 'expected' },
      ],
    });
  });

  // GET /api/v1/accounts/:id/transactions
  router.get('/api/v1/accounts/:accountId/transactions', (req, res) => {
    const accountPayments = data.payments.filter(p => p.debitAccountId === req.params['accountId'] || p.creditAccountId === req.params['accountId']);
    const booked = accountPayments.filter(p => p.status === 'completed').map(p => ({
      transactionId: p.id, bookingDate: p.executedAt?.slice(0, 10) ?? p.createdAt.slice(0, 10),
      transactionAmount: { amount: p.amount.toFixed(2), currency: p.currency },
      creditorName: p.creditorName, creditorAccount: { iban: p.creditorIban },
      remittanceInformationUnstructured: p.reference,
    }));
    const pending = accountPayments.filter(p => p.status === 'pending').map(p => ({
      transactionId: p.id, valueDate: p.createdAt.slice(0, 10),
      transactionAmount: { amount: p.amount.toFixed(2), currency: p.currency },
      creditorName: p.creditorName,
    }));
    res.json({ account: { iban: data.accounts.find(a => a.id === req.params['accountId'])?.iban }, transactions: { booked, pending } });
  });

  // POST /api/v1/payments/sepa-credit-transfers — Initiate SEPA payment
  router.post('/api/v1/payments/sepa-credit-transfers', (req, res) => {
    const paymentId = `pmt-${crypto.randomUUID().slice(0, 8)}`;
    logger.info({ paymentId, amount: req.body?.instructedAmount }, 'PSD2: SEPA payment initiated');
    res.status(201).json({
      paymentId, transactionStatus: 'RCVD',
      _links: { scaRedirect: { href: `https://sandbox.bank.example/authorize?payment=${paymentId}` }, self: { href: `/api/v1/payments/sepa-credit-transfers/${paymentId}` } },
    });
  });
}

const config: BankConfig = {
  name: 'PSD2 Open Banking Sandbox',
  port: 3113,
  latencyMin: 80,
  latencyMax: 300,
  failureRate: 0,
  rateLimitPerMinute: 60,
};

export const psd2Sandbox = createBankApp({
  config,
  data: generateBankData(4),
  openApiSpec: openApiSpec as unknown as Record<string, unknown>,
  setupRoutes,
  setupAuth,
});

export { config };
