import { describe, it, expect, vi, beforeEach } from 'vitest';

// --------------------------------------------------------------------------
// Mock the db module
// --------------------------------------------------------------------------
vi.mock('./db.js', () => ({
  query: vi.fn(),
}));

import { query } from './db.js';
import {
  listMarketplaceConnectors,
  getMarketplaceConnector,
  publishConnector,
  installConnector,
  rateConnector,
} from './marketplace-manager.js';

const mockQuery = vi.mocked(query);

function dbRows(rows: Record<string, unknown>[]) {
  return { rows, rowCount: rows.length, command: '', oid: 0, fields: [] };
}

const SAMPLE_CONNECTOR_ROW = {
  id: 'mc-1',
  name: 'List Accounts',
  description: 'List all accounts for a bank',
  category: 'accounts',
  author_tenant_id: null,
  version: '1.0.0',
  spec_data: { openapi: '3.0.0' },
  readme: '# List Accounts',
  bank_coverage: ['santander', 'bbva'],
  is_public: true,
  downloads: 42,
  rating_avg: '4.50',
  rating_count: 10,
  tags: ['accounts', 'read'],
  created_at: '2026-01-01T00:00:00Z',
};

// --------------------------------------------------------------------------
// listMarketplaceConnectors
// --------------------------------------------------------------------------
describe('listMarketplaceConnectors', () => {
  beforeEach(() => mockQuery.mockReset());

  it('returns connectors and total with default filters', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([{ total: 1 }]));
    mockQuery.mockResolvedValueOnce(dbRows([SAMPLE_CONNECTOR_ROW]));

    const result = await listMarketplaceConnectors();
    expect(result.total).toBe(1);
    expect(result.connectors).toHaveLength(1);
    expect(result.connectors[0]!.name).toBe('List Accounts');
    expect(result.connectors[0]!.ratingAvg).toBe(4.5);
  });

  it('passes category filter as a query param', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([{ total: 0 }]));
    mockQuery.mockResolvedValueOnce(dbRows([]));

    await listMarketplaceConnectors({ category: 'payments' });

    // First call is the COUNT query; second is the SELECT query
    const countCall = mockQuery.mock.calls[0]!;
    expect(countCall[0]).toContain('category = $');
    expect(countCall[1]).toContain('payments');
  });

  it('passes search filter as a query param', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([{ total: 0 }]));
    mockQuery.mockResolvedValueOnce(dbRows([]));

    await listMarketplaceConnectors({ search: 'balance' });

    const countCall = mockQuery.mock.calls[0]!;
    expect(countCall[0]).toContain('ILIKE');
    expect(countCall[1]).toContain('%balance%');
  });

  it('orders by downloads when sortBy=downloads', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([{ total: 0 }]));
    mockQuery.mockResolvedValueOnce(dbRows([]));

    await listMarketplaceConnectors({ sortBy: 'downloads' });

    const selectCall = mockQuery.mock.calls[1]!;
    expect(selectCall[0]).toContain('downloads DESC');
  });

  it('orders by newest when sortBy=newest', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([{ total: 0 }]));
    mockQuery.mockResolvedValueOnce(dbRows([]));

    await listMarketplaceConnectors({ sortBy: 'newest' });

    const selectCall = mockQuery.mock.calls[1]!;
    expect(selectCall[0]).toContain('created_at DESC');
  });

  it('combines category + search filters correctly (two params)', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([{ total: 0 }]));
    mockQuery.mockResolvedValueOnce(dbRows([]));

    await listMarketplaceConnectors({ category: 'accounts', search: 'balance' });

    const countCall = mockQuery.mock.calls[0]!;
    expect(countCall[1]).toHaveLength(2);
    expect(countCall[1]![0]).toBe('accounts');
    expect(countCall[1]![1]).toBe('%balance%');
  });
});

// --------------------------------------------------------------------------
// getMarketplaceConnector
// --------------------------------------------------------------------------
describe('getMarketplaceConnector', () => {
  beforeEach(() => mockQuery.mockReset());

  it('returns null when connector is not found', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([]));
    expect(await getMarketplaceConnector('nonexistent')).toBeNull();
  });

  it('maps all row fields correctly', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([SAMPLE_CONNECTOR_ROW]));
    const c = await getMarketplaceConnector('mc-1');
    expect(c).not.toBeNull();
    expect(c!.id).toBe('mc-1');
    expect(c!.bankCoverage).toEqual(['santander', 'bbva']);
    expect(c!.tags).toEqual(['accounts', 'read']);
    expect(c!.isPublic).toBe(true);
    expect(c!.downloads).toBe(42);
    expect(c!.ratingCount).toBe(10);
    expect(c!.version).toBe('1.0.0');
  });
});

