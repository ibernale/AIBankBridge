import pino from 'pino';
import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

const logger = pino({ name: 'psd2-adapter', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * PSD2 / Open Banking adapter.
 *
 * Implements the PSD2 (Payment Services Directive 2) authorization flow:
 * 1. OAuth2 client credentials for initial authentication
 * 2. Consent creation (PSU consent for account access)
 * 3. Bearer token with additional PSD2-required headers (PSU-IP-Address, etc.)
 *
 * Compatible with: Nordigen (GoCardless), TrueLayer, Tink, Yapily
 */
export class PSD2Adapter implements SecurityAdapter {
  readonly type = 'oauth2_client_credentials' as const;

  private cachedToken: TokenResponse | null = null;
  private consentId: string | null = null;

  async authenticate(credentials: SecurityCredentials): Promise<TokenResponse> {
    const { clientId, clientSecret, tokenUrl } = credentials;
    if (!clientId || !clientSecret || !tokenUrl) {
      throw new Error('PSD2 adapter requires clientId, clientSecret, and tokenUrl');
    }

    logger.info({ tokenUrl }, 'PSD2: Exchanging credentials for access token');

    try {
      const response = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret,
          scope: credentials.scopes?.join(' ') ?? 'accounts payments',
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`PSD2 token exchange failed (${response.status}): ${errorText}`);
      }

      const data = await response.json() as { access_token: string; token_type: string; expires_in: number; scope?: string };

      this.cachedToken = {
        accessToken: data.access_token,
        tokenType: data.token_type ?? 'Bearer',
        expiresIn: data.expires_in,
        expiresAt: Date.now() + data.expires_in * 1000,
        scope: data.scope,
      };

      logger.info({ expiresIn: data.expires_in }, 'PSD2: Access token acquired');
      return this.cachedToken;
    } catch (err) {
      logger.error({ err }, 'PSD2: Token exchange failed');
      throw err;
    }
  }

  async getHeaders(credentials: SecurityCredentials, request?: RequestContext): Promise<Record<string, string>> {
    // Auto-refresh if token expired
    if (!this.cachedToken || this.isTokenExpired(this.cachedToken)) {
      await this.authenticate(credentials);
    }

    const headers: Record<string, string> = {
      'Authorization': `Bearer ${this.cachedToken!.accessToken}`,
      'Content-Type': 'application/json',
      // PSD2-required headers
      'X-Request-ID': crypto.randomUUID(),
    };

    // Add consent ID if available (required for AIS/PIS after consent creation)
    if (this.consentId) {
      headers['Consent-ID'] = this.consentId;
    }

    // Add PSU headers if provided in request context
    if (request?.body) {
      try {
        const body = JSON.parse(request.body);
        if (body.psuIpAddress) headers['PSU-IP-Address'] = body.psuIpAddress;
        if (body.psuUserAgent) headers['PSU-User-Agent'] = body.psuUserAgent;
      } catch { /* not JSON, skip */ }
    }

    return headers;
  }

  isTokenExpired(token: TokenResponse): boolean {
    // 30-second buffer before actual expiry
    return Date.now() >= token.expiresAt - 30_000;
  }

  async refreshToken(credentials: SecurityCredentials, _currentToken: TokenResponse): Promise<TokenResponse> {
    return this.authenticate(credentials);
  }

  /**
   * PSD2-specific: Set consent ID after consent creation.
   * Required before making Account Information Service (AIS) calls.
   */
  setConsentId(consentId: string): void {
    this.consentId = consentId;
    logger.info({ consentId }, 'PSD2: Consent ID set');
  }
}
