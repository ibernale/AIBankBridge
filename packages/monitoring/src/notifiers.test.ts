import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SlackNotifier, WebhookNotifier, PagerDutyNotifier } from './notifiers.js';
import type { AlertEvent } from './types.js';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeEvent(overrides: Partial<AlertEvent> = {}): AlertEvent {
  return {
    ruleId: 'rule-1',
    ruleName: 'High Error Rate',
    metricValue: 0.25,
    threshold: 0.1,
    triggeredAt: new Date('2024-01-15T10:00:00Z'),
    ...overrides,
  };
}

function mockFetchOk(body: unknown = 'ok') {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => body,
    text: async () => String(body),
  });
}

function mockFetchFail(status = 500, statusText = 'Internal Server Error') {
  return vi.fn().mockResolvedValue({
    ok: false,
    status,
    statusText,
  });
}

// ─── SlackNotifier ────────────────────────────────────────────────────────────

describe('SlackNotifier', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = mockFetchOk();
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('POSTs to the webhook URL with JSON Content-Type', async () => {
    const notifier = new SlackNotifier('https://hooks.slack.com/T123/B456/xyz');
    await notifier.notify([makeEvent()]);

    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://hooks.slack.com/T123/B456/xyz');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(init.method).toBe('POST');
  });

  it('payload contains triggered rule name and metric value', async () => {
    const notifier = new SlackNotifier('https://hooks.slack.com/test');
    const event = makeEvent({ ruleName: 'Low Balance Alert', metricValue: 0.05, threshold: 0.1 });
    await notifier.notify([event]);

    const body = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string) as {
      attachments: Array<{ fields: Array<{ title: string; value: string }> }>;
    };
    const field = body.attachments[0]!.fields[0]!;
    expect(field.title).toBe('Low Balance Alert');
    expect(field.value).toContain('0.0500'); // toFixed(4)
    expect(field.value).toContain('0.1');    // threshold
  });

  it('includes channel override when provided', async () => {
    const notifier = new SlackNotifier('https://hooks.slack.com/test', '#alerts-prod');
    await notifier.notify([makeEvent()]);

    const body = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string) as {
      channel: string;
    };
    expect(body.channel).toBe('#alerts-prod');
  });

  it('omits channel key when not provided', async () => {
    const notifier = new SlackNotifier('https://hooks.slack.com/test');
    await notifier.notify([makeEvent()]);

    const body = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string) as Record<string, unknown>;
    expect(body).not.toHaveProperty('channel');
  });

  it('handles multiple events in one call', async () => {
    const notifier = new SlackNotifier('https://hooks.slack.com/test');
    const events = [makeEvent({ ruleName: 'Rule A' }), makeEvent({ ruleName: 'Rule B' })];
    await notifier.notify(events);

    const body = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string) as {
      text: string;
      attachments: Array<{ fields: unknown[] }>;
    };
    expect(body.text).toContain('2 rules triggered');
    expect(body.attachments[0]!.fields).toHaveLength(2);
  });

  it('throws on non-2xx HTTP response', async () => {
    vi.stubGlobal('fetch', mockFetchFail(403, 'Forbidden'));
    const notifier = new SlackNotifier('https://hooks.slack.com/test');
    await expect(notifier.notify([makeEvent()])).rejects.toThrow('HTTP 403 Forbidden');
  });
});

// ─── WebhookNotifier ──────────────────────────────────────────────────────────

describe('WebhookNotifier', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = mockFetchOk();
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('POSTs to the configured URL', async () => {
    const notifier = new WebhookNotifier('https://my-receiver.example.com/alerts');
    await notifier.notify([makeEvent()]);

    const [url] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://my-receiver.example.com/alerts');
  });

  it('payload shape matches contract', async () => {
    const notifier = new WebhookNotifier('https://example.com/hook');
    const event = makeEvent({ ruleId: 'r-99', ruleName: 'Spike', metricValue: 9.99, threshold: 5 });
    await notifier.notify([event]);

    const body = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string) as {
      service: string;
      alertCount: number;
      alerts: Array<{ ruleId: string; ruleName: string; metricValue: number; threshold: number }>;
    };
    expect(body.service).toBe('bankbridge-runtime');
    expect(body.alertCount).toBe(1);
    expect(body.alerts[0]!.ruleId).toBe('r-99');
    expect(body.alerts[0]!.metricValue).toBe(9.99);
  });

  it('merges custom headers with Content-Type', async () => {
    const notifier = new WebhookNotifier('https://example.com/hook', {
      Authorization: 'Bearer secret-token',
    });
    await notifier.notify([makeEvent()]);

    const headers = (fetchSpy.mock.calls[0] as [string, RequestInit])[1].headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['Authorization']).toBe('Bearer secret-token');
  });

  it('throws on non-2xx HTTP response', async () => {
    vi.stubGlobal('fetch', mockFetchFail(401, 'Unauthorized'));
    const notifier = new WebhookNotifier('https://example.com/hook');
    await expect(notifier.notify([makeEvent()])).rejects.toThrow('HTTP 401 Unauthorized');
  });
});

// ─── PagerDutyNotifier ────────────────────────────────────────────────────────

describe('PagerDutyNotifier', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = mockFetchOk({ status: 'success', message: 'Event processed', dedup_key: 'rule-1' });
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends one request per event (de-duplicated by ruleId)', async () => {
    const notifier = new PagerDutyNotifier('integration-key-abc');
    const events = [makeEvent({ ruleId: 'r-1' }), makeEvent({ ruleId: 'r-2' })];
    await notifier.notify(events);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('uses PagerDuty Events API v2 endpoint', async () => {
    const notifier = new PagerDutyNotifier('integration-key-abc');
    await notifier.notify([makeEvent()]);

    const [url] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://events.pagerduty.com/v2/enqueue');
  });

  it('payload contains routing_key, dedup_key, and trigger action', async () => {
    const notifier = new PagerDutyNotifier('my-routing-key');
    const event = makeEvent({ ruleId: 'rule-dedup-42', ruleName: 'P95 Latency' });
    await notifier.notify([event]);

    const body = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string) as {
      routing_key: string;
      event_action: string;
      dedup_key: string;
      payload: { summary: string; source: string; severity: string };
    };
    expect(body.routing_key).toBe('my-routing-key');
    expect(body.event_action).toBe('trigger');
    expect(body.dedup_key).toBe('rule-dedup-42');
    expect(body.payload.severity).toBe('error');
    expect(body.payload.summary).toContain('P95 Latency');
  });

  it('uses custom source when provided', async () => {
    const notifier = new PagerDutyNotifier('key', 'my-service');
    await notifier.notify([makeEvent()]);

    const body = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string) as {
      payload: { source: string };
    };
    expect(body.payload.source).toBe('my-service');
  });

  it('defaults source to bankbridge-runtime', async () => {
    const notifier = new PagerDutyNotifier('key');
    await notifier.notify([makeEvent()]);

    const body = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string) as {
      payload: { source: string };
    };
    expect(body.payload.source).toBe('bankbridge-runtime');
  });

  it('throws on non-2xx HTTP response', async () => {
    vi.stubGlobal('fetch', mockFetchFail(429, 'Too Many Requests'));
    const notifier = new PagerDutyNotifier('key');
    await expect(notifier.notify([makeEvent()])).rejects.toThrow('HTTP 429');
  });
});
