import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

export class TimestampApiKeyAdapter implements SecurityAdapter {
  readonly type = 'api_key' as const;

  async authenticate(_credentials: SecurityCredentials): Promise<null> {
    return null;
  }

  async getHeaders(credentials: SecurityCredentials, _request?: RequestContext): Promise<Record<string, string>> {
    const { apiKey, apiKeyHeader } = credentials;
    if (!apiKey) throw new Error('Timestamp API Key adapter requires apiKey');

    return {
      [apiKeyHeader ?? 'X-Api-Key']: apiKey,
      'X-Request-Timestamp': new Date().toISOString(),
    };
  }

  isTokenExpired(_token: TokenResponse): boolean {
    return false;
  }
}
