import { describe, it, expect } from 'vitest';
import { PlaidAdapter } from './plaid-adapter.js';

describe('PlaidAdapter', () => {
  const adapter = new PlaidAdapter();

  it('returns Plaid client headers', async () => {
    const headers = await adapter.getHeaders({ clientId: 'client123', clientSecret: 'secret456' });
    expect(headers['PLAID-CLIENT-ID']).toBe('client123');
    expect(headers['PLAID-SECRET']).toBe('secret456');
  });

  it('includes Plaid-Version header', async () => {
    const headers = await adapter.getHeaders({ clientId: 'c', clientSecret: 's' });
    expect(headers['Plaid-Version']).toBeDefined();
  });

  it('uses JSON content type', async () => {
    const headers = await adapter.getHeaders({ clientId: 'c', clientSecret: 's' });
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('authenticate creates synthetic token', async () => {
    const token = await adapter.authenticate({ clientId: 'test_id', clientSecret: 'test_secret' });
    expect(token).not.toBeNull();
    expect(token!.accessToken).toContain('plaid:');
    expect(token!.tokenType).toBe('plaid');
  });

  it('authenticate throws without credentials', async () => {
    await expect(adapter.authenticate({})).rejects.toThrow('requires clientId and clientSecret');
  });

  it('token never expires', () => {
    expect(adapter.isTokenExpired({ accessToken: '', tokenType: '', expiresIn: 0, expiresAt: 0 })).toBe(false);
  });

  it('getBaseUrl returns correct sandbox URL', () => {
    expect(PlaidAdapter.getBaseUrl('sandbox')).toBe('https://sandbox.plaid.com');
    expect(PlaidAdapter.getBaseUrl('production')).toBe('https://production.plaid.com');
  });
});
