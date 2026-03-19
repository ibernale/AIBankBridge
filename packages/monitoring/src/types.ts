export interface MetricPoint {
  mcpToolId: string;
  bankId: string;
  environment: string;
  timestamp: Date;
  requestCount: number;
  successCount: number;
  errorCount: number;
  latencyP50: number;
  latencyP95: number;
  latencyP99: number;
  tokenRefreshCount: number;
  securityFailureCount: number;
  fieldMappingErrorCount: number;
}

export interface AlertRule {
  id: string;
  name: string;
  mcpToolId?: string;
  bankId?: string;
  metricName: string;
  threshold: number;
  comparison: 'gt' | 'lt' | 'gte' | 'lte';
  windowMinutes: number;
  enabled: boolean;
  notificationChannel: string;
}

export interface AlertEvent {
  ruleId: string;
  ruleName: string;
  metricValue: number;
  threshold: number;
  triggeredAt: Date;
  resolved?: boolean;
}

export interface MetricsSummary {
  toolId: string;
  bankId: string;
  period: { start: Date; end: Date };
  totalRequests: number;
  successRate: number;
  avgLatency: number;
  p50: number;
  p95: number;
  p99: number;
  errorRate: number;
}
