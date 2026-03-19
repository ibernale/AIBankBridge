import { describe, it, expect } from 'vitest';
import { StripeAdapter } from './stripe-adapter.js';

describe('StripeAdapter', () => {
  const adapter = new StripeAdapter();

  it('returns Bearer header with test API key', async () => {
    const headers = await adapter.getHeaders({ apiKey: 'sk_test_abc123def456' });
    expect(headers['Authorization']).toBe('Bearer sk_test_abc123def456');
  });

  it('includes Stripe-Version header', async () => {
    const headers = await adapter.getHeaders({ apiKey: 'sk_test_key' });
    expect(headers['Stripe-Version']).toBeDefined();
  });

  it('includes form-urlencoded content type', async () => {
    const headers = await adapter.getHeaders({ apiKey: 'sk_test_key' });
    expect(headers['Content-Type']).toBe('application/x-www-form-urlencoded');
  });

  it('accepts live keys', async () => {
    const headers = await adapter.getHeaders({ apiKey: 'sk_live_key123' });
    expect(headers['Authorization']).toBe('Bearer sk_live_key123');
  });

  it('accepts restricted keys', async () => {
    const headers = await adapter.getHeaders({ apiKey: 'rk_test_key123' });
    expect(headers['Authorization']).toBe('Bearer rk_test_key123');
  });

  it('throws on missing API key', async () => {
    await expect(adapter.getHeaders({})).rejects.toThrow('requires apiKey');
  });

  it('throws on invalid key format', async () => {
    await expect(adapter.getHeaders({ apiKey: 'invalid_key' })).rejects.toThrow('Invalid Stripe API key format');
  });

  it('authenticate returns null (no token exchange needed)', async () => {
    const result = await adapter.authenticate({});
    expect(result).toBeNull();
  });

  it('token never expires', () => {
    expect(adapter.isTokenExpired({ accessToken: '', tokenType: '', expiresIn: 0, expiresAt: 0 })).toBe(false);
  });
});
