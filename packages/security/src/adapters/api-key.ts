import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

export class ApiKeyAdapter implements SecurityAdapter {
  readonly type = 'api_key' as const;

  async authenticate(_credentials: SecurityCredentials): Promise<null> {
    return null; // API keys don't need token acquisition
  }

  async getHeaders(credentials: SecurityCredentials, _request?: RequestContext): Promise<Record<string, string>> {
    const { apiKey, apiKeyHeader, apiKeyLocation } = credentials;
    if (!apiKey) throw new Error('API Key adapter requires apiKey');

    if (apiKeyLocation === 'query') {
      return {}; // Query params handled at request level, not headers
    }

    const header = apiKeyHeader ?? 'X-API-Key';
    return { [header]: apiKey };
  }

  getQueryParams(credentials: SecurityCredentials): Record<string, string> {
    if (credentials.apiKeyLocation === 'query' && credentials.apiKey) {
      const paramName = credentials.apiKeyHeader ?? 'apiKey';
      return { [paramName]: credentials.apiKey };
    }
    return {};
  }

  isTokenExpired(_token: TokenResponse): boolean {
    return false; // API keys don't expire
  }
}
