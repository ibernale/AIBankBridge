import type { SecurityAdapter, SecurityCredentials, TokenResponse, RequestContext } from '../types.js';

export class MtlsAdapter implements SecurityAdapter {
  readonly type = 'mtls' as const;

  async authenticate(_credentials: SecurityCredentials): Promise<null> {
    return null; // mTLS is handled at transport level
  }

  async getHeaders(credentials: SecurityCredentials, _request?: RequestContext): Promise<Record<string, string>> {
    const { certDN } = credentials;
    if (!certDN) throw new Error('mTLS adapter requires certDN');

    // In a real implementation, the TLS handshake provides the client cert.
    // For mock compatibility, we pass it as a header.
    return {
      'X-Client-Cert-DN': certDN,
    };
  }

  isTokenExpired(_token: TokenResponse): boolean {
    return false; // Certs don't expire in the same way
  }
}
