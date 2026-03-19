import pino from 'pino';
import { v4 as uuidv4 } from 'uuid';
import type { AlertRule, AlertEvent, MetricPoint } from './types.js';
import type { NotificationChannel } from './notifiers.js';

type AlertHandler = (events: AlertEvent[]) => void;

function compare(value: number, threshold: number, op: AlertRule['comparison']): boolean {
  switch (op) {
    case 'gt':
      return value > threshold;
    case 'lt':
      return value < threshold;
    case 'gte':
      return value >= threshold;
    case 'lte':
      return value <= threshold;
  }
}

function extractMetric(metrics: MetricPoint, metricName: string): number | undefined {
  switch (metricName) {
    case 'errorRate':
      return metrics.requestCount > 0 ? metrics.errorCount / metrics.requestCount : 0;
    case 'successRate':
      return metrics.requestCount > 0 ? metrics.successCount / metrics.requestCount : 0;
    case 'latencyP50':
      return metrics.latencyP50;
    case 'latencyP95':
      return metrics.latencyP95;
    case 'latencyP99':
      return metrics.latencyP99;
    case 'requestCount':
      return metrics.requestCount;
    case 'errorCount':
      return metrics.errorCount;
    case 'securityFailureCount':
      return metrics.securityFailureCount;
    case 'tokenRefreshCount':
      return metrics.tokenRefreshCount;
    case 'fieldMappingErrorCount':
      return metrics.fieldMappingErrorCount;
    default:
      return undefined;
  }
}

export class AlertManager {
  private readonly rules: Map<string, AlertRule> = new Map();
  private readonly handlers: AlertHandler[] = [];
  private readonly channels: Map<string, NotificationChannel> = new Map();
  private readonly logger: pino.Logger;

  constructor(logger?: pino.Logger) {
    this.logger = (logger ?? pino({ name: 'alert-manager' })).child({ component: 'AlertManager' });
    this.registerDefaultRules();
  }

  /** Add an alert rule. If no id is provided, one will be generated. */
  addRule(rule: AlertRule): AlertRule {
    const finalRule: AlertRule = { ...rule, id: rule.id || uuidv4() };
    this.rules.set(finalRule.id, finalRule);
    this.logger.info({ ruleId: finalRule.id, name: finalRule.name }, 'alert rule added');
    return finalRule;
  }

  /** Remove an alert rule by id. */
  removeRule(ruleId: string): boolean {
    const removed = this.rules.delete(ruleId);
    if (removed) {
      this.logger.info({ ruleId }, 'alert rule removed');
    }
    return removed;
  }

  /** Return all registered alert rules. */
  getRules(): AlertRule[] {
    return Array.from(this.rules.values());
  }

  /** Evaluate all enabled rules against the provided metrics. Returns triggered AlertEvents. */
  evaluate(metrics: MetricPoint): AlertEvent[] {
    const events: AlertEvent[] = [];

    for (const rule of this.rules.values()) {
      if (!rule.enabled) continue;

      // If rule is scoped to a specific tool/bank, skip non-matching metrics
      if (rule.mcpToolId && rule.mcpToolId !== metrics.mcpToolId) continue;
      if (rule.bankId && rule.bankId !== metrics.bankId) continue;

      const value = extractMetric(metrics, rule.metricName);
      if (value === undefined) {
        this.logger.warn({ ruleId: rule.id, metricName: rule.metricName }, 'unknown metric name');
        continue;
      }

      if (compare(value, rule.threshold, rule.comparison)) {
        const event: AlertEvent = {
          ruleId: rule.id,
          ruleName: rule.name,
          metricValue: value,
          threshold: rule.threshold,
          triggeredAt: new Date(),
        };
        events.push(event);
        this.logger.warn(
          { ruleId: rule.id, metricValue: value, threshold: rule.threshold },
          'alert triggered',
        );
      }
    }

    if (events.length > 0) {
      for (const handler of this.handlers) {
        try {
          handler(events);
        } catch (err) {
          this.logger.error({ err }, 'alert handler threw an error');
        }
      }

      // Group events by notificationChannel and dispatch to registered channels
      const grouped = new Map<string, AlertEvent[]>();
      for (const event of events) {
        const rule = this.rules.get(event.ruleId);
        const channelName = rule?.notificationChannel ?? 'default';
        const bucket = grouped.get(channelName) ?? [];
        bucket.push(event);
        grouped.set(channelName, bucket);
      }

      for (const [channelName, channelEvents] of grouped) {
        const channel = this.channels.get(channelName);
        if (!channel) continue;
        // Fire-and-forget: don't block evaluate() on network I/O
        void channel.notify(channelEvents).catch((err: unknown) => {
          this.logger.error({ err, channelName }, 'notification channel delivery failed');
        });
      }
    }

    return events;
  }

  /** Register a callback that fires whenever alerts are triggered. */
  onAlert(callback: AlertHandler): void {
    this.handlers.push(callback);
  }

  /**
   * Register a named notification channel (Slack, PagerDuty, webhook, etc.).
   * Use the same name in `AlertRule.notificationChannel` to route alerts here.
   */
  registerChannel(name: string, channel: NotificationChannel): void {
    this.channels.set(name, channel);
    this.logger.info({ channelName: name }, 'notification channel registered');
  }

  private evaluationInterval: ReturnType<typeof setInterval> | null = null;

  /**
   * Start periodic alert evaluation. Calls the metricsProvider every intervalMs
   * to get current metric points, and evaluates all rules against each one.
   */
  startPeriodicEvaluation(
    metricsProvider: () => MetricPoint[],
    intervalMs: number = 60000,
  ): void {
    if (this.evaluationInterval) {
      this.logger.warn('Periodic evaluation already running, stopping previous');
      this.stopPeriodicEvaluation();
    }

    this.logger.info({ intervalMs }, 'Starting periodic alert evaluation');
    this.evaluationInterval = setInterval(() => {
      const metricPoints = metricsProvider();
      for (const metrics of metricPoints) {
        this.evaluate(metrics);
      }
    }, intervalMs);
  }

  /** Stop periodic evaluation. */
  stopPeriodicEvaluation(): void {
    if (this.evaluationInterval) {
      clearInterval(this.evaluationInterval);
      this.evaluationInterval = null;
      this.logger.info('Periodic alert evaluation stopped');
    }
  }

  private registerDefaultRules(): void {
    this.addRule({
      id: 'default-error-rate',
      name: 'High Error Rate',
      metricName: 'errorRate',
      threshold: 0.1,
      comparison: 'gt',
      windowMinutes: 5,
      enabled: true,
      notificationChannel: 'default',
    });

    this.addRule({
      id: 'default-latency-p95',
      name: 'High P95 Latency',
      metricName: 'latencyP95',
      threshold: 5000,
      comparison: 'gt',
      windowMinutes: 5,
      enabled: true,
      notificationChannel: 'default',
    });

    this.addRule({
      id: 'default-success-rate',
      name: 'Low Success Rate',
      metricName: 'successRate',
      threshold: 0.9,
      comparison: 'lt',
      windowMinutes: 5,
      enabled: true,
      notificationChannel: 'default',
    });
  }
}
