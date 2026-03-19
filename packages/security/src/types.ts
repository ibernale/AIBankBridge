export type SecuritySchemeType =
  | 'oauth2_client_credentials'
  | 'oauth2_password'
  | 'oauth2_pkce'
  | 'api_key'
  | 'jwt_bearer'
  | 'mtls'
  | 'basic'
  | 'hmac_sha256'
  | 'stripe'
  | 'plaid'
  | 'psd2'
  | 'custom';

export interface SecurityCredentials {
  clientId?: string;
  clientSecret?: string;
  username?: string;
  password?: string;
  apiKey?: string;
  apiKeyHeader?: string;
  apiKeyLocation?: 'header' | 'query';
  jwtSecret?: string;
  certDN?: string;
  hmacSecret?: string;
  hmacHeaders?: string[];
  tokenUrl?: string;
  authorizeUrl?: string;
  scopes?: string[];
  customHeaders?: Record<string, string>;
}

export interface TokenResponse {
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  expiresIn: number;
  scope?: string;
  expiresAt: number;
}

export interface SecurityAdapter {
  readonly type: SecuritySchemeType;
  authenticate(credentials: SecurityCredentials): Promise<TokenResponse | null>;
  getHeaders(credentials: SecurityCredentials, request?: RequestContext): Promise<Record<string, string>>;
  isTokenExpired(token: TokenResponse): boolean;
  refreshToken?(credentials: SecurityCredentials, currentToken: TokenResponse): Promise<TokenResponse>;
}

export interface RequestContext {
  method: string;
  path: string;
  body?: string;
  timestamp?: string;
}
