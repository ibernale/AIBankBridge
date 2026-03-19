import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import pino from 'pino';
import { query } from './db.js';

const logger = pino({ name: 'auth-service', level: process.env['LOG_LEVEL'] ?? 'info' });

// --- Password hashing (using Node.js built-in scrypt for zero dependencies) ---

async function hashPassword(password: string): Promise<string> {
  const { scrypt, randomBytes } = await import('node:crypto');
  const salt = randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const { scrypt } = await import('node:crypto');
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else {
        const hashBuffer = Buffer.from(hash, 'hex');
        resolve(timingSafeEqual(hashBuffer, derivedKey));
      }
    });
  });
}

// --- JWT (minimal implementation using HMAC-SHA256) ---

const JWT_SECRET = process.env['JWT_SECRET'] ?? 'bankbridge-dev-jwt-secret-change-in-production';
const JWT_ACCESS_EXPIRY = 15 * 60; // 15 minutes
const JWT_REFRESH_EXPIRY = 7 * 24 * 60 * 60; // 7 days

function base64url(data: string): string {
  return Buffer.from(data).toString('base64url');
}

function createJWT(payload: Record<string, unknown>, expirySeconds: number): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = base64url(JSON.stringify({ ...payload, iat: now, exp: now + expirySeconds }));
  const signature = createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function verifyJWT(token: string): Record<string, unknown> | null {
  try {
    const [header, body, signature] = token.split('.');
    if (!header || !body || !signature) return null;

    const expectedSig = createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;

    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;

    return payload;
  } catch {
    return null;
  }
}

// --- API Key generation ---

function generateApiKey(): { raw: string; hash: string; prefix: string } {
  const raw = `bb_live_${randomBytes(24).toString('hex')}`;
  const hash = createHash('sha256').update(raw).digest('hex');
  const prefix = raw.slice(0, 16);
  return { raw, hash, prefix };
}

// --- Public API ---

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface TenantUser {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: string;
}

/**
 * Create a new tenant with admin user and initial API key.
 * Returns the raw API key (only shown once).
 */
export async function createTenant(
  name: string,
  adminEmail: string,
  adminPassword: string,
): Promise<{ tenantId: string; userId: string; apiKey: string }> {
  // Validate
  if (!name || name.length < 2) throw new Error('Tenant name must be at least 2 characters');
  if (!adminEmail || !adminEmail.includes('@')) throw new Error('Invalid email address');
  if (!adminPassword || adminPassword.length < 8) throw new Error('Password must be at least 8 characters');

  // Check if email already exists
  const existing = await query('SELECT id FROM tenant_users WHERE email = $1', [adminEmail]);
  if (existing.rows.length > 0) throw new Error('Email already registered');

  const tenantId = `tenant_${randomBytes(8).toString('hex')}`;
  const userId = randomBytes(16).toString('hex');
  const passwordHash = await hashPassword(adminPassword);
  const { raw: apiKeyRaw, hash: apiKeyHash, prefix: apiKeyPrefix } = generateApiKey();

  // Create tenant
  await query(
    `INSERT INTO tenants (id, name, status, settings) VALUES ($1, $2, 'active', '{}')`,
    [tenantId, name],
  );

  // Create admin user
  await query(
    `INSERT INTO tenant_users (id, tenant_id, email, name, role, password_hash) VALUES ($1, $2, $3, $4, 'admin', $5)`,
    [userId, tenantId, adminEmail, name, passwordHash],
  );

  // Create initial API key
  await query(
    `INSERT INTO tenant_api_keys (tenant_id, name, key_hash, key_prefix) VALUES ($1, 'Default', $2, $3)`,
    [tenantId, apiKeyHash, apiKeyPrefix],
  );

  logger.info({ tenantId, email: adminEmail }, 'Tenant created');
  return { tenantId, userId, apiKey: apiKeyRaw };
}

/**
 * Authenticate user with email/password, return JWT tokens.
 */
