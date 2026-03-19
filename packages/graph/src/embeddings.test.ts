import { describe, it, expect, beforeEach } from 'vitest';
import { textToVector, cosineSimilarity, EmbeddingIndex, type EndpointDescriptor } from './embeddings.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEndpoint(overrides: Partial<EndpointDescriptor> & { id: string }): EndpointDescriptor {
  return {
    bankId: 'bank-a',
    path: '/accounts',
    method: 'GET',
    summary: '',
    tags: [],
    semanticCategory: '',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// textToVector
// ---------------------------------------------------------------------------

describe('textToVector', () => {
  it('1 - produces non-zero vectors for banking terms', () => {
    const vec = textToVector('account balance deposit');
    const sum = vec.reduce((a, b) => a + b, 0);
    expect(sum).toBeGreaterThan(0);
  });

  it('2 - produces zero vector for completely unrelated text', () => {
    // Words that do not match any vocabulary entry and are too short or unrelated
    const vec = textToVector('xyz qqq zzz');
    const sum = vec.reduce((a, b) => a + b, 0);
    expect(sum).toBe(0);
  });

  it('3 - partial matches score lower than exact matches', () => {
    const exactVec = textToVector('account');
    const partialVec = textToVector('accounts');
    // "accounts" starts with "account" so it gets a partial score;
    // "account" is an exact match and also a partial match, so it scores higher
    const accountIdx = 0; // 'account' is first in vocabulary
    expect(exactVec[accountIdx]).toBeGreaterThan(0);
    expect(partialVec[accountIdx]).toBeGreaterThan(0);
    expect(exactVec[accountIdx]!).toBeGreaterThanOrEqual(partialVec[accountIdx]!);
  });

  it('4 - vector length equals vocabulary size', () => {
    const vec = textToVector('anything');
    // Vocabulary has 56 entries (8 groups of 7-8)
    expect(vec.length).toBeGreaterThan(0);
    // All vectors should have the same length
    const vec2 = textToVector('something else');
    expect(vec.length).toBe(vec2.length);
  });

  it('5 - handles empty string without error', () => {
    const vec = textToVector('');
    expect(vec.every(v => v === 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// cosineSimilarity
// ---------------------------------------------------------------------------

describe('cosineSimilarity', () => {
  it('6 - returns 1.0 for identical vectors', () => {
    const vec = [1, 2, 3, 4, 5];
    expect(cosineSimilarity(vec, vec)).toBeCloseTo(1.0, 5);
  });

  it('7 - returns 0.0 for orthogonal vectors', () => {
    const a = [1, 0, 0];
    const b = [0, 1, 0];
    expect(cosineSimilarity(a, b)).toBeCloseTo(0.0, 5);
  });

  it('8 - returns 0 for mismatched lengths', () => {
    expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
  });

  it('9 - returns 0 when one vector is all zeros', () => {
    expect(cosineSimilarity([0, 0, 0], [1, 2, 3])).toBe(0);
  });

  it('10 - is symmetric', () => {
    const a = [1, 3, 5, 7];
    const b = [2, 4, 6, 8];
    expect(cosineSimilarity(a, b)).toBeCloseTo(cosineSimilarity(b, a), 10);
  });
});

// ---------------------------------------------------------------------------
// Semantic similarity expectations
// ---------------------------------------------------------------------------

describe('semantic similarity', () => {
  it('11 - "list accounts" is more similar to "get account balance" than to "block card"', () => {
    const query = textToVector('list accounts');
    const accountBalance = textToVector('get account balance');
    const blockCard = textToVector('block card');

    const simAccounts = cosineSimilarity(query, accountBalance);
    const simCard = cosineSimilarity(query, blockCard);

    expect(simAccounts).toBeGreaterThan(simCard);
  });

  it('12 - "initiate payment transfer" is more similar to "create payment transaction" than to "customer profile kyc"', () => {
    const query = textToVector('initiate payment transfer');
    const transfer = textToVector('create payment transaction');
    const profile = textToVector('customer profile kyc');

    const simTransfer = cosineSimilarity(query, transfer);
    const simProfile = cosineSimilarity(query, profile);

    expect(simTransfer).toBeGreaterThan(simProfile);
  });

  it('13 - "loan repayment schedule installment" is more similar to "mortgage loan repayment" than to "card freeze block"', () => {
    const query = textToVector('loan repayment schedule installment');
    const mortgage = textToVector('mortgage loan repayment');
    const cardFreeze = textToVector('card freeze block');

    const simMortgage = cosineSimilarity(query, mortgage);
    const simCard = cosineSimilarity(query, cardFreeze);

    expect(simMortgage).toBeGreaterThan(simCard);
  });
});

// ---------------------------------------------------------------------------
// EmbeddingIndex
// ---------------------------------------------------------------------------

describe('EmbeddingIndex', () => {
  let index: EmbeddingIndex;

  const accountsEndpoint = makeEndpoint({
    id: 'bank-a:get-accounts',
    bankId: 'bank-a',
    path: '/accounts',
    method: 'GET',
    summary: 'List all accounts',
    tags: ['accounts'],
    semanticCategory: 'account-management',
  });

  const balanceEndpoint = makeEndpoint({
    id: 'bank-a:get-balance',
    bankId: 'bank-a',
    path: '/accounts/{id}/balance',
    method: 'GET',
    summary: 'Get account balance',
    tags: ['accounts', 'balance'],
    semanticCategory: 'account-management',
  });

  const cardBlockEndpoint = makeEndpoint({
    id: 'bank-a:block-card',
    bankId: 'bank-a',
    path: '/cards/{id}/block',
    method: 'POST',
    summary: 'Block a card',
    tags: ['cards'],
    semanticCategory: 'card-management',
  });

  const crossBankAccounts = makeEndpoint({
    id: 'bank-b:get-accounts',
    bankId: 'bank-b',
    path: '/v2/accounts',
    method: 'GET',
    summary: 'Retrieve accounts list',
    tags: ['accounts'],
    semanticCategory: 'account-management',
  });

  const crossBankPayment = makeEndpoint({
    id: 'bank-b:create-payment',
    bankId: 'bank-b',
    path: '/payments',
    method: 'POST',
    summary: 'Initiate a payment transfer',
    tags: ['payments'],
    semanticCategory: 'payment-initiation',
  });

  beforeEach(() => {
    index = new EmbeddingIndex();
  });

  it('14 - addEndpoints indexes the correct count', () => {
    index.addEndpoints([accountsEndpoint, balanceEndpoint, cardBlockEndpoint]);
    const stats = index.getStats();
    expect(stats.totalEndpoints).toBe(3);
  });

  it('15 - search returns results sorted by descending similarity', () => {
    index.addEndpoints([accountsEndpoint, balanceEndpoint, cardBlockEndpoint]);
    const results = index.search('account balance');

    expect(results.length).toBeGreaterThan(0);
    for (let i = 1; i < results.length; i++) {
      expect(results[i - 1]!.similarity).toBeGreaterThanOrEqual(results[i]!.similarity);
    }
  });

  it('16 - findCrossBankEquivalents excludes same-bank endpoints', () => {
    index.addEndpoints([accountsEndpoint, balanceEndpoint, crossBankAccounts, crossBankPayment]);

    const equivalents = index.findCrossBankEquivalents('bank-a:get-accounts', 0.1);
    const bankIds = equivalents.map(r => r.endpoint.bankId);

    expect(bankIds.every(id => id !== 'bank-a')).toBe(true);
  });

  it('17 - findCrossBankEquivalents returns empty for unknown endpoint', () => {
    index.addEndpoints([accountsEndpoint]);
    const result = index.findCrossBankEquivalents('nonexistent');
    expect(result).toEqual([]);
  });

  it('18 - search with high minSimilarity filters out low-scoring results', () => {
    index.addEndpoints([accountsEndpoint, balanceEndpoint, cardBlockEndpoint]);
    const results = index.search('account balance', 10, 0.99);

    // With a very high threshold, few or no results should pass
    for (const r of results) {
      expect(r.similarity).toBeGreaterThanOrEqual(0.99);
    }
  });

  it('19 - search respects topK limit', () => {
    index.addEndpoints([accountsEndpoint, balanceEndpoint, cardBlockEndpoint, crossBankAccounts, crossBankPayment]);
    const results = index.search('account', 2, 0.0);
    expect(results.length).toBeLessThanOrEqual(2);
  });

  it('20 - clear removes all endpoints', () => {
    index.addEndpoints([accountsEndpoint, balanceEndpoint]);
    expect(index.getStats().totalEndpoints).toBe(2);
    index.clear();
    expect(index.getStats().totalEndpoints).toBe(0);
  });

  it('21 - getStats reports correct vector dimension', () => {
    const stats = index.getStats();
    expect(stats.vectorDimension).toBeGreaterThan(0);
    // Dimension should equal the vocabulary size
    const vec = textToVector('test');
    expect(stats.vectorDimension).toBe(vec.length);
  });

  it('22 - search on empty index returns empty array', () => {
    const results = index.search('account balance');
    expect(results).toEqual([]);
  });

  it('23 - addEndpoint overwrites duplicate IDs', () => {
    index.addEndpoint(accountsEndpoint);
    index.addEndpoint({ ...accountsEndpoint, summary: 'Updated summary' });
    expect(index.getStats().totalEndpoints).toBe(1);
  });

  it('24 - findCrossBankEquivalents ranks similar endpoints higher', () => {
    index.addEndpoints([accountsEndpoint, crossBankAccounts, crossBankPayment]);
    const equivalents = index.findCrossBankEquivalents('bank-a:get-accounts', 0.1);

    // The cross-bank accounts endpoint should rank higher than the payment endpoint
    expect(equivalents.length).toBeGreaterThanOrEqual(1);
    if (equivalents.length >= 2) {
      const accountsResult = equivalents.find(r => r.endpoint.id === 'bank-b:get-accounts');
      const paymentResult = equivalents.find(r => r.endpoint.id === 'bank-b:create-payment');
      expect(accountsResult).toBeDefined();
      expect(paymentResult).toBeDefined();
      expect(accountsResult!.similarity).toBeGreaterThan(paymentResult!.similarity);
    }
  });
});
