import pino from 'pino';
import type { ConnectorRegistryEntry, ConnectorStatus } from './types.js';

export class ConnectorRegistry {
  private readonly connectors: Map<string, ConnectorRegistryEntry[]> = new Map();
  private readonly logger: pino.Logger;

  constructor(logger?: pino.Logger) {
    this.logger = logger ?? pino({ name: 'connector-registry' });
  }

  register(entry: ConnectorRegistryEntry): void {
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
  }

  unregister(toolName: string, bankId: string): boolean {
    const existing = this.connectors.get(toolName);
    if (!existing) return false;

    const idx = existing.findIndex((e) => e.bankId === bankId);
    if (idx < 0) return false;

    existing.splice(idx, 1);
    if (existing.length === 0) {
      this.connectors.delete(toolName);
    }

    this.logger.info({ toolName, bankId }, 'Unregistered connector');
    return true;
  }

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
}
