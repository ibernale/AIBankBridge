import type { SecurityAdapter, SecuritySchemeType } from './types.js';
import { OAuth2ClientCredentialsAdapter } from './adapters/oauth2-client-credentials.js';
import { OAuth2PasswordAdapter } from './adapters/oauth2-password.js';
import { ApiKeyAdapter } from './adapters/api-key.js';
import { JwtBearerAdapter } from './adapters/jwt-bearer.js';
import { MtlsAdapter } from './adapters/mtls.js';
import { BasicAuthAdapter } from './adapters/basic-auth.js';
import { HmacSha256Adapter } from './adapters/hmac-sha256.js';
import { TimestampApiKeyAdapter } from './adapters/timestamp-api-key.js';
import { StripeAdapter } from './adapters/stripe-adapter.js';
import { PlaidAdapter } from './adapters/plaid-adapter.js';
import { PSD2Adapter } from './adapters/psd2-adapter.js';

const adapterCache = new Map<string, SecurityAdapter>();

export function createSecurityAdapter(type: SecuritySchemeType, bankId?: string): SecurityAdapter {
  const cacheKey = `${type}:${bankId ?? 'default'}`;
  const cached = adapterCache.get(cacheKey);
  if (cached) return cached;

  let adapter: SecurityAdapter;
  switch (type) {
    case 'oauth2_client_credentials':
      adapter = new OAuth2ClientCredentialsAdapter();
      break;
    case 'oauth2_password':
      adapter = new OAuth2PasswordAdapter();
      break;
    case 'oauth2_pkce':
      // PKCE uses CC flow under the hood for server-to-server
      adapter = new OAuth2ClientCredentialsAdapter();
      break;
    case 'api_key':
      adapter = new ApiKeyAdapter();
      break;
    case 'jwt_bearer':
      adapter = new JwtBearerAdapter();
      break;
    case 'mtls':
      adapter = new MtlsAdapter();
      break;
    case 'basic':
      adapter = new BasicAuthAdapter();
      break;
    case 'hmac_sha256':
      adapter = new HmacSha256Adapter();
      break;
    case 'stripe':
      adapter = new StripeAdapter();
      break;
    case 'plaid':
      adapter = new PlaidAdapter();
      break;
    case 'psd2':
      adapter = new PSD2Adapter();
      break;
    case 'custom':
      adapter = new TimestampApiKeyAdapter();
      break;
    default:
      throw new Error(`Unsupported security scheme: ${type}`);
  }

  adapterCache.set(cacheKey, adapter);
  return adapter;
}

export function detectSecurityType(spec: Record<string, unknown>): SecuritySchemeType {
  const components = spec['components'] as Record<string, unknown> | undefined;
  const securitySchemes = components?.['securitySchemes'] as Record<string, Record<string, unknown>> | undefined;

  if (!securitySchemes) return 'api_key'; // default fallback

  for (const [, scheme] of Object.entries(securitySchemes)) {
    const type = scheme['type'] as string;
    if (type === 'oauth2') {
      const flows = scheme['flows'] as Record<string, unknown>;
      if (flows['clientCredentials']) return 'oauth2_client_credentials';
      if (flows['password']) return 'oauth2_password';
      if (flows['authorizationCode']) return 'oauth2_pkce';
    }
    if (type === 'http') {
      const httpScheme = scheme['scheme'] as string;
      if (httpScheme === 'bearer') return 'jwt_bearer';
      if (httpScheme === 'basic') return 'basic';
    }
    if (type === 'apiKey') return 'api_key';
    if (type === 'mutualTLS') return 'mtls';
  }

  return 'custom';
}