// --------------------------------------------------------------------------
// publishConnector
// --------------------------------------------------------------------------
describe('publishConnector', () => {
  beforeEach(() => mockQuery.mockReset());

  it('inserts and returns the new connector', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([SAMPLE_CONNECTOR_ROW]));

    const result = await publishConnector('t1', {
      name: 'List Accounts',
      description: 'List all accounts',
      category: 'accounts',
      specData: { openapi: '3.0.0' },
    });

    expect(result.name).toBe('List Accounts');
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockQuery.mock.calls[0]!;
    expect(sql).toContain('INSERT INTO marketplace_connectors');
    expect(params![1]).toBe('List all accounts');
    expect(params![3]).toBe('t1'); // author_tenant_id
  });
});

// --------------------------------------------------------------------------
// installConnector
// --------------------------------------------------------------------------
describe('installConnector', () => {
  beforeEach(() => mockQuery.mockReset());

  it('throws when connector does not exist', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([])); // getMarketplaceConnector → null
    await expect(installConnector('t1', 'no-connector')).rejects.toThrow('Connector not found');
  });

  it('records installation and increments download count', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([SAMPLE_CONNECTOR_ROW])); // get connector
    mockQuery.mockResolvedValueOnce(dbRows([])); // INSERT installation
    mockQuery.mockResolvedValueOnce(dbRows([])); // UPDATE downloads

    await installConnector('t1', 'mc-1');

    expect(mockQuery).toHaveBeenCalledTimes(3);
    const installSql = mockQuery.mock.calls[1]![0];
    expect(installSql).toContain('marketplace_installations');
    const downloadSql = mockQuery.mock.calls[2]![0];
    expect(downloadSql).toContain('downloads = downloads + 1');
  });
});

// --------------------------------------------------------------------------
// rateConnector
// --------------------------------------------------------------------------
describe('rateConnector', () => {
  beforeEach(() => mockQuery.mockReset());

  it('throws when score < 1', async () => {
    await expect(rateConnector('t1', 'mc-1', 0)).rejects.toThrow('Score must be between 1 and 5');
  });

  it('throws when score > 5', async () => {
    await expect(rateConnector('t1', 'mc-1', 6)).rejects.toThrow('Score must be between 1 and 5');
  });

  it('accepts boundary values 1 and 5 without throwing', async () => {
    for (const score of [1, 5]) {
      mockQuery.mockResolvedValueOnce(dbRows([])); // INSERT rating
      mockQuery.mockResolvedValueOnce(dbRows([{ avg: score, count: 1 }])); // SELECT AVG
      mockQuery.mockResolvedValueOnce(dbRows([])); // UPDATE aggregate
      await expect(rateConnector('t1', 'mc-1', score)).resolves.toBeUndefined();
    }
  });

  it('updates the aggregate rating after inserting', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([])); // INSERT/UPSERT rating
    mockQuery.mockResolvedValueOnce(dbRows([{ avg: 4.2, count: 5 }])); // SELECT AVG
    mockQuery.mockResolvedValueOnce(dbRows([])); // UPDATE marketplace_connectors

    await rateConnector('t1', 'mc-1', 4, 'Great connector!');

    expect(mockQuery).toHaveBeenCalledTimes(3);
    const updateAggCall = mockQuery.mock.calls[2]!;
    expect(updateAggCall[0]).toContain('rating_avg');
    expect(updateAggCall[1]![0]).toBe(4.2);
    expect(updateAggCall[1]![1]).toBe(5);
    expect(updateAggCall[1]![2]).toBe('mc-1');
  });

  it('stores the review text in the upsert', async () => {
    mockQuery.mockResolvedValueOnce(dbRows([]));
    mockQuery.mockResolvedValueOnce(dbRows([{ avg: 3.0, count: 2 }]));
    mockQuery.mockResolvedValueOnce(dbRows([]));

    await rateConnector('t1', 'mc-1', 3, 'Decent but needs work');

    const ratingInsertCall = mockQuery.mock.calls[0]!;
    expect(ratingInsertCall[1]).toContain('Decent but needs work');
  });
});