export async function authenticateUser(email: string, password: string): Promise<AuthTokens & { user: TenantUser }> {
  const result = await query<{ id: string; tenant_id: string; email: string; name: string; role: string; password_hash: string }>(
    'SELECT id, tenant_id, email, name, role, password_hash FROM tenant_users WHERE email = $1',
    [email],
  );

  const user = result.rows[0];
  if (!user) throw new Error('Invalid email or password');

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) throw new Error('Invalid email or password');

  // Generate tokens
  const accessToken = createJWT({ sub: user.id, tenantId: user.tenant_id, email: user.email, role: user.role }, JWT_ACCESS_EXPIRY);
  const refreshToken = createJWT({ sub: user.id, type: 'refresh' }, JWT_REFRESH_EXPIRY);

  // Store refresh token hash
  const refreshHash = createHash('sha256').update(refreshToken).digest('hex');
  await query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
    [user.id, refreshHash],
  );

  // Update last login
  await query('UPDATE tenant_users SET last_login_at = NOW() WHERE id = $1', [user.id]);

  logger.info({ userId: user.id, tenantId: user.tenant_id }, 'User authenticated');

  return {
    accessToken,
    refreshToken,
    expiresIn: JWT_ACCESS_EXPIRY,
    user: { id: user.id, tenantId: user.tenant_id, email: user.email, name: user.name, role: user.role },
  };
}

/**
 * Refresh access token using refresh token.
 */
export async function refreshAccessToken(refreshToken: string): Promise<AuthTokens> {
  const payload = verifyJWT(refreshToken);
  if (!payload || payload['type'] !== 'refresh') throw new Error('Invalid refresh token');

  const refreshHash = createHash('sha256').update(refreshToken).digest('hex');
  const stored = await query(
    'SELECT rt.id, tu.id as user_id, tu.tenant_id, tu.email, tu.role FROM refresh_tokens rt JOIN tenant_users tu ON rt.user_id = tu.id WHERE rt.token_hash = $1 AND rt.revoked_at IS NULL AND rt.expires_at > NOW()',
    [refreshHash],
  );

  if (stored.rows.length === 0) throw new Error('Refresh token expired or revoked');

  const user = stored.rows[0] as { user_id: string; tenant_id: string; email: string; role: string };
  const newAccessToken = createJWT({ sub: user.user_id, tenantId: user.tenant_id, email: user.email, role: user.role }, JWT_ACCESS_EXPIRY);
  const newRefreshToken = createJWT({ sub: user.user_id, type: 'refresh' }, JWT_REFRESH_EXPIRY);

  // Rotate refresh token
  await query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1', [refreshHash]);
  const newRefreshHash = createHash('sha256').update(newRefreshToken).digest('hex');
  await query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
    [user.user_id, newRefreshHash],
  );

  return { accessToken: newAccessToken, refreshToken: newRefreshToken, expiresIn: JWT_ACCESS_EXPIRY };
}

/**
 * Generate a new API key for a tenant.
 */
export async function generateTenantApiKey(
  tenantId: string,
  name: string,
  scopes: string[] = ['read', 'write'],
): Promise<{ apiKey: string; keyId: string; prefix: string }> {
  const { raw, hash, prefix } = generateApiKey();
  const result = await query<{ id: string }>(
    `INSERT INTO tenant_api_keys (tenant_id, name, key_hash, key_prefix, scopes) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [tenantId, name, hash, prefix, scopes],
  );
  logger.info({ tenantId, keyPrefix: prefix }, 'API key generated');
  return { apiKey: raw, keyId: result.rows[0]!.id, prefix };
}

/**
 * Verify an API key and return tenant context.
 */
export async function verifyApiKey(apiKey: string): Promise<{ tenantId: string; scopes: string[] } | null> {
  const hash = createHash('sha256').update(apiKey).digest('hex');
  const result = await query<{ tenant_id: string; scopes: string[] }>(
    `SELECT tenant_id, scopes FROM tenant_api_keys WHERE key_hash = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())`,
    [hash],
  );
  if (result.rows.length === 0) return null;

  // Update last used
  await query('UPDATE tenant_api_keys SET last_used_at = NOW() WHERE key_hash = $1', [hash]);

  return { tenantId: result.rows[0]!.tenant_id, scopes: result.rows[0]!.scopes };
}
