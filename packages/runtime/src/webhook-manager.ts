import { createHmac } from 'node:crypto';
import pino from 'pino';
import { query } from './db.js';

const logger = pino({ name: 'webhook-manager', level: process.env['LOG_LEVEL'] ?? 'info' });

const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 5000, 30000]; // 1s, 5s, 30s

export interface WebhookEndpoint {
  id: string;
  tenantId: string;
  url: string;
  events: string[];
  secret: string;
  active: boolean;
  description: string;
  failureCount: number;
  lastTriggeredAt: string | null;
}

export interface WebhookEvent {
  type: string;
  tenantId: string;
  data: Record<string, unknown>;
  timestamp?: string;
}

/**
 * Sign a webhook payload with HMAC-SHA256.
 */
function signPayload(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

/**
 * Deliver a webhook with retries and exponential backoff.
 */
async function deliverWebhook(endpoint: WebhookEndpoint, event: WebhookEvent): Promise<boolean> {
  const payload = JSON.stringify({
    id: crypto.randomUUID(),
    type: event.type,
    data: event.data,
    timestamp: event.timestamp ?? new Date().toISOString(),
  });

  const signature = signPayload(payload, endpoint.secret);

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      await new Promise(r => setTimeout(r, RETRY_DELAYS[attempt - 1] ?? 30000));
    }

    const start = Date.now();
    try {
      const res = await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-BankBridge-Signature': `sha256=${signature}`,
          'X-BankBridge-Event': event.type,
          'X-BankBridge-Delivery': crypto.randomUUID(),
          'User-Agent': 'BankBridge-Webhook/1.0',
        },
        body: payload,
        signal: AbortSignal.timeout(10000),
      });

      const latencyMs = Date.now() - start;
      const responseBody = await res.text().catch(() => '');

      // Log delivery
      await query(
        `INSERT INTO webhook_deliveries (webhook_id, event_type, payload, response_status, response_body, latency_ms, success, attempt)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [endpoint.id, event.type, payload, res.status, responseBody.slice(0, 1000), latencyMs, res.ok, attempt + 1],
      ).catch(() => {});

      if (res.ok) {
        await query('UPDATE webhook_endpoints SET last_triggered_at = NOW(), failure_count = 0 WHERE id = $1', [endpoint.id]).catch(() => {});
        logger.info({ webhookId: endpoint.id, event: event.type, latencyMs }, 'Webhook delivered');
        return true;
      }

      logger.warn({ webhookId: endpoint.id, status: res.status, attempt: attempt + 1 }, 'Webhook delivery failed, retrying');
    } catch (err) {
      const latencyMs = Date.now() - start;
      logger.warn({ webhookId: endpoint.id, err, attempt: attempt + 1 }, 'Webhook delivery error');

      await query(
        `INSERT INTO webhook_deliveries (webhook_id, event_type, payload, latency_ms, success, attempt)
         VALUES ($1, $2, $3, $4, false, $5)`,
        [endpoint.id, event.type, payload, latencyMs, attempt + 1],
      ).catch(() => {});
    }
  }

  // All retries exhausted
  await query(
    'UPDATE webhook_endpoints SET failure_count = failure_count + 1, last_failure_at = NOW() WHERE id = $1',
    [endpoint.id],
  ).catch(() => {});

  // Disable webhook after 10 consecutive failures
  const result = await query<{ failure_count: number }>('SELECT failure_count FROM webhook_endpoints WHERE id = $1', [endpoint.id]);
  if ((result.rows[0]?.failure_count ?? 0) >= 10) {
    await query('UPDATE webhook_endpoints SET active = false WHERE id = $1', [endpoint.id]);
    logger.error({ webhookId: endpoint.id }, 'Webhook disabled after 10 consecutive failures');
  }

  return false;
}

/**
 * Trigger webhooks for all active endpoints matching the event type.
 */
export async function triggerWebhooks(event: WebhookEvent): Promise<number> {
  try {
    const endpoints = await query<{ id: string; tenant_id: string; url: string; events: string[]; secret: string; active: boolean; description: string; failure_count: number; last_triggered_at: string }>(
      `SELECT * FROM webhook_endpoints WHERE tenant_id = $1 AND active = true AND (events @> ARRAY[$2] OR events @> ARRAY['*'])`,
      [event.tenantId, event.type],
    );

    if (endpoints.rows.length === 0) return 0;

    let delivered = 0;
    for (const row of endpoints.rows) {
      const endpoint: WebhookEndpoint = {
        id: row.id, tenantId: row.tenant_id, url: row.url, events: row.events,
        secret: row.secret, active: row.active, description: row.description,
        failureCount: row.failure_count, lastTriggeredAt: row.last_triggered_at,
      };
      // Fire and forget — don't block the caller
      deliverWebhook(endpoint, event).then(ok => { if (ok) delivered++; }).catch(() => {});
    }

    return endpoints.rows.length; // Return count of endpoints attempted
  } catch (err) {
    logger.error({ err, event: event.type }, 'Failed to trigger webhooks');
    return 0;
  }
}

/**
 * Register a new webhook endpoint.
 */
export async function registerWebhook(tenantId: string, data: {
  url: string;
  events?: string[];
  description?: string;
}): Promise<WebhookEndpoint> {
  // Validate URL
  try { new URL(data.url); } catch { throw new Error('Invalid webhook URL'); }

  const secret = crypto.randomUUID().replace(/-/g, '');
  const result = await query<{ id: string }>(
    `INSERT INTO webhook_endpoints (tenant_id, url, events, secret, description)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [tenantId, data.url, data.events ?? ['*'], secret, data.description ?? ''],
  );

  logger.info({ tenantId, url: data.url, events: data.events }, 'Webhook registered');

  return {
    id: result.rows[0]!.id, tenantId, url: data.url,
    events: data.events ?? ['*'], secret, active: true,
    description: data.description ?? '', failureCount: 0, lastTriggeredAt: null,
  };
}

/**
 * List webhook endpoints for a tenant.
 */
export async function listWebhooks(tenantId: string): Promise<WebhookEndpoint[]> {
  const result = await query(
    'SELECT * FROM webhook_endpoints WHERE tenant_id = $1 ORDER BY created_at DESC',
    [tenantId],
  );
  return result.rows.map((r: Record<string, unknown>) => ({
    id: r['id'] as string, tenantId: r['tenant_id'] as string,
    url: r['url'] as string, events: r['events'] as string[],
    secret: r['secret'] as string, active: r['active'] as boolean,
    description: r['description'] as string, failureCount: r['failure_count'] as number,
    lastTriggeredAt: r['last_triggered_at'] as string | null,
  }));
}

/**
 * Delete (deactivate) a webhook endpoint.
 */
export async function deleteWebhook(tenantId: string, webhookId: string): Promise<boolean> {
  const result = await query('DELETE FROM webhook_endpoints WHERE id = $1 AND tenant_id = $2', [webhookId, tenantId]);
  return (result.rowCount ?? 0) > 0;
}
