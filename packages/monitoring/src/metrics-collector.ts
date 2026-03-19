import pino from 'pino';
import type { MetricPoint, MetricsSummary } from './types.js';

interface RawRequest {
  toolId: string;
  bankId: string;
  environment: string;
  latencyMs: number;
  success: boolean;
  timestamp: Date;
  details?: Record<string, unknown>;
}

interface SparklinePoint {
  timestamp: Date;
  requestCount: number;
  errorCount: number;
  avgLatency: number;
}

function makeKey(toolId: string, bankId: string, env: string): string {
  return `${toolId}:${bankId}:${env}`;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, idx)]!;
}

export class MetricsCollector {
  private readonly requests: RawRequest[] = [];
  private readonly logger: pino.Logger;

  constructor(logger?: pino.Logger) {
    this.logger = (logger ?? pino({ name: 'metrics-collector' })).child({ component: 'MetricsCollector' });
  }

  /** Record a single request metric. */
  recordRequest(
    toolId: string,
    bankId: string,
    env: string,
    latencyMs: number,
    success: boolean,
    details?: Record<string, unknown>,
  ): void {
    const entry: RawRequest = {
      toolId,
      bankId,
      environment: env,
      latencyMs,
      success,
      timestamp: new Date(),
      details,
    };
    this.requests.push(entry);
    this.logger.debug({ toolId, bankId, env, latencyMs, success }, 'request recorded');
  }

  /** Return aggregated MetricPoint for a tool/bank/env combination within an optional window. */
  getMetrics(toolId: string, bankId: string, env: string, windowMinutes?: number): MetricPoint {
    const filtered = this.filterRequests(toolId, bankId, env, windowMinutes);
    const latencies = filtered.map((r) => r.latencyMs).sort((a, b) => a - b);

    return {
      mcpToolId: toolId,
      bankId,
      environment: env,
      timestamp: new Date(),
      requestCount: filtered.length,
      successCount: filtered.filter((r) => r.success).length,
      errorCount: filtered.filter((r) => !r.success).length,
      latencyP50: percentile(latencies, 50),
      latencyP95: percentile(latencies, 95),
      latencyP99: percentile(latencies, 99),
      tokenRefreshCount: filtered.filter((r) => r.details?.['tokenRefresh'] === true).length,
      securityFailureCount: filtered.filter((r) => r.details?.['securityFailure'] === true).length,
      fieldMappingErrorCount: filtered.filter((r) => r.details?.['fieldMappingError'] === true).length,
    };
  }

  /** Calculate latency percentiles for a tool/bank/env. */
  getLatencyPercentiles(
    toolId: string,
    bankId: string,
    env: string,
  ): { p50: number; p95: number; p99: number } {
    const filtered = this.filterRequests(toolId, bankId, env);
    const latencies = filtered.map((r) => r.latencyMs).sort((a, b) => a - b);

    return {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      p99: percentile(latencies, 99),
    };
  }

  /** Return a MetricsSummary, optionally filtered by toolId/bankId/env. */
  getSummary(toolId?: string, bankId?: string, env?: string): MetricsSummary {
    const filtered = this.requests.filter((r) => {
      if (toolId && r.toolId !== toolId) return false;
      if (bankId && r.bankId !== bankId) return false;
      if (env && r.environment !== env) return false;
      return true;
    });

    const latencies = filtered.map((r) => r.latencyMs).sort((a, b) => a - b);
    const totalRequests = filtered.length;
    const successCount = filtered.filter((r) => r.success).length;
    const errorCount = totalRequests - successCount;
    const avgLatency = totalRequests > 0 ? latencies.reduce((s, v) => s + v, 0) / totalRequests : 0;

    const timestamps = filtered.map((r) => r.timestamp.getTime());
    const start = timestamps.length > 0 ? new Date(Math.min(...timestamps)) : new Date();
    const end = timestamps.length > 0 ? new Date(Math.max(...timestamps)) : new Date();

    return {
      toolId: toolId ?? '*',
      bankId: bankId ?? '*',
      period: { start, end },
      totalRequests,
      successRate: totalRequests > 0 ? successCount / totalRequests : 0,
      avgLatency,
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      p99: percentile(latencies, 99),
      errorRate: totalRequests > 0 ? errorCount / totalRequests : 0,
    };
  }

  /** Return time-series data suitable for sparkline charts. */
  getSparklineData(
    toolId: string,
    bankId: string,
    env: string,
    points: number = 20,
  ): SparklinePoint[] {
    const filtered = this.filterRequests(toolId, bankId, env);
    if (filtered.length === 0) return [];

    const timestamps = filtered.map((r) => r.timestamp.getTime());
    const minTs = Math.min(...timestamps);
    const maxTs = Math.max(...timestamps);
    const bucketSize = Math.max(1, (maxTs - minTs) / points);

    const buckets: SparklinePoint[] = [];
    for (let i = 0; i < points; i++) {
      const bucketStart = minTs + i * bucketSize;
      const bucketEnd = bucketStart + bucketSize;
      const inBucket = filtered.filter((r) => {
        const t = r.timestamp.getTime();
        return t >= bucketStart && t < bucketEnd;
      });

      const latencies = inBucket.map((r) => r.latencyMs);
      buckets.push({
        timestamp: new Date(bucketStart),
        requestCount: inBucket.length,
        errorCount: inBucket.filter((r) => !r.success).length,
        avgLatency: latencies.length > 0 ? latencies.reduce((s, v) => s + v, 0) / latencies.length : 0,
      });
    }

    return buckets;
  }

  /** Clear all stored metrics. */
  reset(): void {
    this.requests.length = 0;
    this.logger.info('metrics store cleared');
  }

  private filterRequests(
    toolId: string,
    bankId: string,
    env: string,
    windowMinutes?: number,
  ): RawRequest[] {
    const cutoff = windowMinutes != null ? Date.now() - windowMinutes * 60_000 : 0;
    return this.requests.filter(
      (r) =>
        r.toolId === toolId &&
        r.bankId === bankId &&
        r.environment === env &&
        r.timestamp.getTime() >= cutoff,
    );
  }
}
