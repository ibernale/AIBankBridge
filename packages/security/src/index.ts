export type {
  SecuritySchemeType,
  SecurityCredentials,
  TokenResponse,
  SecurityAdapter,
  RequestContext,
} from './types.js';

export { createSecurityAdapter, detectSecurityType } from './adapter-factory.js';

export { OAuth2ClientCredentialsAdapter } from './adapters/oauth2-client-credentials.js';
export { OAuth2PasswordAdapter } from './adapters/oauth2-password.js';
export { ApiKeyAdapter } from './adapters/api-key.js';
export { JwtBearerAdapter } from './adapters/jwt-bearer.js';
export { MtlsAdapter } from './adapters/mtls.js';
export { BasicAuthAdapter } from './adapters/basic-auth.js';
export { HmacSha256Adapter } from './adapters/hmac-sha256.js';
export { TimestampApiKeyAdapter } from './adapters/timestamp-api-key.js';
export { StripeAdapter } from './adapters/stripe-adapter.js';
export { PlaidAdapter } from './adapters/plaid-adapter.js';
export { PSD2Adapter } from './adapters/psd2-adapter.js';

export type { TokenCache } from './token-cache.js';
export { InMemoryTokenCache, RedisTokenCache, createTokenCache } from './token-cache.js';

export {
  CredentialEncryption,
  getEncryption,
  isEncryptionAvailable,
  generateEncryptionKey,
} from './credential-encryption.js';

// Phase 4: Guardrails & Safety
export {
  GuardrailPipeline,
  RateLimiter,
  RedisRateLimiter,
  detectPII,
  maskPII,
  detectPromptInjection,
  redactForLogging,
  DEFAULT_GUARDRAIL_CONFIG,
} from './guardrails/index.js';
export type {
  GuardrailResult,
  GuardrailConfig,
  Violation,
  ViolationSeverity,
  PIIMatch,
  PIIType,
  InjectionResult,
  RateLimitResult,
  RateLimitConfig,
} from './guardrails/index.js';
