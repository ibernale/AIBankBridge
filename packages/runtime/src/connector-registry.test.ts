import { describe, it, expect, beforeEach } from 'vitest';
import { ConnectorRegistry } from './connector-registry.js';
import type { ConnectorRegistryEntry } from './types.js';

const silentLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silentLogger,
} as any;

function makeEntry(
  overrides: Partial<ConnectorRegistryEntry> = {},
): ConnectorRegistryEntry {
  return {
    id: overrides.id ?? 'conn-1',
    toolName: overrides.toolName ?? 'getBalance',
    bankId: overrides.bankId ?? 'santander',
    bankName: overrides.bankName ?? 'Santander',
    status: overrides.status ?? 'active',
    version: overrides.version ?? '1.0.0',
    lastDeployed: overrides.lastDeployed ?? '2024-01-01T00:00:00Z',
    healthStatus: overrides.healthStatus ?? {
      healthy: true,
      lastCheck: '2024-01-01T00:00:00Z',
      latencyMs: 120,
      errorRate: 0.01,
      consecutiveFailures: 0,
    },
  };
}

describe('ConnectorRegistry', () => {
  let registry: ConnectorRegistry;

  beforeEach(() => {
    registry = new ConnectorRegistry(silentLogger);
  });

  // -------------------------------------------------------
  // register
  // -------------------------------------------------------

  describe('register', () => {
    it('adds a new connector', () => {
      const entry = makeEntry();
      registry.register(entry);
      expect(registry.getConnector('getBalance', 'santander')).toBe(entry);
    });

    it('replaces existing connector for same tool + bankId', () => {
      const v1 = makeEntry({ version: '1.0.0' });
      const v2 = makeEntry({ version: '2.0.0' });
      registry.register(v1);
      registry.register(v2);

      const connectors = registry.getConnectors('getBalance');
      expect(connectors).toHaveLength(1);
      expect(connectors[0]!.version).toBe('2.0.0');
    });

    it('allows multiple banks for the same tool', () => {
      registry.register(makeEntry({ bankId: 'santander', bankName: 'Santander' }));
      registry.register(makeEntry({ bankId: 'bbva', bankName: 'BBVA', id: 'conn-2' }));

      const connectors = registry.getConnectors('getBalance');
      expect(connectors).toHaveLength(2);
    });
  });

  // -------------------------------------------------------
  // getConnectors
  // -------------------------------------------------------

  describe('getConnectors', () => {
    it('returns all connectors for a tool', () => {
      registry.register(makeEntry({ bankId: 'santander' }));
      registry.register(makeEntry({ bankId: 'bbva', id: 'conn-2' }));
      expect(registry.getConnectors('getBalance')).toHaveLength(2);
    });

    it('returns empty array for unknown tool', () => {
      expect(registry.getConnectors('nonExistent')).toEqual([]);
    });
  });

  // -------------------------------------------------------
  // getConnector
  // -------------------------------------------------------

  describe('getConnector', () => {
    it('returns specific connector by tool + bankId', () => {
      const entry = makeEntry({ bankId: 'bbva', bankName: 'BBVA' });
      registry.register(entry);
      expect(registry.getConnector('getBalance', 'bbva')).toBe(entry);
    });

    it('returns undefined for missing tool', () => {
      expect(registry.getConnector('unknown', 'santander')).toBeUndefined();
    });

    it('returns undefined for missing bankId within existing tool', () => {
      registry.register(makeEntry({ bankId: 'santander' }));
      expect(registry.getConnector('getBalance', 'bbva')).toBeUndefined();
    });
  });

  // -------------------------------------------------------
  // unregister
  // -------------------------------------------------------

  describe('unregister', () => {
    it('removes a connector and returns true', () => {
      registry.register(makeEntry());
      const removed = registry.unregister('getBalance', 'santander');
      expect(removed).toBe(true);
      expect(registry.getConnector('getBalance', 'santander')).toBeUndefined();
    });

    it('returns false when tool does not exist', () => {
      expect(registry.unregister('nonExistent', 'santander')).toBe(false);
    });

    it('returns false when bankId does not exist for the tool', () => {
      registry.register(makeEntry());
      expect(registry.unregister('getBalance', 'bbva')).toBe(false);
    });

    it('cleans up tool key when last connector is removed', () => {
      registry.register(makeEntry());
      registry.unregister('getBalance', 'santander');
      expect(registry.getAllTools()).toEqual([]);
    });

    it('keeps other connectors when one is removed', () => {
      registry.register(makeEntry({ bankId: 'santander' }));
      registry.register(makeEntry({ bankId: 'bbva', id: 'conn-2' }));
      registry.unregister('getBalance', 'santander');

      expect(registry.getConnectors('getBalance')).toHaveLength(1);
      expect(registry.getConnectors('getBalance')[0]!.bankId).toBe('bbva');
    });
  });

  // -------------------------------------------------------
  // getAllTools
  // -------------------------------------------------------

  describe('getAllTools', () => {
    it('returns unique tool names', () => {
      registry.register(makeEntry({ toolName: 'getBalance', bankId: 'santander' }));
      registry.register(makeEntry({ toolName: 'getBalance', bankId: 'bbva', id: 'c2' }));
      registry.register(makeEntry({ toolName: 'transfer', bankId: 'santander', id: 'c3' }));

      const tools = registry.getAllTools();
      expect(tools).toHaveLength(2);
      expect(tools).toContain('getBalance');
      expect(tools).toContain('transfer');
    });

    it('returns empty array when no connectors registered', () => {
      expect(registry.getAllTools()).toEqual([]);
    });
  });

  // -------------------------------------------------------
  // getHealthStatus
  // -------------------------------------------------------

  describe('getHealthStatus', () => {
    it('returns status for all registered connectors', () => {
      registry.register(makeEntry({ toolName: 'getBalance', bankId: 'santander', status: 'active' }));
      registry.register(
        makeEntry({
          toolName: 'getBalance',
          bankId: 'bbva',
          id: 'c2',
          status: 'error',
          healthStatus: {
            healthy: false,
            lastCheck: '2024-01-01T00:00:00Z',
            latencyMs: 5000,
            errorRate: 0.8,
            consecutiveFailures: 5,
          },
        }),
      );

      const health = registry.getHealthStatus();
      expect(health['getBalance']).toHaveLength(2);
      expect(health['getBalance']![0]).toEqual({
        bankId: 'santander',
        status: 'active',
        healthy: true,
      });
      expect(health['getBalance']![1]).toEqual({
        bankId: 'bbva',
        status: 'error',
        healthy: false,
      });
    });

    it('returns empty object when registry is empty', () => {
      expect(registry.getHealthStatus()).toEqual({});
    });
  });

  // -------------------------------------------------------
  // selectBest
  // -------------------------------------------------------

  describe('selectBest', () => {
    it('returns undefined when no connectors exist for tool', () => {
      expect(registry.selectBest('nonExistent')).toBeUndefined();
    });

    it('returns the single active connector', () => {
      const entry = makeEntry();
      registry.register(entry);
      expect(registry.selectBest('getBalance')).toBe(entry);
    });

    it('picks active connector with lowest error rate', () => {
      registry.register(
        makeEntry({
          bankId: 'santander',
          id: 'c1',
          status: 'active',
          healthStatus: { healthy: true, lastCheck: '', latencyMs: 100, errorRate: 0.1, consecutiveFailures: 0 },
        }),
      );
      registry.register(
        makeEntry({
          bankId: 'bbva',
          id: 'c2',
          status: 'active',
          healthStatus: { healthy: true, lastCheck: '', latencyMs: 80, errorRate: 0.02, consecutiveFailures: 0 },
        }),
      );

      const best = registry.selectBest('getBalance');
      expect(best?.bankId).toBe('bbva');
    });

    it('prefers healthy connectors over unhealthy', () => {
      registry.register(
        makeEntry({
          bankId: 'santander',
          id: 'c1',
          status: 'active',
          healthStatus: { healthy: false, lastCheck: '', latencyMs: 100, errorRate: 0.01, consecutiveFailures: 3 },
        }),
      );
      registry.register(
        makeEntry({
          bankId: 'bbva',
          id: 'c2',
          status: 'active',
          healthStatus: { healthy: true, lastCheck: '', latencyMs: 200, errorRate: 0.05, consecutiveFailures: 0 },
        }),
      );

      const best = registry.selectBest('getBalance');
      expect(best?.bankId).toBe('bbva');
    });

    it('falls back to first entry when no connectors are active', () => {
      const inactive = makeEntry({ bankId: 'santander', status: 'inactive' });
      registry.register(inactive);
      registry.register(makeEntry({ bankId: 'bbva', id: 'c2', status: 'error' }));

      const best = registry.selectBest('getBalance');
      expect(best?.bankId).toBe('santander');
    });
  });

  // -------------------------------------------------------
  // Multiple tools, multiple banks
  // -------------------------------------------------------

  describe('multi-tool multi-bank scenario', () => {
    it('manages connectors across tools independently', () => {
      registry.register(makeEntry({ toolName: 'getBalance', bankId: 'santander', id: 'c1' }));
      registry.register(makeEntry({ toolName: 'getBalance', bankId: 'bbva', id: 'c2' }));
      registry.register(makeEntry({ toolName: 'transfer', bankId: 'santander', id: 'c3' }));
      registry.register(makeEntry({ toolName: 'transfer', bankId: 'caixa', id: 'c4' }));
      registry.register(makeEntry({ toolName: 'getTransactions', bankId: 'santander', id: 'c5' }));

      expect(registry.getAllTools()).toHaveLength(3);
      expect(registry.getConnectors('getBalance')).toHaveLength(2);
      expect(registry.getConnectors('transfer')).toHaveLength(2);
      expect(registry.getConnectors('getTransactions')).toHaveLength(1);

      // Unregister one bank from transfer
      registry.unregister('transfer', 'santander');
      expect(registry.getConnectors('transfer')).toHaveLength(1);
      expect(registry.getConnectors('transfer')[0]!.bankId).toBe('caixa');

      // getBalance connectors are unaffected
      expect(registry.getConnectors('getBalance')).toHaveLength(2);
    });
  });
});
