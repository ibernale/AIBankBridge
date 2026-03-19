/**
 * Notification channels for AlertManager.
 *
 * Each channel implements NotificationChannel and is registered with
 * AlertManager.registerChannel(name, notifier). When an alert rule fires
 * and rule.notificationChannel matches the name, notify() is called.
 *
 * Built-in channels:
 *   SlackNotifier      — Slack Incoming Webhook
 *   WebhookNotifier    — Generic HTTP POST (JSON payload)
 *   PagerDutyNotifier  — PagerDuty Events API v2
 */

import type { AlertEvent } from './types.js';

// ─── Interface ───────────────────────────────────────────────────────────────

export interface NotificationChannel {
  /**
   * Called when one or more alert rules fire.
   * Throw to signal delivery failure (AlertManager logs the error).
   */
  notify(events: AlertEvent[]): Promise<void>;
}

// ─── Slack ────────────────────────────────────────────────────────────────────

export class SlackNotifier implements NotificationChannel {
  /**
   * @param webhookUrl  Slack Incoming Webhook URL
   *                    https://api.slack.com/messaging/webhooks
   * @param channel     Override the webhook's default channel (optional)
   */
  constructor(
    private readonly webhookUrl: string,
    private readonly channel?: string,
  ) {}

  async notify(events: AlertEvent[]): Promise<void> {
    const payload = {
      text: `🚨 *BankBridge Alert* — ${events.length} rule${events.length !== 1 ? 's' : ''} triggered`,
      ...(this.channel ? { channel: this.channel } : {}),
      attachments: [
        {
          color: 'danger',
          fields: events.map((e) => ({
            title: e.ruleName,
            value: `Value: \`${e.metricValue.toFixed(4)}\` | Threshold: \`${e.threshold}\``,
            short: true,
          })),
          footer: 'BankBridge AlertManager',
          ts: String(Math.floor(events[0]!.triggeredAt.getTime() / 1000)),
        },
      ],
    };

    const res = await fetch(this.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      throw new Error(`Slack notification failed: HTTP ${res.status} ${res.statusText}`);
    }
  }
}

// ─── Generic HTTP Webhook ─────────────────────────────────────────────────────

export class WebhookNotifier implements NotificationChannel {
  /**
   * @param url      HTTP(S) endpoint that accepts POST with JSON body
   * @param headers  Additional request headers (e.g. Authorization)
   */
  constructor(
    private readonly url: string,
    private readonly headers: Record<string, string> = {},
  ) {}

  async notify(events: AlertEvent[]): Promise<void> {
    const payload = {
      service: 'bankbridge-runtime',
      triggeredAt: new Date().toISOString(),
      alertCount: events.length,
      alerts: events.map((e) => ({
        ruleId: e.ruleId,
        ruleName: e.ruleName,
        metricValue: e.metricValue,
        threshold: e.threshold,
        triggeredAt: e.triggeredAt.toISOString(),
      })),
    };

    const res = await fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.headers },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      throw new Error(`Webhook notification failed: HTTP ${res.status} ${res.statusText}`);
    }
  }
}

// ─── PagerDuty (Events API v2) ────────────────────────────────────────────────

export class PagerDutyNotifier implements NotificationChannel {
  private static readonly EVENTS_URL = 'https://events.pagerduty.com/v2/enqueue';

  /**
   * @param integrationKey  PagerDuty service integration key (routing key)
   * @param source          Logical name of the source system
   */
  constructor(
    private readonly integrationKey: string,
    private readonly source: string = 'bankbridge-runtime',
  ) {}

  async notify(events: AlertEvent[]): Promise<void> {
    // PagerDuty Events API v2 expects one payload per incident
    // De-duplicate by ruleId so each rule triggers at most one incident
    await Promise.all(
      events.map(async (event) => {
        const payload = {
          routing_key: this.integrationKey,
          event_action: 'trigger',
          dedup_key: event.ruleId,
          payload: {
            summary: `${event.ruleName}: ${event.metricValue.toFixed(4)} (threshold: ${event.threshold})`,
            source: this.source,
            severity: 'error',
            timestamp: event.triggeredAt.toISOString(),
            custom_details: {
              ruleId: event.ruleId,
              ruleName: event.ruleName,
              metricValue: event.metricValue,
              threshold: event.threshold,
            },
          },
        };

        const res = await fetch(PagerDutyNotifier.EVENTS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          throw new Error(`PagerDuty notification failed for rule ${event.ruleId}: HTTP ${res.status}`);
        }
      }),
    );
  }
}
