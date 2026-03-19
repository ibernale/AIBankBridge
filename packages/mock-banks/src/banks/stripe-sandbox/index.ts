import type { Router } from 'express';
import type pino from 'pino';
import type { BankDataSet } from '../../shared/data-generator.js';
import type { BankConfig } from '../../shared/types.js';
import { createBankApp } from '../../shared/base-bank.js';
import { openApiSpec } from './spec.js';
import { generateBankData } from '../../shared/data-generator.js';

/**
 * Stripe Sandbox Bank — Proxy to Stripe's test API.
 *
 * When STRIPE_TEST_KEY is set, routes proxy to https://api.stripe.com/v1/.
 * Otherwise, returns realistic mock data matching Stripe's response format.
 */

const STRIPE_BASE = 'https://api.stripe.com/v1';
const STRIPE_KEY = process.env['STRIPE_TEST_KEY'];

async function proxyToStripe(path: string, method: string, apiKey: string, body?: string): Promise<{ status: number; data: unknown }> {
  const headers: Record<string, string> = {
    'Authorization': `Bearer ${apiKey}`,
    'Stripe-Version': '2024-12-18.acacia',
  };
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';

  const res = await fetch(`${STRIPE_BASE}${path}`, { method, headers, body });
  const data = await res.json();
  return { status: res.status, data };
}

function setupRoutes(router: Router, data: BankDataSet, logger: pino.Logger): void {
  const useProxy = !!STRIPE_KEY;
  if (useProxy) {
    logger.info('Stripe sandbox: LIVE PROXY MODE (STRIPE_TEST_KEY set)');
  } else {
    logger.info('Stripe sandbox: MOCK MODE (no STRIPE_TEST_KEY)');
  }

  // GET /api/v1/balance
  router.get('/api/v1/balance', async (req, res) => {
    if (useProxy) {
      const apiKey = req.headers.authorization?.replace('Bearer ', '') ?? STRIPE_KEY!;
      const result = await proxyToStripe('/balance', 'GET', apiKey);
      return res.status(result.status).json(result.data);
    }
    // Mock response in Stripe format
    const totalBalance = data.accounts.reduce((sum, a) => sum + a.balance, 0);
    res.json({
      object: 'balance',
      available: [{ amount: Math.round(totalBalance * 100), currency: 'usd' }],
      pending: [{ amount: 0, currency: 'usd' }],
    });
  });

  // GET /api/v1/customers
  router.get('/api/v1/customers', async (req, res) => {
    if (useProxy) {
      const apiKey = req.headers.authorization?.replace('Bearer ', '') ?? STRIPE_KEY!;
      const result = await proxyToStripe(`/customers?limit=${req.query['limit'] ?? 10}`, 'GET', apiKey);
      return res.status(result.status).json(result.data);
    }
    const customers = data.customers.map(c => ({
      id: `cus_${c.id}`, object: 'customer', email: c.email, name: `${c.firstName} ${c.lastName}`,
      created: Math.floor(new Date(c.createdAt).getTime() / 1000), currency: 'usd',
    }));
    res.json({ object: 'list', data: customers, has_more: false });
  });

  // GET /api/v1/customers/:id
  router.get('/api/v1/customers/:customerId', async (req, res) => {
    if (useProxy) {
      const apiKey = req.headers.authorization?.replace('Bearer ', '') ?? STRIPE_KEY!;
      const result = await proxyToStripe(`/customers/${req.params['customerId']}`, 'GET', apiKey);
      return res.status(result.status).json(result.data);
    }
    const c = data.customers.find(c => c.id === req.params['customerId'] || `cus_${c.id}` === req.params['customerId']);
    if (!c) return res.status(404).json({ error: { type: 'invalid_request_error', message: 'No such customer' } });
    res.json({ id: `cus_${c.id}`, object: 'customer', email: c.email, name: `${c.firstName} ${c.lastName}` });
  });

  // GET /api/v1/payment_intents
  router.get('/api/v1/payment_intents', async (req, res) => {
    if (useProxy) {
      const apiKey = req.headers.authorization?.replace('Bearer ', '') ?? STRIPE_KEY!;
      const result = await proxyToStripe(`/payment_intents?limit=${req.query['limit'] ?? 10}`, 'GET', apiKey);
      return res.status(result.status).json(result.data);
    }
    const intents = data.payments.map(p => ({
      id: `pi_${p.id}`, object: 'payment_intent', amount: Math.round(p.amount * 100),
      currency: p.currency.toLowerCase(), status: p.status === 'completed' ? 'succeeded' : p.status,
      customer: `cus_${p.debitAccountId}`,
    }));
    res.json({ object: 'list', data: intents, has_more: false });
  });

  // GET /api/v1/charges
  router.get('/api/v1/charges', async (req, res) => {
    if (useProxy) {
      const apiKey = req.headers.authorization?.replace('Bearer ', '') ?? STRIPE_KEY!;
      const result = await proxyToStripe(`/charges?limit=${req.query['limit'] ?? 10}`, 'GET', apiKey);
      return res.status(result.status).json(result.data);
    }
    const charges = data.payments.filter(p => p.status === 'completed').map(p => ({
      id: `ch_${p.id}`, object: 'charge', amount: Math.round(p.amount * 100),
      currency: p.currency.toLowerCase(), status: 'succeeded', paid: true,
    }));
    res.json({ object: 'list', data: charges, has_more: false });
  });

  // GET /api/v1/charges/:id
  router.get('/api/v1/charges/:chargeId', async (req, res) => {
    if (useProxy) {
      const apiKey = req.headers.authorization?.replace('Bearer ', '') ?? STRIPE_KEY!;
      const result = await proxyToStripe(`/charges/${req.params['chargeId']}`, 'GET', apiKey);
      return res.status(result.status).json(result.data);
    }
    const p = data.payments.find(p => p.id === req.params['chargeId'] || `ch_${p.id}` === req.params['chargeId']);
    if (!p) return res.status(404).json({ error: { type: 'invalid_request_error', message: 'No such charge' } });
    res.json({ id: `ch_${p.id}`, object: 'charge', amount: Math.round(p.amount * 100), currency: p.currency.toLowerCase(), status: 'succeeded', paid: true });
  });
}

const config: BankConfig = {
  name: 'Stripe Sandbox',
  port: 3111,
  latencyMin: 50,
  latencyMax: 200,
  failureRate: 0,
  rateLimitPerMinute: 100,
};

export const stripeSandbox = createBankApp({
  config,
  data: generateBankData(5),
  openApiSpec: openApiSpec as unknown as Record<string, unknown>,
  setupRoutes,
});

export { config };
