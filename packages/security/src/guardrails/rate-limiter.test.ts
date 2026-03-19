import { describe, it, expect, beforeEach } from 'vitest';
import { RateLimiter } from './rate-limiter.js';

describe('RateLimiter', () => {
  let limiter: RateLimiter;

  beforeEach(() => {
    limiter = new RateLimiter({ requestsPerMinute: 5, llmCallsPerMinute: 2 });
  });

  it('allows requests under the limit', () => {
    const result = limiter.check('tenant1', '/api/banks');
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(4);
  });

  it('blocks requests over the limit', () => {
    for (let i = 0; i < 5; i++) {
      limiter.check('tenant1', '/api/banks');
    }
    const result = limiter.check('tenant1', '/api/banks');
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
  });

  it('has separate limits for LLM endpoints', () => {
    // Use both API and LLM endpoints
    limiter.check('tenant1', '/api/banks');
    limiter.check('tenant1', '/api/banks');
    limiter.check('tenant1', '/api/tasks'); // LLM
    limiter.check('tenant1', '/api/tasks'); // LLM

    // API should still have capacity (3 used of 5)
    expect(limiter.check('tenant1', '/api/banks').allowed).toBe(true);

    // LLM should be exhausted (2 used of 2)
    expect(limiter.check('tenant1', '/api/tasks').allowed).toBe(false);
  });

  it('isolates tenants', () => {
    for (let i = 0; i < 5; i++) {
      limiter.check('tenant1', '/api/banks');
    }
    // tenant1 exhausted
    expect(limiter.check('tenant1', '/api/banks').allowed).toBe(false);
    // tenant2 still has capacity
    expect(limiter.check('tenant2', '/api/banks').allowed).toBe(true);
  });

  it('reports usage', () => {
    limiter.check('tenant1', '/api/banks');
    limiter.check('tenant1', '/api/banks');
    limiter.check('tenant1', '/api/tasks');

    const usage = limiter.getUsage('tenant1');
    expect(usage.api).toBe(2);
    expect(usage.llm).toBe(1);
  });

  it('clears all state', () => {
    for (let i = 0; i < 5; i++) {
      limiter.check('tenant1', '/api/banks');
    }
    expect(limiter.check('tenant1', '/api/banks').allowed).toBe(false);

    limiter.clear();
    expect(limiter.check('tenant1', '/api/banks').allowed).toBe(true);
  });
});
