import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

export class BasicAuthAdapter implements SecurityAdapter {
  readonly type = 'basic' as const;

  async authenticate(_credentials: SecurityCredentials): Promise<null> {
    return null; // Basic auth doesn't need token acquisition
  }

  async getHeaders(credentials: SecurityCredentials, _request?: RequestContext): Promise<Record<string, string>> {
    const { username, password } = credentials;
    if (!username || !password) throw new Error('Basic Auth requires username and password');

    const encoded = Buffer.from(`${username}:${password}`).toString('base64');
    return {
      Authorization: `Basic ${encoded}`,
    };
  }

  isTokenExpired(_token: TokenResponse): boolean {
    return false;
  }
}
