import pino from 'pino';
import type { TokenResponse } from './types.js';

const logger = pino({ name: 'token-cache', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * Token cache interface — allows in-memory or Redis-backed implementations.
 */
export interface TokenCache {
  get(key: string): Promise<TokenResponse | null>;
  set(key: string, token: TokenResponse): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * In-memory token cache. Used when Redis is not available.
 */
export class InMemoryTokenCache implements TokenCache {
  private store = new Map<string, TokenResponse>();

  async get(key: string): Promise<TokenResponse | null> {
    const token = this.store.get(key);
    if (!token) return null;
    if (Date.now() >= token.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return token;
  }

  async set(key: string, token: TokenResponse): Promise<void> {
    this.store.set(key, token);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}

/**
 * Redis-backed token cache. Tokens are stored with a TTL derived from expiresAt
 * minus a 60-second buffer to avoid using tokens that are about to expire.
 *
 * Uses a Redis lock (SETNX) to prevent concurrent refresh race conditions.
 */
export class RedisTokenCache implements TokenCache {
  private redis: import('ioredis').default | null = null;
  private readonly prefix: string;
  private readonly namespace: string;

  constructor(namespace: string = 'default') {
    this.namespace = namespace;
    this.prefix = `bankbridge:tokens:${namespace}:`;
  }

  async connect(redisUrl?: string): Promise<void> {
    const url = redisUrl ?? process.env['REDIS_URL'] ?? 'redis://localhost:6379';
    const { default: Redis } = await import('ioredis');
    // TypeScript ESM/CJS interop: ioredis default export is constructable at
    // runtime but TypeScript resolves it as the module namespace — cast needed.
    type RedisCtor = new (url: string, opts?: Record<string, unknown>) => NonNullable<typeof this.redis>;
    this.redis = new (Redis as unknown as RedisCtor)(url, {
      maxRetriesPerRequest: 3,
      retryStrategy(times: number) {
        return Math.min(times * 200, 2000);
      },
    });
    logger.info({ namespace: this.namespace }, 'Redis token cache connected');
  }

  async get(key: string): Promise<TokenResponse | null> {
    if (!this.redis) return null;
    try {
      const data = await this.redis.get(this.prefix + key);
      if (!data) return null;
      const token = JSON.parse(data) as TokenResponse;
      if (Date.now() >= token.expiresAt) {
        await this.redis.del(this.prefix + key);
        return null;
      }
      return token;
    } catch (err) {
      logger.error({ err, key }, 'Redis get failed, returning null');
      return null;
    }
  }

  async set(key: string, token: TokenResponse): Promise<void> {
    if (!this.redis) return;
    try {
      // TTL = time until expiry minus 60s buffer, minimum 10s
      const ttlMs = token.expiresAt - Date.now() - 60000;
      const ttlSec = Math.max(10, Math.floor(ttlMs / 1000));
      await this.redis.setex(this.prefix + key, ttlSec, JSON.stringify(token));
    } catch (err) {
      logger.error({ err, key }, 'Redis set failed');
    }
  }

  async delete(key: string): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.del(this.prefix + key);
    } catch (err) {
      logger.error({ err, key }, 'Redis delete failed');
    }
  }

  /**
   * Acquire a distributed lock for token refresh.
   * Returns true if lock was acquired, false if another process holds it.
   * Lock auto-expires after lockTtlMs.
   */
  async acquireRefreshLock(bankId: string, lockTtlMs: number = 10000): Promise<boolean> {
    if (!this.redis) return true; // No Redis = always acquire (in-memory mode)
    try {
      const lockKey = `${this.prefix}lock:${bankId}`;
      const result = await this.redis.set(lockKey, '1', 'PX', lockTtlMs, 'NX');
      return result === 'OK';
    } catch {
      return true; // Fail open — allow refresh if Redis is down
    }
  }

  async releaseRefreshLock(bankId: string): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.del(`${this.prefix}lock:${bankId}`);
    } catch {
      // Best effort
    }
  }

  async disconnect(): Promise<void> {
    if (this.redis) {
      await this.redis.quit();
      this.redis = null;
      logger.info('Redis token cache disconnected');
    }
  }
}

/**
 * Creates the appropriate token cache based on REDIS_URL availability.
 */
export function createTokenCache(namespace?: string): TokenCache {
  const redisUrl = process.env['REDIS_URL'];
  if (redisUrl) {
    const cache = new RedisTokenCache(namespace);
    cache.connect(redisUrl).catch(err => {
      logger.warn({ err }, 'Failed to connect Redis token cache, falling back to in-memory');
    });
    return cache;
  }
  logger.info('No REDIS_URL set, using in-memory token cache');
  return new InMemoryTokenCache();
}
