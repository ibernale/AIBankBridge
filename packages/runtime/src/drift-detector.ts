import { createHash } from 'node:crypto';
import pino from 'pino';

const logger = pino({ name: 'drift-detector', level: process.env['LOG_LEVEL'] ?? 'info' });

/** Detected API drift event */
export interface DriftEvent {
  bankId: string;
  driftType:
    | 'endpoint_removed' | 'endpoint_added' | 'field_removed' | 'field_renamed'
    | 'field_type_changed' | 'required_field_added' | 'auth_changed'
    | 'response_schema_changed' | 'parameter_changed';
  severity: 'low' | 'medium' | 'high' | 'critical';
  details: {
    path?: string;
    method?: string;
    field?: string;
    oldValue?: unknown;
    newValue?: unknown;
    description: string;
  };
  suggestedFix?: string;
}

interface OpenApiPath {
  [method: string]: {
    summary?: string;
    parameters?: Array<{ name: string; in: string; required?: boolean; schema?: Record<string, unknown> }>;
    requestBody?: Record<string, unknown>;
    responses?: Record<string, { content?: Record<string, { schema?: Record<string, unknown> }> }>;
  };
}

/**
 * Compute a hash of an OpenAPI spec for quick change detection.
 */
export function specHash(spec: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(spec)).digest('hex').slice(0, 16);
}

/**
 * Detect drift between two OpenAPI specs.
 * Returns an array of drift events sorted by severity (critical first).
 */
export function detectDrift(bankId: string, currentSpec: Record<string, unknown>, storedSpec: Record<string, unknown>): DriftEvent[] {
  const events: DriftEvent[] = [];

  const currentPaths = (currentSpec['paths'] ?? {}) as Record<string, OpenApiPath>;
  const storedPaths = (storedSpec['paths'] ?? {}) as Record<string, OpenApiPath>;

  // 1. Detect removed endpoints
  for (const [path, methods] of Object.entries(storedPaths)) {
    if (!currentPaths[path]) {
      for (const method of Object.keys(methods)) {
        if (method.startsWith('x-') || method === 'parameters') continue;
        events.push({
          bankId, driftType: 'endpoint_removed', severity: 'critical',
          details: { path, method: method.toUpperCase(), description: `Endpoint ${method.toUpperCase()} ${path} was removed` },
          suggestedFix: `Remove or update connectors that depend on ${method.toUpperCase()} ${path}`,
        });
      }
    } else {
      // Check for removed methods on existing paths
      for (const method of Object.keys(methods)) {
        if (method.startsWith('x-') || method === 'parameters') continue;
        if (!currentPaths[path]![method]) {
          events.push({
            bankId, driftType: 'endpoint_removed', severity: 'high',
            details: { path, method: method.toUpperCase(), description: `Method ${method.toUpperCase()} removed from ${path}` },
          });
        }
      }
    }
  }

  // 2. Detect new endpoints
  for (const [path, methods] of Object.entries(currentPaths)) {
    if (!storedPaths[path]) {
      for (const method of Object.keys(methods)) {
        if (method.startsWith('x-') || method === 'parameters') continue;
        events.push({
          bankId, driftType: 'endpoint_added', severity: 'low',
          details: { path, method: method.toUpperCase(), description: `New endpoint ${method.toUpperCase()} ${path} detected` },
        });
      }
    }
  }

  // 3. Detect response schema changes
  for (const [path, methods] of Object.entries(currentPaths)) {
    if (!storedPaths[path]) continue;
    for (const [method, currentOp] of Object.entries(methods)) {
      if (method.startsWith('x-') || method === 'parameters') continue;
      const storedOp = storedPaths[path]?.[method];
      if (!storedOp) continue;

      // Compare response schemas
      const currentSchema = getResponseSchema(currentOp);
      const storedSchema = getResponseSchema(storedOp);

      if (currentSchema && storedSchema) {
        const fieldDrifts = compareSchemas(bankId, path, method, currentSchema, storedSchema);
        events.push(...fieldDrifts);
      }

      // Compare parameters
      const currentParams = (currentOp.parameters ?? []).map(p => `${p.name}:${p.in}:${p.required ?? false}`);
      const storedParams = (storedOp.parameters ?? []).map(p => `${p.name}:${p.in}:${p.required ?? false}`);

      for (const sp of storedParams) {
        if (!currentParams.includes(sp)) {
          const [name] = sp.split(':');
          events.push({
            bankId, driftType: 'parameter_changed', severity: 'medium',
            details: { path, method: method.toUpperCase(), field: name, description: `Parameter '${name}' changed or removed on ${method.toUpperCase()} ${path}` },
          });
        }
      }

      // Detect new required parameters (breaking change)
      for (const cp of currentOp.parameters ?? []) {
        const wasPresent = (storedOp.parameters ?? []).find(p => p.name === cp.name);
        if (!wasPresent && cp.required) {
          events.push({
            bankId, driftType: 'required_field_added', severity: 'high',
            details: { path, method: method.toUpperCase(), field: cp.name, description: `New required parameter '${cp.name}' added to ${method.toUpperCase()} ${path}` },
            suggestedFix: `Update connector input mapping to include '${cp.name}'`,
          });
        }
      }
    }
  }

  // 4. Detect auth scheme changes
  const currentSchemes = Object.keys((currentSpec['components'] as Record<string, unknown>)?.['securitySchemes'] as Record<string, unknown> ?? {});
  const storedSchemes = Object.keys((storedSpec['components'] as Record<string, unknown>)?.['securitySchemes'] as Record<string, unknown> ?? {});

  if (JSON.stringify(currentSchemes.sort()) !== JSON.stringify(storedSchemes.sort())) {
    events.push({
      bankId, driftType: 'auth_changed', severity: 'critical',
      details: { oldValue: storedSchemes, newValue: currentSchemes, description: `Security schemes changed from [${storedSchemes.join(', ')}] to [${currentSchemes.join(', ')}]` },
      suggestedFix: 'Update security adapter configuration for this bank',
    });
  }

  // Sort by severity (critical first)
  const severityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  events.sort((a, b) => (severityOrder[a.severity] ?? 4) - (severityOrder[b.severity] ?? 4));

  if (events.length > 0) {
    logger.warn({ bankId, driftCount: events.length, critical: events.filter(e => e.severity === 'critical').length }, 'API drift detected');
  }

  return events;
}

