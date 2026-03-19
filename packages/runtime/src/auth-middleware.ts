import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { createHmac, timingSafeEqual } from 'node:crypto';
import pino from 'pino';

const logger = pino({ name: 'auth-middleware', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * API key authentication for the BankBridge management API.
 *
 * Reads the API key from the BANKBRIDGE_API_KEY environment variable.
 * Clients must send the key in the Authorization header as: `Bearer <key>`
 * or in the `X-API-Key` header.
 *
 * Public routes (health, docs) are excluded from authentication.
 */

const PUBLIC_ROUTES = new Set([
  '/mcp/health',
  '/health',
  '/ready',
  '/docs',
  '/openapi.json',
]);

function isPublicRoute(path: string): boolean {
  return PUBLIC_ROUTES.has(path);
}

function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    // Hash both to prevent length-based timing leaks
    const hashA = createHmac('sha256', 'compare').update(a).digest();
    const hashB = createHmac('sha256', 'compare').update(b).digest();
    return timingSafeEqual(hashA, hashB);
  }
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export function registerAuthMiddleware(app: FastifyInstance): void {
  const apiKey = process.env['BANKBRIDGE_API_KEY'];

  if (!apiKey) {
    logger.warn(
      'BANKBRIDGE_API_KEY not set — API authentication is DISABLED. Set this variable in production.',
    );
    return;
  }

  if (apiKey.length < 32) {
    logger.warn('BANKBRIDGE_API_KEY is shorter than 32 characters. Use a stronger key in production.');
  }

  logger.info('API key authentication enabled');

  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    if (isPublicRoute(request.url)) {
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
      logger.warn({ url: request.url, ip: request.ip }, 'Missing API key');
      return reply.status(401).send({
        error: 'Unauthorized',
        message: 'API key required. Provide via Authorization: Bearer <key> or X-API-Key header.',
      });
    }

    if (!safeCompare(providedKey, apiKey)) {
      logger.warn({ url: request.url, ip: request.ip }, 'Invalid API key');
      return reply.status(403).send({
        error: 'Forbidden',
        message: 'Invalid API key.',
      });
    }
  });
}
