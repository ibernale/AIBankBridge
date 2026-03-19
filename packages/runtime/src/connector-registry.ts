import pg from 'pg';
import pino from 'pino';
import type { ConnectorRegistryEntry, ConnectorStatus } from './types.js';

export class ConnectorRegistry {
  private readonly connectors: Map<string, ConnectorRegistryEntry[]> = new Map();
  private readonly logger: pino.Logger;
  private readonly pool?: pg.Pool;

  /**
   * @param logger  Optional pino logger (defaults to module logger)
   * @param pool    Optional pg.Pool for PostgreSQL persistence.
   *                When provided, register/unregister write through to DB
   *                and hydrate() loads state from DB on startup.
   *                When omitted the registry is purely in-memory (useful for tests).
   */
  constructor(logger?: pino.Logger, pool?: pg.Pool) {
    this.logger = logger ?? pino({ name: 'connector-registry' });
    this.pool = pool;
  }

  // ─── Startup ────────────────────────────────────────────────────────────────

  /**
   * Populate the in-memory registry from the `connector_registry` DB table.
   * Call once during server startup to restore state after a restart.
   * No-op when pool is not configured.
   */
  async hydrate(tenantId: string = 'default'): Promise<void> {
    if (!this.pool) return;

    const client = await this.pool.connect();
    try {
      await client.query('SET app.current_tenant_id = $1', [tenantId]);
      const result = await client.query<{ entry_data: ConnectorRegistryEntry }>(
        `SELECT entry_data FROM connector_registry WHERE tenant_id = $1`,
        [tenantId],
      );

      for (const row of result.rows) {
        const entry = row.entry_data;
        const existing = this.connectors.get(entry.toolName) ?? [];
        const idx = existing.findIndex((e) => e.bankId === entry.bankId);
        if (idx >= 0) {
          existing[idx] = entry;
        } else {
          existing.push(entry);
        }
        this.connectors.set(entry.toolName, existing);
      }

      this.logger.info(
        { count: result.rowCount ?? 0, tenantId },
        'ConnectorRegistry hydrated from DB',
      );
    } catch (err) {
      this.logger.warn({ err }, 'Failed to hydrate ConnectorRegistry from DB — starting empty');
    } finally {
      await client.query('RESET app.current_tenant_id').catch(() => {});
      client.release();
    }
  }

  // ─── Mutations ──────────────────────────────────────────────────────────────

  /**
   * Register (or replace) a connector entry.
   * In-memory update is synchronous; DB write is fire-and-forget.
   */
  register(entry: ConnectorRegistryEntry, tenantId: string = 'default'): void {
    const existing = this.connectors.get(entry.toolName) ?? [];

    // Replace if same bankId already registered for this tool
    const idx = existing.findIndex((e) => e.bankId === entry.bankId);
    if (idx >= 0) {
      existing[idx] = entry;
      this.logger.info(
        { toolName: entry.toolName, bankId: entry.bankId },
        'Updated existing connector registration',
      );
    } else {
      existing.push(entry);
      this.logger.info(
        { toolName: entry.toolName, bankId: entry.bankId },
        'Registered new connector',
      );
    }

    this.connectors.set(entry.toolName, existing);

    // Persist to DB (fire-and-forget — errors are logged, not thrown)
    if (this.pool) void this._dbUpsert(entry, tenantId);
  }

  /**
   * Unregister a connector.
   * In-memory update is synchronous; DB delete is fire-and-forget.
   */
  unregister(toolName: string, bankId: string, tenantId: string = 'default'): boolean {
    const existing = this.connectors.get(toolName);
    if (!existing) return false;

    const idx = existing.findIndex((e) => e.bankId === bankId);
    if (idx < 0) return false;

    existing.splice(idx, 1);
    if (existing.length === 0) {
      this.connectors.delete(toolName);
    }

    this.logger.info({ toolName, bankId }, 'Unregistered connector');

    // Persist to DB (fire-and-forget)
    if (this.pool) void this._dbDelete(toolName, bankId, tenantId);

    return true;
  }

  // ─── Reads (synchronous, served from in-memory Map) ─────────────────────────

  getConnectors(toolName: string): ConnectorRegistryEntry[] {
    return this.connectors.get(toolName) ?? [];
  }

  getConnector(toolName: string, bankId: string): ConnectorRegistryEntry | undefined {
    const entries = this.connectors.get(toolName);
    if (!entries) return undefined;
    return entries.find((e) => e.bankId === bankId);
  }

  getAllTools(): string[] {
    return [...this.connectors.keys()];
  }

  getHealthStatus(): Record<string, { bankId: string; status: ConnectorStatus; healthy: boolean }[]> {
    const result: Record<string, { bankId: string; status: ConnectorStatus; healthy: boolean }[]> = {};

    for (const [toolName, entries] of this.connectors) {
      result[toolName] = entries.map((e) => ({
        bankId: e.bankId,
        status: e.status,
        healthy: e.healthStatus.healthy,
      }));
    }

    return result;
  }

  /**
   * Select the best available connector for a tool.
   * Prefers active+healthy connectors with lowest error rate.
   */
  selectBest(toolName: string): ConnectorRegistryEntry | undefined {
    const entries = this.connectors.get(toolName);
    if (!entries || entries.length === 0) return undefined;

    // Filter to active connectors first
    const active = entries.filter((e) => e.status === 'active');
    if (active.length === 0) return entries[0]; // fallback to first available

    // Among active, prefer healthy with lowest error rate
    const healthy = active.filter((e) => e.healthStatus.healthy);
    const pool = healthy.length > 0 ? healthy : active;

    return pool.sort((a, b) => a.healthStatus.errorRate - b.healthStatus.errorRate)[0];
  }

  // ─── Private DB helpers ──────────────────────────────────────────────────────

  private async _dbUpsert(entry: ConnectorRegistryEntry, tenantId: string): Promise<void> {
    const client = await this.pool!.connect();
    try {
      await client.query('SET app.current_tenant_id = $1', [tenantId]);
      await client.query(
        `INSERT INTO connector_registry (id, tool_name, bank_id, tenant_id, entry_data, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (tool_name, bank_id, tenant_id) DO UPDATE SET
           id         = EXCLUDED.id,
           entry_data = EXCLUDED.entry_data,
           updated_at = NOW()`,
        [entry.id, entry.toolName, entry.bankId, tenantId, JSON.stringify(entry)],
      );
    } catch (err) {
      this.logger.warn({ err, toolName: entry.toolName, bankId: entry.bankId }, 'Failed to persist connector to DB');
    } finally {
      await client.query('RESET app.current_tenant_id').catch(() => {});
      client.release();
    }
  }

  private async _dbDelete(toolName: string, bankId: string, tenantId: string): Promise<void> {
    const client = await this.pool!.connect();
    try {
      await client.query('SET app.current_tenant_id = $1', [tenantId]);
      await client.query(
        `DELETE FROM connector_registry WHERE tool_name = $1 AND bank_id = $2 AND tenant_id = $3`,
        [toolName, bankId, tenantId],
      );
    } catch (err) {
      this.logger.warn({ err, toolName, bankId }, 'Failed to remove connector from DB');
    } finally {
      await client.query('RESET app.current_tenant_id').catch(() => {});
      client.release();
    }
  }
}
