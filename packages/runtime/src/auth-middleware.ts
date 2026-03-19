import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { createHmac, timingSafeEqual } from 'node:crypto';
import pino from 'pino';
import { verifyJWT, verifyApiKey } from './auth-service.js';

const logger = pino({ name: 'auth-middleware', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * API authentication for the BankBridge management API.
 *
 * Supports three auth methods (checked in order):
 * 1. JWT Bearer token — `Authorization: Bearer eyJ...` (from /api/auth/login)
 * 2. BankBridge API key — `Authorization: Bearer bb_live_...` or `X-API-Key: bb_live_...`
 * 3. Legacy env-based API key — `BANKBRIDGE_API_KEY` env var (backward compatible)
 *
 * Public routes (health, docs, signup, login) are excluded from authentication.
 */

const PUBLIC_ROUTES = new Set([
  '/mcp/health',
  '/health',
  '/ready',
  '/docs',
  '/openapi.json',
  '/api/tenants',      // POST only (signup) — checked in route handler
  '/api/auth/login',
  '/api/auth/refresh',
]);

function isPublicRoute(path: string, method?: string): boolean {
  if (PUBLIC_ROUTES.has(path)) return true;
  // Allow POST /api/tenants (signup) but not GET
  if (path === '/api/tenants' && method === 'POST') return true;
  return false;
}

function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    const hashA = createHmac('sha256', 'compare').update(a).digest();
    const hashB = createHmac('sha256', 'compare').update(b).digest();
    return timingSafeEqual(hashA, hashB);
  }
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** Tenant context attached to authenticated requests */
export interface AuthContext {
  tenantId: string;
  userId?: string;
  email?: string;
  role?: string;
  authMethod: 'jwt' | 'api_key' | 'legacy_key';
}

/** Extract auth context from request (set by middleware) */
export function getAuthContext(request: FastifyRequest): AuthContext | null {
  return (request as unknown as { authContext?: AuthContext }).authContext ?? null;
}

export function registerAuthMiddleware(app: FastifyInstance): void {
  const legacyApiKey = process.env['BANKBRIDGE_API_KEY'];

  if (!legacyApiKey) {
    logger.warn('BANKBRIDGE_API_KEY not set — legacy API key auth disabled. JWT and bb_live_* keys still work.');
  } else {
    logger.info('Legacy API key authentication enabled');
  }

  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    if (isPublicRoute(request.url, request.method)) {
      return;
    }

    const authHeader = request.headers['authorization'];
    const apiKeyHeader = request.headers['x-api-key'];

    let providedKey: string | undefined;
    if (authHeader?.startsWith('Bearer ')) {
      providedKey = authHeader.slice(7);
    } else if (typeof apiKeyHeader === 'string') {
      providedKey = apiKeyHeader;
    }

    if (!providedKey) {
      // Check X-Tenant-ID as fallback for dev mode (no auth required)
      if (!legacyApiKey) {
        const tenantId = (request.headers['x-tenant-id'] as string) ?? 'default';
        (request as unknown as { authContext: AuthContext }).authContext = {
          tenantId, authMethod: 'legacy_key',
        };
        return;
      }
      return reply.status(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
    }

    // 1. Try JWT token (starts with eyJ)
    if (providedKey.startsWith('eyJ')) {
      const payload = verifyJWT(providedKey);
      if (payload && payload['tenantId']) {
        (request as unknown as { authContext: AuthContext }).authContext = {
          tenantId: payload['tenantId'] as string,
          userId: payload['sub'] as string,
          email: payload['email'] as string,
          role: payload['role'] as string,
          authMethod: 'jwt',
        };
        return;
      }
      return reply.status(401).send({ error: 'Unauthorized', message: 'Invalid or expired JWT token.' });
    }

    // 2. Try BankBridge API key (starts with bb_live_)
    if (providedKey.startsWith('bb_live_')) {
      try {
        const keyInfo = await verifyApiKey(providedKey);
        if (keyInfo) {
          (request as unknown as { authContext: AuthContext }).authContext = {
            tenantId: keyInfo.tenantId,
            authMethod: 'api_key',
          };
          return;
        }
      } catch {
        // DB not available, fall through to legacy
      }
      return reply.status(403).send({ error: 'Forbidden', message: 'Invalid API key.' });
    }

    // 3. Try legacy env-based API key
    if (legacyApiKey && safeCompare(providedKey, legacyApiKey)) {
      const tenantId = (request.headers['x-tenant-id'] as string) ?? 'default';
      (request as unknown as { authContext: AuthContext }).authContext = {
        tenantId, authMethod: 'legacy_key',
      };
      return;
    }

    logger.warn({ url: request.url, ip: request.ip }, 'Authentication failed');
    return reply.status(403).send({ error: 'Forbidden', message: 'Invalid credentials.' });
  });
}
