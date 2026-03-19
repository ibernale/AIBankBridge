import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PSD2Adapter } from './psd2-adapter.js';

describe('PSD2Adapter', () => {
  let adapter: PSD2Adapter;

  beforeEach(() => {
    adapter = new PSD2Adapter();
    vi.restoreAllMocks();
  });

  it('throws without required credentials', async () => {
    await expect(adapter.authenticate({})).rejects.toThrow('requires clientId, clientSecret, and tokenUrl');
  });

  it('throws without tokenUrl', async () => {
    await expect(adapter.authenticate({ clientId: 'c', clientSecret: 's' })).rejects.toThrow('requires clientId, clientSecret, and tokenUrl');
  });

  it('exchanges credentials for access token', async () => {
    const mockResponse = {
      ok: true,
      json: () => Promise.resolve({ access_token: 'psd2_token_123', token_type: 'Bearer', expires_in: 3600 }),
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse as Response);

    const token = await adapter.authenticate({
      clientId: 'psd2_client',
      clientSecret: 'psd2_secret',
      tokenUrl: 'https://bank.example.com/oauth/token',
    });

    expect(token).not.toBeNull();
    expect(token!.accessToken).toBe('psd2_token_123');
    expect(token!.tokenType).toBe('Bearer');
    expect(token!.expiresIn).toBe(3600);
  });

  it('sends correct headers after authentication', async () => {
    const mockResponse = {
      ok: true,
      json: () => Promise.resolve({ access_token: 'token_xyz', token_type: 'Bearer', expires_in: 3600 }),
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse as Response);

    await adapter.authenticate({
      clientId: 'c', clientSecret: 's', tokenUrl: 'https://bank.example.com/oauth/token',
    });

    const headers = await adapter.getHeaders({
      clientId: 'c', clientSecret: 's', tokenUrl: 'https://bank.example.com/oauth/token',
    });

    expect(headers['Authorization']).toBe('Bearer token_xyz');
    expect(headers['X-Request-ID']).toBeDefined();
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('includes Consent-ID header when set', async () => {
    const mockResponse = {
      ok: true,
      json: () => Promise.resolve({ access_token: 'tok', token_type: 'Bearer', expires_in: 3600 }),
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse as Response);

    await adapter.authenticate({ clientId: 'c', clientSecret: 's', tokenUrl: 'https://b.com/token' });
    adapter.setConsentId('consent-abc-123');

    const headers = await adapter.getHeaders({ clientId: 'c', clientSecret: 's', tokenUrl: 'https://b.com/token' });
    expect(headers['Consent-ID']).toBe('consent-abc-123');
  });

  it('detects expired tokens with 30s buffer', () => {
    const expired = { accessToken: '', tokenType: '', expiresIn: 0, expiresAt: Date.now() - 1000 };
    expect(adapter.isTokenExpired(expired)).toBe(true);

    const aboutToExpire = { accessToken: '', tokenType: '', expiresIn: 0, expiresAt: Date.now() + 20_000 };
    expect(adapter.isTokenExpired(aboutToExpire)).toBe(true); // within 30s buffer

    const fresh = { accessToken: '', tokenType: '', expiresIn: 0, expiresAt: Date.now() + 60_000 };
    expect(adapter.isTokenExpired(fresh)).toBe(false);
  });

  it('handles token exchange failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false, status: 401, text: () => Promise.resolve('Invalid credentials'),
    } as Response);

    await expect(adapter.authenticate({
      clientId: 'bad', clientSecret: 'creds', tokenUrl: 'https://b.com/token',
    })).rejects.toThrow('PSD2 token exchange failed (401)');
  });
});
