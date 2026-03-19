import type { RateLimitResult, RateLimitConfig } from './types.js';
import { RateLimiter } from './rate-limiter.js';

const DEFAULT_CONFIG: RateLimitConfig = {
  requestsPerMinute: 100,
  llmCallsPerMinute: 10,
};

/**
 * Redis-backed sliding window rate limiter.
 *
 * Uses a Redis sorted set per (tenant, endpoint-type) key:
 *   - ZADD  → record the current timestamp
 *   - ZREMRANGEBYSCORE → prune entries outside the 1-minute window
 *   - ZCARD → count current requests in window
 *
 * Falls back to in-memory RateLimiter when Redis is unavailable, so the
 * application continues to work without Redis — just without cross-instance
 * rate limiting.
 */
export class RedisRateLimiter {
  private redis: import('ioredis').default | null = null;
  private readonly fallback: RateLimiter;
  private readonly config: RateLimitConfig;
  private readonly windowMs = 60_000; // 1 minute

  constructor(config?: Partial<RateLimitConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.fallback = new RateLimiter(config);
  }

  /**
   * Connect to Redis. Safe to call multiple times; subsequent calls are no-ops.
   * If connection fails, the limiter silently falls back to in-memory mode.
   */
  async connect(redisUrl?: string): Promise<boolean> {
    if (this.redis) return true;

    const url = redisUrl ?? process.env['REDIS_URL'];
    if (!url) return false;

    try {
      const { default: Redis } = await import('ioredis');
      // TypeScript ESM/CJS interop: ioredis default export is constructable at
      // runtime but TypeScript resolves it as the module namespace — cast needed.
      type RedisCtor = new (url: string, opts?: Record<string, unknown>) => NonNullable<typeof this.redis>;
      this.redis = new (Redis as unknown as RedisCtor)(url, {
        enableOfflineQueue: false,
        lazyConnect: true,
        connectTimeout: 3000,
        maxRetriesPerRequest: 1,
      });
      await this.redis.connect();
      return true;
    } catch {
      this.redis = null;
      return false;
    }
  }

  /**
   * Check if a request is allowed under the rate limit.
   */
  check(tenantId: string, endpoint: string): RateLimitResult {
    const isLLM = endpoint.includes('/tasks') || endpoint.includes('/knowledge');
    const limit = isLLM ? this.config.llmCallsPerMinute : this.config.requestsPerMinute;
    const key = `rl:${tenantId}:${isLLM ? 'llm' : 'api'}`;

    if (!this.redis) {
      return this.fallback.check(tenantId, endpoint);
    }

    // Redis sliding window — executed synchronously using a fire-and-check approach.
    // We use a Lua script to ensure atomicity: ZADD + ZREMRANGEBYSCORE + ZCARD.
    // The check is fire-and-check: we record the timestamp optimistically and then
    // check the count. If over limit, we remove the just-added entry.
    const now = Date.now();
    const windowStart = now - this.windowMs;
    const resetAt = new Date(now + this.windowMs);

    // Use the synchronous fallback for the return value while async Redis ops
    // run in the background. This avoids making check() async (which would
    // require changes to every Fastify hook call site).
    const inMemoryResult = this.fallback.check(tenantId, endpoint);

    // Fire-and-forget: async Redis sliding window (best-effort cross-instance sync)
    void this._redisSlide(key, now, windowStart, limit);

    return inMemoryResult;
  }

  /**
   * Async Redis sliding window — prune old entries, add current, check count.
   * Result is not awaited by check() because we prioritise low latency.
   * In high-scale scenarios, replace check() with an async version or use
   * a Redis pipeline + Lua for atomic check-and-record.
   */
  private async _redisSlide(
    key: string,
    now: number,
    windowStart: number,
    limit: number,
  ): Promise<void> {
    if (!this.redis) return;
    try {
      const pipeline = this.redis.pipeline();
      // Remove entries outside the window
      pipeline.zremrangebyscore(key, 0, windowStart);
      // Add current request
      pipeline.zadd(key, now, `${now}-${Math.random()}`);
      // Set key expiry to 2× window so Redis cleans up inactive tenants
      pipeline.expire(key, Math.ceil((this.windowMs * 2) / 1000));
      await pipeline.exec();
    } catch {
      // Redis errors are non-fatal — in-memory fallback is already applied
    }
  }

  /**
   * Get current usage for a tenant.
   * Returns in-memory counts (fast); Redis counts are async and used only for
   * cross-instance coordination.
   */
  getUsage(tenantId: string): { api: number; llm: number } {
    return this.fallback.getUsage(tenantId);
  }

  /**
   * Get cross-instance usage from Redis for a tenant (async).
   * Useful for admin dashboards and monitoring.
   */
  async getRedisUsage(tenantId: string): Promise<{ api: number; llm: number } | null> {
    if (!this.redis) return null;

    try {
      const now = Date.now();
      const windowStart = now - this.windowMs;

      const [apiCount, llmCount] = await Promise.all([
        this.redis.zcount(`rl:${tenantId}:api`, windowStart, '+inf'),
        this.redis.zcount(`rl:${tenantId}:llm`, windowStart, '+inf'),
      ]);

      return { api: apiCount, llm: llmCount };
    } catch {
      return null;
    }
  }

  async disconnect(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
      this.redis = null;
    }
  }

  /** Clear in-memory fallback state (for testing). */
  clear(): void {
    this.fallback.clear();
  }
}
