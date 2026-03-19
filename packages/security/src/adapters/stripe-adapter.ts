import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

/**
 * Stripe API adapter.
 *
 * Stripe uses a simple Bearer token auth with API keys (sk_test_*, sk_live_*).
 * No token exchange needed — the API key IS the bearer token.
 * Supports both secret keys and restricted keys.
 */
export class StripeAdapter implements SecurityAdapter {
  readonly type = 'api_key' as const;

  async authenticate(_credentials: SecurityCredentials): Promise<null> {
    // Stripe API keys don't need token acquisition
    return null;
  }

  async getHeaders(credentials: SecurityCredentials, _request?: RequestContext): Promise<Record<string, string>> {
    const apiKey = credentials.apiKey;
    if (!apiKey) {
      throw new Error('Stripe adapter requires apiKey (sk_test_* or sk_live_*)');
    }

    // Validate key format
    if (!apiKey.startsWith('sk_test_') && !apiKey.startsWith('sk_live_') && !apiKey.startsWith('rk_test_') && !apiKey.startsWith('rk_live_')) {
      throw new Error('Invalid Stripe API key format — expected sk_test_*, sk_live_*, rk_test_*, or rk_live_*');
    }

    return {
      'Authorization': `Bearer ${apiKey}`,
      'Stripe-Version': '2024-12-18.acacia',
      'Content-Type': 'application/x-www-form-urlencoded',
    };
  }

  isTokenExpired(_token: TokenResponse): boolean {
    return false; // Stripe API keys don't expire
  }
}