function getResponseSchema(operation: Record<string, unknown>): Record<string, unknown> | null {
  const responses = operation['responses'] as Record<string, Record<string, unknown>> | undefined;
  if (!responses) return null;
  const ok = responses['200'] ?? responses['201'];
  if (!ok) return null;
  const content = ok['content'] as Record<string, Record<string, unknown>> | undefined;
  const json = content?.['application/json'];
  return (json?.['schema'] as Record<string, unknown>) ?? null;
}

function compareSchemas(bankId: string, path: string, method: string, current: Record<string, unknown>, stored: Record<string, unknown>): DriftEvent[] {
  const events: DriftEvent[] = [];
  const currentProps = (current['properties'] ?? {}) as Record<string, Record<string, unknown>>;
  const storedProps = (stored['properties'] ?? {}) as Record<string, Record<string, unknown>>;

  // Removed fields
  for (const [field, schema] of Object.entries(storedProps)) {
    if (!currentProps[field]) {
      events.push({
        bankId, driftType: 'field_removed', severity: 'high',
        details: { path, method: method.toUpperCase(), field, oldValue: schema['type'], description: `Field '${field}' removed from response of ${method.toUpperCase()} ${path}` },
        suggestedFix: `Update output mapping to remove '${field}' or map to alternative field`,
      });
    } else if (currentProps[field]!['type'] !== schema['type']) {
      events.push({
        bankId, driftType: 'field_type_changed', severity: 'medium',
        details: { path, method: method.toUpperCase(), field, oldValue: schema['type'], newValue: currentProps[field]!['type'], description: `Field '${field}' type changed from ${schema['type']} to ${currentProps[field]!['type']}` },
        suggestedFix: `Update field mapping transformation for '${field}'`,
      });
    }
  }

  return events;
}
