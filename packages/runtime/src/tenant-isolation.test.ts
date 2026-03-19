import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Tenant isolation tests — verifies that tenantQuery() correctly
 * sets and resets PostgreSQL session variables for Row-Level Security (RLS).
 *
 * These tests mock pg.Pool to verify SQL commands without a real database.
 */

// Mock pg module before importing db
const mockClient = {
  query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
  release: vi.fn(),
};

const mockPool = {
  query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
  connect: vi.fn().mockResolvedValue(mockClient),
  on: vi.fn(),
  end: vi.fn(),
};

vi.mock('pg', () => ({
  default: {
    Pool: vi.fn(() => mockPool),
  },
}));

// Import after mock
const { tenantQuery, query } = await import('./db.js');

describe('tenantQuery — RLS enforcement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClient.query.mockResolvedValue({ rows: [{ id: '1', name: 'test' }], rowCount: 1 });
  });

  it('sets app.current_tenant_id before executing the query', async () => {
    await tenantQuery('tenant-abc', 'SELECT * FROM banks WHERE id = $1', ['bank-1']);

    // First call should set the tenant context
    expect(mockClient.query).toHaveBeenNthCalledWith(1, 'SET app.current_tenant_id = $1', ['tenant-abc']);

    // Second call should be the actual query
    expect(mockClient.query).toHaveBeenNthCalledWith(2, 'SELECT * FROM banks WHERE id = $1', ['bank-1']);
  });

  it('resets tenant context after successful query', async () => {
    await tenantQuery('tenant-abc', 'SELECT 1');

    // Third call (in finally block) should reset the context
    expect(mockClient.query).toHaveBeenNthCalledWith(3, 'RESET app.current_tenant_id');
  });

  it('resets tenant context even if query fails', async () => {
    // Make the actual query fail (second call)
    mockClient.query
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // SET tenant
      .mockRejectedValueOnce(new Error('Query failed'))  // actual query
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }); // RESET

    await expect(tenantQuery('tenant-xyz', 'SELECT bad_column FROM bad_table')).rejects.toThrow('Query failed');

    // RESET should still be called
    expect(mockClient.query).toHaveBeenNthCalledWith(3, 'RESET app.current_tenant_id');
  });

  it('releases the client back to pool after query', async () => {
    await tenantQuery('tenant-1', 'SELECT 1');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('releases the client even when query fails', async () => {
    mockClient.query
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockRejectedValueOnce(new Error('fail'))
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });

    await expect(tenantQuery('t1', 'SELECT 1')).rejects.toThrow();
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('returns query result correctly', async () => {
    mockClient.query
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // SET
      .mockResolvedValueOnce({ rows: [{ id: 'acc-1', balance: 1000 }], rowCount: 1 }) // query
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }); // RESET

    const result = await tenantQuery('tenant-1', 'SELECT * FROM accounts');
    expect(result.rows).toEqual([{ id: 'acc-1', balance: 1000 }]);
    expect(result.rowCount).toBe(1);
  });

  it('different tenants use separate SET calls with correct IDs', async () => {
    await tenantQuery('tenant-A', 'SELECT 1');

    vi.clearAllMocks();
    mockClient.query.mockResolvedValue({ rows: [], rowCount: 0 });

    await tenantQuery('tenant-B', 'SELECT 1');

    expect(mockClient.query).toHaveBeenNthCalledWith(1, 'SET app.current_tenant_id = $1', ['tenant-B']);
  });

  it('does not use tenantQuery for non-tenant operations', async () => {
    // Regular query() should NOT set tenant context
    await query('SELECT * FROM banks');
    expect(mockPool.query).toHaveBeenCalledWith('SELECT * FROM banks', undefined);
    // mockClient should not have been used
    expect(mockClient.query).not.toHaveBeenCalled();
  });
});
