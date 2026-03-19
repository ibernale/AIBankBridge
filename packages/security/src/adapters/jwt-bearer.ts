import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

export class JwtBearerAdapter implements SecurityAdapter {
  readonly type = 'jwt_bearer' as const;
  private cachedToken: TokenResponse | null = null;

  async authenticate(credentials: SecurityCredentials): Promise<TokenResponse> {
    const { clientId, clientSecret, tokenUrl } = credentials;
    if (!clientId || !clientSecret || !tokenUrl) {
      throw new Error('JWT Bearer requires clientId, clientSecret, and tokenUrl');
    }

    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`JWT auth failed (${response.status}): ${error}`);
    }

    const data = await response.json() as Record<string, unknown>;
    const accessToken = (data['access_token'] ?? data['accessToken']) as string;
    const expiresIn = (data['expires_in'] ?? data['expiresIn'] ?? 3600) as number;

    this.cachedToken = {
      accessToken,
      tokenType: 'Bearer',
      expiresIn,
      expiresAt: Date.now() + expiresIn * 1000,
    };

    return this.cachedToken;
  }

  async getHeaders(credentials: SecurityCredentials, _request?: RequestContext): Promise<Record<string, string>> {
    if (!this.cachedToken || this.isTokenExpired(this.cachedToken)) {
      await this.authenticate(credentials);
    }
    return {
      Authorization: `Bearer ${this.cachedToken!.accessToken}`,
    };
  }

  isTokenExpired(token: TokenResponse): boolean {
    return Date.now() >= token.expiresAt - 30000;
  }

  async refreshToken(credentials: SecurityCredentials, _currentToken: TokenResponse): Promise<TokenResponse> {
    return this.authenticate(credentials);
  }
}
