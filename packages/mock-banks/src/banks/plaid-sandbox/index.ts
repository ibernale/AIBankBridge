import type { Router } from 'express';
import type pino from 'pino';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { createBankApp } from '../../shared/base-bank.js';
import { openApiSpec } from './spec.js';
import { generateBankData } from '../../shared/data-generator.js';

/**
 * Plaid Sandbox Bank — Proxy to Plaid's sandbox API.
 *
 * When PLAID_CLIENT_ID + PLAID_SECRET are set, routes proxy to sandbox.plaid.com.
 * Otherwise, returns realistic mock data matching Plaid's response format.
 */

const PLAID_BASE = 'https://sandbox.plaid.com';
const PLAID_CLIENT = process.env['PLAID_CLIENT_ID'];
const PLAID_SECRET = process.env['PLAID_SECRET'];

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  const useProxy = !!(PLAID_CLIENT && PLAID_SECRET);
  if (useProxy) {
    logger.info('Plaid sandbox: LIVE PROXY MODE');
  } else {
    logger.info('Plaid sandbox: MOCK MODE');
  }

  // POST /api/v1/accounts/get
  router.post('/api/v1/accounts/get', async (_req, res) => {
    if (useProxy) {
      const result = await fetch(`${PLAID_BASE}/accounts/get`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: PLAID_CLIENT, secret: PLAID_SECRET, access_token: _req.body?.access_token }),
      });
      return res.status(result.status).json(await result.json());
    }
    const accounts = data.accounts.map(a => ({
      account_id: a.id, name: a.name, type: a.accountType === 'checking' ? 'depository' : a.accountType,
      subtype: a.accountType, mask: a.iban.slice(-4),
      balances: { current: a.balance, available: a.availableBalance, iso_currency_code: a.currency },
    }));
    res.json({ accounts, item: { institution_id: 'ins_plaid_sandbox' }, request_id: crypto.randomUUID() });
  });

  // POST /api/v1/accounts/balance/get
  router.post('/api/v1/accounts/balance/get', async (_req, res) => {
    if (useProxy) {
      const result = await fetch(`${PLAID_BASE}/accounts/balance/get`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: PLAID_CLIENT, secret: PLAID_SECRET, access_token: _req.body?.access_token }),
      });
      return res.status(result.status).json(await result.json());
    }
    const accounts = data.accounts.map(a => ({
      account_id: a.id, name: a.name,
      balances: { current: a.balance, available: a.availableBalance, iso_currency_code: a.currency },
    }));
    res.json({ accounts, request_id: crypto.randomUUID() });
  });

  // POST /api/v1/transactions/get
  router.post('/api/v1/transactions/get', async (_req, res) => {
    if (useProxy) {
      const result = await fetch(`${PLAID_BASE}/transactions/get`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: PLAID_CLIENT, secret: PLAID_SECRET, access_token: _req.body?.access_token, start_date: _req.body?.start_date, end_date: _req.body?.end_date }),
      });
      return res.status(result.status).json(await result.json());
    }
    const transactions = data.payments.map(p => ({
      transaction_id: p.id, account_id: p.debitAccountId, amount: p.amount,
      date: p.createdAt.slice(0, 10), name: p.creditorName || p.reference,
      category: ['Transfer', 'Payment'], iso_currency_code: p.currency,
    }));
    res.json({ accounts: [], transactions, total_transactions: transactions.length, request_id: crypto.randomUUID() });
  });

  // POST /api/v1/institutions/get_by_id
  router.post('/api/v1/institutions/get_by_id', async (_req, res) => {
    res.json({
      institution: { institution_id: 'ins_plaid_sandbox', name: 'Plaid Sandbox Bank', country_codes: ['US'], products: ['auth', 'transactions', 'balance', 'identity'] },
      request_id: crypto.randomUUID(),
    });
  });

  // POST /api/v1/identity/get
  router.post('/api/v1/identity/get', async (_req, res) => {
    if (useProxy) {
      const result = await fetch(`${PLAID_BASE}/identity/get`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: PLAID_CLIENT, secret: PLAID_SECRET, access_token: _req.body?.access_token }),
      });
      return res.status(result.status).json(await result.json());
    }
    const c = data.customers[0]!;
    res.json({
      accounts: [{ account_id: data.accounts[0]?.id, owners: [{ names: [`${c.firstName} ${c.lastName}`], emails: [{ data: c.email, primary: true }], phone_numbers: [{ data: c.phone, primary: true }] }] }],
      request_id: crypto.randomUUID(),
    });
  });
}

const config: BankConfig = {
  name: 'Plaid Sandbox',
  port: 3112,
  latencyMin: 100,
  latencyMax: 400,
  failureRate: 0,
  rateLimitPerMinute: 50,
};

export const plaidSandbox = createBankApp({
  config,
  data: generateBankData(3),
  openApiSpec: openApiSpec as unknown as Record<string, unknown>,
  setupRoutes,
});

export { config };
