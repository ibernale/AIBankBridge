import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

export class OAuth2ClientCredentialsAdapter implements SecurityAdapter {
  readonly type = 'oauth2_client_credentials' as const;
  private cachedToken: TokenResponse | null = null;
  private refreshPromise: Promise<TokenResponse> | null = null;

  async authenticate(credentials: SecurityCredentials): Promise<TokenResponse> {
    const { clientId, clientSecret, tokenUrl, scopes } = credentials;
    if (!clientId || !clientSecret || !tokenUrl) {
      throw new Error('OAuth2 CC requires clientId, clientSecret, and tokenUrl');
    }

    const params = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    });
    if (scopes?.length) {
      params.set('scope', scopes.join(' '));
    }

    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OAuth2 CC auth failed (${response.status}): ${error}`);
    }

    const data = await response.json() as Record<string, unknown>;
    const accessToken = (data['access_token'] ?? data['accessToken']) as string;
    const expiresIn = (data['expires_in'] ?? data['expiresIn'] ?? 3600) as number;

    this.cachedToken = {
      accessToken,
      refreshToken: (data['refresh_token'] ?? data['refreshToken']) as string | undefined,
      tokenType: (data['token_type'] ?? data['tokenType'] ?? 'Bearer') as string,
      expiresIn,
      scope: (data['scope'] as string) ?? undefined,
      expiresAt: Date.now() + expiresIn * 1000,
    };

    return this.cachedToken;
  }

  /**
   * Gets auth headers, refreshing the token if needed.
   * Uses a mutex (shared promise) to prevent concurrent refresh race conditions:
   * if multiple requests see an expired token simultaneously, only one refresh
   * call is made and all waiters share the same result.
   */
  async getHeaders(credentials: SecurityCredentials, _request?: RequestContext): Promise<Record<string, string>> {
    if (!this.cachedToken || this.isTokenExpired(this.cachedToken)) {
      if (!this.refreshPromise) {
        this.refreshPromise = this.authenticate(credentials).finally(() => {
          this.refreshPromise = null;
        });
      }
      await this.refreshPromise;
    }
    return {
      Authorization: `${this.cachedToken!.tokenType} ${this.cachedToken!.accessToken}`,
    };
  }

  isTokenExpired(token: TokenResponse): boolean {
    return Date.now() >= token.expiresAt - 30000; // 30s buffer
  }

  async refreshToken(credentials: SecurityCredentials, _currentToken: TokenResponse): Promise<TokenResponse> {
    return this.authenticate(credentials);
  }
}
