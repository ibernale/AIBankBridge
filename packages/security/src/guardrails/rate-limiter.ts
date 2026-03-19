import type { RateLimitResult, RateLimitConfig } from './types.js';

const DEFAULT_CONFIG: RateLimitConfig = {
  requestsPerMinute: 100,
  llmCallsPerMinute: 10,
};

interface WindowEntry {
  timestamps: number[];
}

/**
 * In-memory sliding window rate limiter.
 * Tracks requests per tenant and per endpoint type.
 */
export class RateLimiter {
  private readonly windows: Map<string, WindowEntry> = new Map();
  private readonly config: RateLimitConfig;
  private readonly windowMs = 60_000; // 1 minute

  constructor(config?: Partial<RateLimitConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Check if a request is allowed under the rate limit.
   */
  check(tenantId: string, endpoint: string): RateLimitResult {
    const isLLM = endpoint.includes('/tasks') || endpoint.includes('/knowledge');
    const limit = isLLM ? this.config.llmCallsPerMinute : this.config.requestsPerMinute;

    const key = `${tenantId}:${isLLM ? 'llm' : 'api'}`;
    const now = Date.now();
    const windowStart = now - this.windowMs;

    // Get or create window
    let entry = this.windows.get(key);
    if (!entry) {
      entry = { timestamps: [] };
      this.windows.set(key, entry);
    }

    // Prune old timestamps
    entry.timestamps = entry.timestamps.filter(ts => ts > windowStart);

    const remaining = Math.max(0, limit - entry.timestamps.length);
    const resetAt = new Date(now + this.windowMs);

    if (entry.timestamps.length >= limit) {
      return { allowed: false, remaining: 0, resetAt, limit };
    }

    // Record this request
    entry.timestamps.push(now);

    return { allowed: true, remaining: remaining - 1, resetAt, limit };
  }

  /**
   * Get current usage for a tenant.
   */
  getUsage(tenantId: string): { api: number; llm: number } {
    const now = Date.now();
    const windowStart = now - this.windowMs;

    const apiEntry = this.windows.get(`${tenantId}:api`);
    const llmEntry = this.windows.get(`${tenantId}:llm`);

    return {
      api: apiEntry?.timestamps.filter(ts => ts > windowStart).length ?? 0,
      llm: llmEntry?.timestamps.filter(ts => ts > windowStart).length ?? 0,
    };
  }

  /**
   * Clear all rate limit state (for testing).
   */
  clear(): void {
    this.windows.clear();
  }
}
