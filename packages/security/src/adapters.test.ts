import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { ApiKeyAdapter } from './adapters/api-key.js';
import { BasicAuthAdapter } from './adapters/basic-auth.js';
import { HmacSha256Adapter } from './adapters/hmac-sha256.js';
import { MtlsAdapter } from './adapters/mtls.js';
import { TimestampApiKeyAdapter } from './adapters/timestamp-api-key.js';
import { createSecurityAdapter, detectSecurityType } from './adapter-factory.js';
import type { SecurityCredentials, TokenResponse, RequestContext } from './types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const dummyToken: TokenResponse = {
  accessToken: 'tok_test',
  tokenType: 'Bearer',
  expiresIn: 3600,
  expiresAt: Date.now() + 3600_000,
};

// ---------------------------------------------------------------------------
// ApiKeyAdapter
// ---------------------------------------------------------------------------

describe('ApiKeyAdapter', () => {
  const adapter = new ApiKeyAdapter();

  it('has type "api_key"', () => {
    expect(adapter.type).toBe('api_key');
  });

  it('getHeaders returns default X-API-Key header', async () => {
    const headers = await adapter.getHeaders({ apiKey: 'key123' });
    expect(headers).toEqual({ 'X-API-Key': 'key123' });
  });

  it('getHeaders uses custom apiKeyHeader when provided', async () => {
    const headers = await adapter.getHeaders({
      apiKey: 'key456',
      apiKeyHeader: 'Authorization',
    });
    expect(headers).toEqual({ Authorization: 'key456' });
  });

  it('getHeaders returns empty object when apiKeyLocation is query', async () => {
    const headers = await adapter.getHeaders({
      apiKey: 'key789',
      apiKeyLocation: 'query',
    });
    expect(headers).toEqual({});
  });

  it('getHeaders throws when apiKey is missing', async () => {
    await expect(adapter.getHeaders({})).rejects.toThrow('API Key adapter requires apiKey');
  });

  it('getQueryParams returns param when location is query', () => {
    const params = adapter.getQueryParams({ apiKey: 'qk', apiKeyLocation: 'query' });
    expect(params).toEqual({ apiKey: 'qk' });
  });

  it('getQueryParams uses custom apiKeyHeader name as query param name', () => {
    const params = adapter.getQueryParams({
      apiKey: 'qk2',
      apiKeyLocation: 'query',
      apiKeyHeader: 'token',
    });
    expect(params).toEqual({ token: 'qk2' });
  });

  it('getQueryParams returns empty object when location is header', () => {
    expect(adapter.getQueryParams({ apiKey: 'k' })).toEqual({});
  });

  it('authenticate returns null', async () => {
    expect(await adapter.authenticate({})).toBeNull();
  });

  it('isTokenExpired always returns false', () => {
    expect(adapter.isTokenExpired(dummyToken)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// BasicAuthAdapter
// ---------------------------------------------------------------------------

describe('BasicAuthAdapter', () => {
  const adapter = new BasicAuthAdapter();

  it('has type "basic"', () => {
    expect(adapter.type).toBe('basic');
  });

  it('getHeaders returns correct base64-encoded Authorization header', async () => {
    const headers = await adapter.getHeaders({ username: 'user', password: 'pass' });
    const expected = Buffer.from('user:pass').toString('base64');
    expect(headers).toEqual({ Authorization: `Basic ${expected}` });
  });

  it('base64 encoding handles special characters', async () => {
    const headers = await adapter.getHeaders({ username: 'admin@bank.com', password: 'p@$$w0rd!#' });
    const expected = Buffer.from('admin@bank.com:p@$$w0rd!#').toString('base64');
    expect(headers['Authorization']).toBe(`Basic ${expected}`);
  });

  it('getHeaders throws when username is missing', async () => {
    await expect(adapter.getHeaders({ password: 'pass' })).rejects.toThrow(
      'Basic Auth requires username and password',
    );
  });

  it('getHeaders throws when password is missing', async () => {
    await expect(adapter.getHeaders({ username: 'user' })).rejects.toThrow(
      'Basic Auth requires username and password',
    );
  });

  it('getHeaders throws when both username and password are missing', async () => {
    await expect(adapter.getHeaders({})).rejects.toThrow(
      'Basic Auth requires username and password',
    );
  });

  it('authenticate returns null', async () => {
    expect(await adapter.authenticate({})).toBeNull();
  });

  it('isTokenExpired always returns false', () => {
    expect(adapter.isTokenExpired(dummyToken)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// HmacSha256Adapter
// ---------------------------------------------------------------------------

describe('HmacSha256Adapter', () => {
  const adapter = new HmacSha256Adapter();
  const baseCreds: SecurityCredentials = { apiKey: 'ak_test', hmacSecret: 'secret123' };

  it('has type "hmac_sha256"', () => {
    expect(adapter.type).toBe('hmac_sha256');
  });

  it('getHeaders returns X-Api-Key, X-Timestamp, and X-Signature', async () => {
    const request: RequestContext = {
      method: 'POST',
      path: '/api/transfer',
      body: '{"amount":100}',
      timestamp: '2026-01-15T10:00:00.000Z',
    };
    const headers = await adapter.getHeaders(baseCreds, request);

    expect(headers['X-Api-Key']).toBe('ak_test');
    expect(headers['X-Timestamp']).toBe('2026-01-15T10:00:00.000Z');
    expect(headers['X-Signature']).toBeDefined();
  });

  it('produces correct HMAC-SHA256 signature with payload format method+path+timestamp+body', async () => {
    const request: RequestContext = {
      method: 'POST',
      path: '/api/transfer',
      body: '{"amount":100}',
      timestamp: '2026-01-15T10:00:00.000Z',
    };
    const headers = await adapter.getHeaders(baseCreds, request);

    const expectedPayload = 'POST/api/transfer2026-01-15T10:00:00.000Z{"amount":100}';
    const expectedSig = createHmac('sha256', 'secret123')
      .update(expectedPayload)
      .digest('hex');

    expect(headers['X-Signature']).toBe(expectedSig);
  });

  it('uses GET and / as defaults when request context is missing', async () => {
    const headers = await adapter.getHeaders(baseCreds);

    // Signature should be based on GET + / + <timestamp> + ''
    expect(headers['X-Api-Key']).toBe('ak_test');
    expect(headers['X-Timestamp']).toBeDefined();
    expect(headers['X-Signature']).toBeDefined();
  });

  it('uses custom apiKeyHeader when provided', async () => {
    const creds: SecurityCredentials = { ...baseCreds, apiKeyHeader: 'Authorization' };
    const headers = await adapter.getHeaders(creds);
    expect(headers['Authorization']).toBe('ak_test');
    expect(headers['X-Api-Key']).toBeUndefined();
  });

  it('getHeaders throws when apiKey is missing', async () => {
    await expect(adapter.getHeaders({ hmacSecret: 's' })).rejects.toThrow(
      'HMAC adapter requires apiKey and hmacSecret',
    );
  });

  it('getHeaders throws when hmacSecret is missing', async () => {
    await expect(adapter.getHeaders({ apiKey: 'k' })).rejects.toThrow(
      'HMAC adapter requires apiKey and hmacSecret',
    );
  });

  it('different bodies produce different signatures', async () => {
    const ts = '2026-01-01T00:00:00Z';
    const h1 = await adapter.getHeaders(baseCreds, { method: 'POST', path: '/', body: 'a', timestamp: ts });
    const h2 = await adapter.getHeaders(baseCreds, { method: 'POST', path: '/', body: 'b', timestamp: ts });
    expect(h1['X-Signature']).not.toBe(h2['X-Signature']);
  });

  it('authenticate returns null', async () => {
    expect(await adapter.authenticate({})).toBeNull();
  });

  it('isTokenExpired always returns false', () => {
    expect(adapter.isTokenExpired(dummyToken)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// MtlsAdapter
// ---------------------------------------------------------------------------

describe('MtlsAdapter', () => {
  const adapter = new MtlsAdapter();

  it('has type "mtls"', () => {
    expect(adapter.type).toBe('mtls');
  });

  it('getHeaders returns X-Client-Cert-DN header', async () => {
    const headers = await adapter.getHeaders({ certDN: 'CN=client,O=Bank' });
    expect(headers).toEqual({ 'X-Client-Cert-DN': 'CN=client,O=Bank' });
  });

  it('getHeaders throws when certDN is missing', async () => {
    await expect(adapter.getHeaders({})).rejects.toThrow('mTLS adapter requires certDN');
  });

  it('authenticate returns null', async () => {
    expect(await adapter.authenticate({})).toBeNull();
  });

  it('isTokenExpired always returns false', () => {
    expect(adapter.isTokenExpired(dummyToken)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// TimestampApiKeyAdapter
// ---------------------------------------------------------------------------

describe('TimestampApiKeyAdapter', () => {
  const adapter = new TimestampApiKeyAdapter();

  it('has type "api_key"', () => {
    expect(adapter.type).toBe('api_key');
  });

  it('getHeaders returns api key and timestamp headers', async () => {
    const before = new Date().toISOString();
    const headers = await adapter.getHeaders({ apiKey: 'tskey' });
    const after = new Date().toISOString();

    expect(headers['X-Api-Key']).toBe('tskey');
    expect(headers['X-Request-Timestamp']).toBeDefined();
    // Timestamp should be between before and after
    expect(headers['X-Request-Timestamp']! >= before).toBe(true);
    expect(headers['X-Request-Timestamp']! <= after).toBe(true);
  });

  it('getHeaders uses custom apiKeyHeader', async () => {
    const headers = await adapter.getHeaders({ apiKey: 'k', apiKeyHeader: 'Api-Token' });
    expect(headers['Api-Token']).toBe('k');
    expect(headers['X-Api-Key']).toBeUndefined();
  });

  it('getHeaders throws when apiKey is missing', async () => {
    await expect(adapter.getHeaders({})).rejects.toThrow(
      'Timestamp API Key adapter requires apiKey',
    );
  });

  it('authenticate returns null', async () => {
    expect(await adapter.authenticate({})).toBeNull();
  });

  it('isTokenExpired always returns false', () => {
    expect(adapter.isTokenExpired(dummyToken)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Adapter Factory — createSecurityAdapter
// ---------------------------------------------------------------------------

describe('createSecurityAdapter', () => {
  // The factory uses a module-level cache, so we need to use unique bankIds
  // to avoid interference between tests.

  it('returns adapter with type "api_key" for api_key', () => {
    const adapter = createSecurityAdapter('api_key', 'test-apikey');
    expect(adapter.type).toBe('api_key');
  });

  it('returns adapter with type "basic" for basic', () => {
    const adapter = createSecurityAdapter('basic', 'test-basic');
    expect(adapter.type).toBe('basic');
  });

  it('returns adapter with type "hmac_sha256" for hmac_sha256', () => {
    const adapter = createSecurityAdapter('hmac_sha256', 'test-hmac');
    expect(adapter.type).toBe('hmac_sha256');
  });

  it('returns adapter with type "mtls" for mtls', () => {
    const adapter = createSecurityAdapter('mtls', 'test-mtls');
    expect(adapter.type).toBe('mtls');
  });

  it('returns adapter for oauth2_client_credentials', () => {
    const adapter = createSecurityAdapter('oauth2_client_credentials', 'test-oauth2cc');
    expect(adapter.type).toBe('oauth2_client_credentials');
  });

  it('returns adapter for oauth2_password', () => {
    const adapter = createSecurityAdapter('oauth2_password', 'test-oauth2pw');
    expect(adapter.type).toBe('oauth2_password');
  });

  it('returns same cached instance for identical type+bankId', () => {
    const a = createSecurityAdapter('api_key', 'cache-test');
    const b = createSecurityAdapter('api_key', 'cache-test');
    expect(a).toBe(b);
  });

  it('returns different instances for different bankIds', () => {
    const a = createSecurityAdapter('api_key', 'bank-a');
    const b = createSecurityAdapter('api_key', 'bank-b');
    expect(a).not.toBe(b);
  });

  it('uses "default" bankId when none is provided', () => {
    const a = createSecurityAdapter('basic');
    const b = createSecurityAdapter('basic');
    expect(a).toBe(b);
  });

  it('throws for an unsupported scheme type', () => {
    expect(() => createSecurityAdapter('nonexistent' as any)).toThrow(
      'Unsupported security scheme',
    );
  });
});

// ---------------------------------------------------------------------------
// Adapter Factory — detectSecurityType
// ---------------------------------------------------------------------------

describe('detectSecurityType', () => {
  it('detects oauth2_client_credentials', () => {
    const spec = {
      components: {
        securitySchemes: {
          oauth: { type: 'oauth2', flows: { clientCredentials: { tokenUrl: '/token' } } },
        },
      },
    };
    expect(detectSecurityType(spec)).toBe('oauth2_client_credentials');
  });

  it('detects oauth2_password', () => {
    const spec = {
      components: {
        securitySchemes: {
          oauth: { type: 'oauth2', flows: { password: { tokenUrl: '/token' } } },
        },
      },
    };
    expect(detectSecurityType(spec)).toBe('oauth2_password');
  });

  it('detects oauth2_pkce from authorizationCode flow', () => {
    const spec = {
      components: {
        securitySchemes: {
          oauth: {
            type: 'oauth2',
            flows: { authorizationCode: { tokenUrl: '/token', authorizationUrl: '/auth' } },
          },
        },
      },
    };
    expect(detectSecurityType(spec)).toBe('oauth2_pkce');
  });

  it('detects api_key', () => {
    const spec = {
      components: {
        securitySchemes: {
          key: { type: 'apiKey', name: 'X-API-Key', in: 'header' },
        },
      },
    };
    expect(detectSecurityType(spec)).toBe('api_key');
  });

  it('detects jwt_bearer from http bearer scheme', () => {
    const spec = {
      components: {
        securitySchemes: {
          bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
    };
    expect(detectSecurityType(spec)).toBe('jwt_bearer');
  });

  it('detects basic from http basic scheme', () => {
    const spec = {
      components: {
        securitySchemes: {
          basic: { type: 'http', scheme: 'basic' },
        },
      },
    };
    expect(detectSecurityType(spec)).toBe('basic');
  });

  it('detects mtls from mutualTLS type', () => {
    const spec = {
      components: {
        securitySchemes: {
          tls: { type: 'mutualTLS' },
        },
      },
    };
    expect(detectSecurityType(spec)).toBe('mtls');
  });

  it('returns api_key as default when no securitySchemes exist', () => {
    expect(detectSecurityType({})).toBe('api_key');
    expect(detectSecurityType({ components: {} })).toBe('api_key');
  });

  it('returns custom when scheme type is unrecognized', () => {
    const spec = {
      components: {
        securitySchemes: {
          unknown: { type: 'somethingElse' },
        },
      },
    };
    expect(detectSecurityType(spec)).toBe('custom');
  });
});
