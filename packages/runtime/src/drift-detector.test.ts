import { describe, it, expect } from 'vitest';
import { detectDrift, specHash } from './drift-detector.js';

const baseSpec = {
  openapi: '3.0.3',
  info: { title: 'Test Bank', version: '1.0.0' },
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
  },
  paths: {
    '/accounts': {
      get: {
        summary: 'List accounts',
        parameters: [{ name: 'limit', in: 'query', required: false, schema: { type: 'integer' } }],
        responses: { '200': { content: { 'application/json': { schema: { type: 'object', properties: { accounts: { type: 'array' }, total: { type: 'number' } } } } } } },
      },
    },
    '/accounts/{id}': {
      get: {
        summary: 'Get account',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { content: { 'application/json': { schema: { type: 'object', properties: { id: { type: 'string' }, balance: { type: 'number' }, currency: { type: 'string' } } } } } } },
      },
    },
    '/payments': {
      post: {
        summary: 'Make payment',
        parameters: [],
        responses: { '201': { content: { 'application/json': { schema: { type: 'object', properties: { paymentId: { type: 'string' }, status: { type: 'string' } } } } } } },
      },
    },
  },
};

describe('drift-detector', () => {
  describe('specHash', () => {
    it('returns consistent hash for same spec', () => {
      expect(specHash(baseSpec)).toBe(specHash(baseSpec));
    });

    it('returns different hash for different specs', () => {
      const modified = { ...baseSpec, info: { ...baseSpec.info, version: '2.0.0' } };
      expect(specHash(baseSpec)).not.toBe(specHash(modified));
    });
  });

  describe('detectDrift', () => {
    it('returns empty array when specs are identical', () => {
      const events = detectDrift('bank-1', baseSpec, baseSpec);
      expect(events).toHaveLength(0);
    });

    it('detects removed endpoint (critical)', () => {
      const current = { ...baseSpec, paths: { '/accounts': baseSpec.paths['/accounts'] } };
      const events = detectDrift('bank-1', current, baseSpec);

      const removed = events.filter(e => e.driftType === 'endpoint_removed');
      expect(removed.length).toBeGreaterThanOrEqual(2); // /accounts/{id} GET + /payments POST
      expect(removed[0]!.severity).toBe('critical');
    });

    it('detects new endpoint (low severity)', () => {
      const current = {
        ...baseSpec,
        paths: { ...baseSpec.paths, '/loans': { get: { summary: 'List loans', responses: {} } } },
      };
      const events = detectDrift('bank-1', current, baseSpec);

      const added = events.filter(e => e.driftType === 'endpoint_added');
      expect(added).toHaveLength(1);
      expect(added[0]!.severity).toBe('low');
      expect(added[0]!.details.path).toBe('/loans');
    });

    it('detects removed response field (high)', () => {
      const current = JSON.parse(JSON.stringify(baseSpec));
      delete current.paths['/accounts/{id}'].get.responses['200'].content['application/json'].schema.properties.currency;

      const events = detectDrift('bank-1', current, baseSpec);
      const fieldRemoved = events.filter(e => e.driftType === 'field_removed');
      expect(fieldRemoved).toHaveLength(1);
      expect(fieldRemoved[0]!.details.field).toBe('currency');
      expect(fieldRemoved[0]!.severity).toBe('high');
    });

    it('detects field type change (medium)', () => {
      const current = JSON.parse(JSON.stringify(baseSpec));
      current.paths['/accounts/{id}'].get.responses['200'].content['application/json'].schema.properties.balance.type = 'string';

      const events = detectDrift('bank-1', current, baseSpec);
      const typeChanged = events.filter(e => e.driftType === 'field_type_changed');
      expect(typeChanged).toHaveLength(1);
      expect(typeChanged[0]!.details.field).toBe('balance');
      expect(typeChanged[0]!.details.oldValue).toBe('number');
      expect(typeChanged[0]!.details.newValue).toBe('string');
    });

    it('detects new required parameter (high)', () => {
      const current = JSON.parse(JSON.stringify(baseSpec));
      current.paths['/accounts'].get.parameters.push({ name: 'customerId', in: 'query', required: true, schema: { type: 'string' } });

      const events = detectDrift('bank-1', current, baseSpec);
      const newRequired = events.filter(e => e.driftType === 'required_field_added');
      expect(newRequired).toHaveLength(1);
      expect(newRequired[0]!.details.field).toBe('customerId');
      expect(newRequired[0]!.severity).toBe('high');
    });

    it('detects auth scheme change (critical)', () => {
      const current = JSON.parse(JSON.stringify(baseSpec));
      current.components.securitySchemes = { api_key: { type: 'apiKey', in: 'header', name: 'X-API-Key' } };

      const events = detectDrift('bank-1', current, baseSpec);
      const authChanged = events.filter(e => e.driftType === 'auth_changed');
      expect(authChanged).toHaveLength(1);
      expect(authChanged[0]!.severity).toBe('critical');
    });

    it('sorts events by severity (critical first)', () => {
      const current = JSON.parse(JSON.stringify(baseSpec));
      // Add a low-severity change (new endpoint)
      current.paths['/new'] = { get: { summary: 'New', responses: {} } };
      // Add a critical change (remove endpoint)
      delete current.paths['/payments'];

      const events = detectDrift('bank-1', current, baseSpec);
      expect(events.length).toBeGreaterThanOrEqual(2);
      expect(events[0]!.severity).toBe('critical');
      expect(events[events.length - 1]!.severity).toBe('low');
    });

    it('includes suggested fixes for critical/high drifts', () => {
      const current = { ...baseSpec, paths: {} };
      const events = detectDrift('bank-1', current, baseSpec);

      const withFixes = events.filter(e => e.suggestedFix);
      expect(withFixes.length).toBeGreaterThan(0);
    });
  });
});
