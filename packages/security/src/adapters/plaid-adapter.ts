import pino from 'pino';
import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

const logger = pino({ name: 'plaid-adapter', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * Plaid API adapter.
 *
 * Plaid uses client_id + secret sent in the request body (not headers).
 * Each API call includes client_id and secret as body parameters.
 * Supports sandbox, development, and production environments.
 */
export class PlaidAdapter implements SecurityAdapter {
  readonly type = 'api_key' as const;

  private cachedToken: TokenResponse | null = null;

  async authenticate(credentials: SecurityCredentials): Promise<TokenResponse | null> {
    const { clientId, clientSecret } = credentials;
    if (!clientId || !clientSecret) {
      throw new Error('Plaid adapter requires clientId and clientSecret');
    }

    // Plaid doesn't use traditional token exchange — credentials are sent per-request.
    // We create a synthetic token to satisfy the adapter interface.
    this.cachedToken = {
      accessToken: `plaid:${clientId}`,
      tokenType: 'plaid',
      expiresIn: 86400,
      expiresAt: Date.now() + 86400 * 1000,
    };

    logger.info({ clientId: clientId.slice(0, 8) + '...' }, 'Plaid credentials validated');
    return this.cachedToken;
  }

  async getHeaders(credentials: SecurityCredentials, _request?: RequestContext): Promise<Record<string, string>> {
    // Plaid sends credentials in the body, but we also set standard headers
    return {
      'Content-Type': 'application/json',
      'PLAID-CLIENT-ID': credentials.clientId ?? '',
      'PLAID-SECRET': credentials.clientSecret ?? '',
      'Plaid-Version': '2020-09-14',
    };
  }

  isTokenExpired(_token: TokenResponse): boolean {
    return false; // Plaid credentials don't expire (API keys)
  }

  /**
   * Plaid-specific: get the base URL for the target environment.
   */
  static getBaseUrl(environment: 'sandbox' | 'development' | 'production' = 'sandbox'): string {
    const urls: Record<string, string> = {
      sandbox: 'https://sandbox.plaid.com',
      development: 'https://development.plaid.com',
      production: 'https://production.plaid.com',
    };
    return urls[environment] ?? urls['sandbox']!;
  }
}
