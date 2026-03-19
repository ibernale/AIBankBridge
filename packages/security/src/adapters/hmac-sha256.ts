import { createHmac } from 'node:crypto';
import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

export class HmacSha256Adapter implements SecurityAdapter {
  readonly type = 'hmac_sha256' as const;

  async authenticate(_credentials: SecurityCredentials): Promise<null> {
    return null; // HMAC doesn't need token acquisition
  }

  async getHeaders(credentials: SecurityCredentials, request?: RequestContext): Promise<Record<string, string>> {
    const { apiKey, hmacSecret, apiKeyHeader } = credentials;
    if (!apiKey || !hmacSecret) throw new Error('HMAC adapter requires apiKey and hmacSecret');

    const timestamp = request?.timestamp ?? new Date().toISOString();
    const method = request?.method?.toUpperCase() ?? 'GET';
    const path = request?.path ?? '/';
    const body = request?.body ?? '';

    const signaturePayload = `${method}${path}${timestamp}${body}`;
    const signature = createHmac('sha256', hmacSecret)
      .update(signaturePayload)
      .digest('hex');

    return {
      [apiKeyHeader ?? 'X-Api-Key']: apiKey,
      'X-Timestamp': timestamp,
      'X-Signature': signature,
    };
  }

  isTokenExpired(_token: TokenResponse): boolean {
    return false;
  }
}
