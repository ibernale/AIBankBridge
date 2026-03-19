import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

export class OAuth2PasswordAdapter implements SecurityAdapter {
  readonly type = 'oauth2_password' as const;
  private cachedToken: TokenResponse | null = null;
  private refreshPromise: Promise<TokenResponse> | null = null;

  async authenticate(credentials: SecurityCredentials): Promise<TokenResponse> {
    const { clientId, clientSecret, username, password, tokenUrl } = credentials;
    if (!tokenUrl || !username || !password) {
      throw new Error('OAuth2 password flow requires tokenUrl, username, and password');
    }

    const body: Record<string, string> = {
      grant_type: 'password',
      username,
      password,
    };
    if (clientId) body['client_id'] = clientId;
    if (clientSecret) body['client_secret'] = clientSecret;

    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OAuth2 password auth failed (${response.status}): ${error}`);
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
    return Date.now() >= token.expiresAt - 30000;
  }

  async refreshToken(credentials: SecurityCredentials, _currentToken: TokenResponse): Promise<TokenResponse> {
    return this.authenticate(credentials);
  }
}
