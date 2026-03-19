import pino from 'pino';

const logger = pino({ name: 'slo-tracker', level: process.env['LOG_LEVEL'] ?? 'info' });

export interface SLOConfig {
  availabilityTarget: number;   // 0-1, e.g. 0.999 for 99.9%
  latencyP95TargetMs: number;   // e.g. 3000
  windowMinutes: number;        // rolling window, e.g. 60
}

export interface SLOStatus {
  availability: number;         // current availability (0-1)
  latencyP95Ms: number;         // current P95 latency
  errorBudgetRemaining: number; // 0-1 (1 = full budget, 0 = exhausted)
  totalRequests: number;
  successCount: number;
  errorCount: number;
  withinLatencyTarget: number;  // count of requests within P95 target
  windowMinutes: number;
}

const DEFAULT_CONFIG: SLOConfig = {
  availabilityTarget: 0.995,    // 99.5%
  latencyP95TargetMs: 3000,     // 3 seconds
  windowMinutes: 60,            // 1 hour rolling window
};

interface RequestRecord {
  timestamp: number;
  success: boolean;
  latencyMs: number;
}

/**
 * Tracks Service Level Objectives (SLOs) with error budget calculation.
 */
export class SLOTracker {
  private readonly config: SLOConfig;
  private readonly requests: RequestRecord[] = [];

  constructor(config?: Partial<SLOConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Record a request outcome.
   */
  record(success: boolean, latencyMs: number): void {
    this.requests.push({
      timestamp: Date.now(),
      success,
      latencyMs,
    });
    this.prune();
  }

  /**
   * Get current SLO status.
   */
  getSLO(): SLOStatus {
    this.prune();
    const total = this.requests.length;

    if (total === 0) {
      return {
        availability: 1,
        latencyP95Ms: 0,
        errorBudgetRemaining: 1,
        totalRequests: 0,
        successCount: 0,
        errorCount: 0,
        withinLatencyTarget: 0,
        windowMinutes: this.config.windowMinutes,
      };
    }

    const successCount = this.requests.filter(r => r.success).length;
    const errorCount = total - successCount;
    const availability = successCount / total;

    // P95 latency
    const latencies = this.requests.map(r => r.latencyMs).sort((a, b) => a - b);
    const p95Idx = Math.ceil(0.95 * latencies.length) - 1;
    const latencyP95Ms = latencies[Math.max(0, p95Idx)] ?? 0;

    // Error budget: how much of the allowed error rate has been consumed
    const allowedErrorRate = 1 - this.config.availabilityTarget;
    const actualErrorRate = errorCount / total;
    const errorBudgetRemaining = allowedErrorRate > 0
      ? Math.max(0, 1 - (actualErrorRate / allowedErrorRate))
      : (actualErrorRate === 0 ? 1 : 0);

    const withinLatencyTarget = this.requests.filter(r => r.latencyMs <= this.config.latencyP95TargetMs).length;

    return {
      availability,
      latencyP95Ms,
      errorBudgetRemaining,
      totalRequests: total,
      successCount,
      errorCount,
      withinLatencyTarget,
      windowMinutes: this.config.windowMinutes,
    };
  }

  /**
   * Remove entries outside the rolling window.
   */
  private prune(): void {
    const cutoff = Date.now() - this.config.windowMinutes * 60_000;
    while (this.requests.length > 0 && this.requests[0]!.timestamp < cutoff) {
      this.requests.shift();
    }
  }

  /**
   * Clear all data (for testing).
   */
  clear(): void {
    this.requests.length = 0;
  }
}
