import type { IntentAnalysis } from '../types.js';

// --- Intent Analysis Golden Dataset ---

export interface IntentTestCase {
  input: string;
  expected: {
    toolName: string;
    semanticConcept: string;
    hasInputFields: boolean;
    hasOutputFields: boolean;
  };
}

export const INTENT_TEST_CASES: IntentTestCase[] = [
  {
    input: 'List all accounts for a customer',
    expected: { toolName: 'list_accounts', semanticConcept: 'accounts', hasInputFields: true, hasOutputFields: true },
  },
  {
    input: 'Get balance of an account',
    expected: { toolName: 'get_balance', semanticConcept: 'accounts', hasInputFields: true, hasOutputFields: true },
  },
  {
    input: 'Initiate payment from one account to another',
    expected: { toolName: 'make_payment', semanticConcept: 'payments', hasInputFields: true, hasOutputFields: true },
  },
  {
    input: 'Get payment status',
    expected: { toolName: 'get_payment_status', semanticConcept: 'payments', hasInputFields: true, hasOutputFields: true },
  },
  {
    input: 'List cards for customer',
    expected: { toolName: 'list_cards', semanticConcept: 'cards', hasInputFields: true, hasOutputFields: true },
  },
  {
    input: 'Block card to prevent transactions',
    expected: { toolName: 'block_card', semanticConcept: 'cards', hasInputFields: true, hasOutputFields: true },
  },
  {
    input: 'Get customer profile',
    expected: { toolName: 'get_customer', semanticConcept: 'customer', hasInputFields: true, hasOutputFields: true },
  },
  {
    input: 'List loans for customer',
    expected: { toolName: 'list_loans', semanticConcept: 'loans', hasInputFields: true, hasOutputFields: true },
  },
];

// --- Discovery Golden Dataset ---

export interface DiscoveryTestCase {
  bankName: string;
  categories: string[];
  endpointCount: number;
  securitySchemes: Array<{ type: string }>;
  expectedSuggestedTools: string[];
  expectedMinQualityScore: number;
}

export const DISCOVERY_TEST_CASES: DiscoveryTestCase[] = [
  {
    bankName: 'NordicBank',
    categories: ['accounts', 'payments', 'cards', 'loans', 'customer'],
    endpointCount: 17,
    securitySchemes: [{ type: 'oauth2' }],
    expectedSuggestedTools: ['list_accounts', 'get_balance', 'make_payment', 'list_cards', 'block_card', 'list_loans', 'get_customer'],
    expectedMinQualityScore: 0.6,
  },
  {
    bankName: 'PacificLedger',
    categories: ['other'],
    endpointCount: 1,
    securitySchemes: [{ type: 'apiKey' }],
    expectedSuggestedTools: [],
    expectedMinQualityScore: 0.2,
  },
  {
    bankName: 'MediterraneoBank',
    categories: ['accounts', 'payments', 'cards'],
    endpointCount: 16,
    securitySchemes: [{ type: 'apiKey' }],
    expectedSuggestedTools: ['list_accounts', 'get_balance', 'make_payment', 'list_cards', 'block_card'],
    expectedMinQualityScore: 0.6,
  },
];

// --- Mock Bank Inventory for Testing ---

export function createMockInventory(bankName: string, categories: string[], endpointCount: number, securityType: string = 'oauth2') {
  const endpoints = [];
  const categoryEndpoints: Record<string, Array<{ path: string; method: string; summary: string }>> = {
    accounts: [
      { path: '/api/v1/accounts', method: 'GET', summary: 'List all accounts' },
      { path: '/api/v1/accounts/{accountId}/balance', method: 'GET', summary: 'Get account balance' },
    ],
    payments: [
      { path: '/api/v1/payments', method: 'POST', summary: 'Initiate a payment' },
      { path: '/api/v1/payments/{paymentId}', method: 'GET', summary: 'Get payment status' },
    ],
    cards: [
      { path: '/api/v1/cards', method: 'GET', summary: 'List cards' },
      { path: '/api/v1/cards/{cardId}/block', method: 'POST', summary: 'Block a card' },
    ],
    loans: [
      { path: '/api/v1/loans', method: 'GET', summary: 'List loans' },
    ],
    customer: [
      { path: '/api/v1/customers/{customerId}', method: 'GET', summary: 'Get customer profile' },
    ],
  };

  for (const cat of categories) {
    const catEps = categoryEndpoints[cat] ?? [];
    for (const ep of catEps) {
      endpoints.push({
        path: ep.path,
        method: ep.method,
        summary: ep.summary,
        description: ep.summary,
        tags: [cat],
        semanticCategory: cat,
        securitySchemes: [],
        parameters: ep.path.includes('{') ? [{ name: ep.path.match(/\{(\w+)\}/)?.[1] ?? 'id', in: 'path' as const, required: true, type: 'string', description: '' }] : [],
        requestBodySchema: ep.method === 'POST' ? { type: 'object', properties: {} } : null,
        responseSchema: { type: 'object', properties: {} },
      });
    }
  }

  return {
    bankId: bankName.toLowerCase().replace(/\s/g, '-'),
    bankName,
    baseUrl: `http://localhost:3101`,
    specFormat: 'openapi3' as const,
    securitySchemes: [{ type: securityType, name: 'default', details: {} }],
    endpoints,
    discoveredAt: new Date().toISOString(),
    endpointCount: endpoints.length,
    categories,
  };
}
