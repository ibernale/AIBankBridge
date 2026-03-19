import { v4 as uuid } from 'uuid';
import pino from 'pino';
import type { ConnectorPattern, FieldMappingRule, MCPToolSpec } from './types.js';

const logger = pino({ name: 'learning-agent', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * Optional DB persistence functions. Injected from runtime to avoid hard dependency on pg.
 */
export interface LearningAgentDBFunctions {
  upsertConnectorPattern: (pattern: {
    id: string;
    tenantId: string;
    patternType: string;
    sourceContext: Record<string, unknown>;
    patternData: Record<string, unknown>;
    confidence: number;
    usageCount: number;
  }) => Promise<void>;
  getConnectorPatterns: (tenantId: string, patternType?: string) => Promise<Array<{
    id: string;
    tenant_id: string;
    pattern_type: string;
    source_context: Record<string, unknown>;
    pattern_data: Record<string, unknown>;
    confidence: number;
    usage_count: number;
  }>>;
}

export class LearningAgent {
  private patterns: Map<string, ConnectorPattern> = new Map();
  private readonly db: LearningAgentDBFunctions | null;
  private readonly tenantId: string;

  constructor(opts?: { db?: LearningAgentDBFunctions; tenantId?: string }) {
    this.db = opts?.db ?? null;
    this.tenantId = opts?.tenantId ?? 'default';
  }

  /**
   * Load patterns from DB into in-memory map. Call on startup.
   */
  async loadFromDB(): Promise<number> {
    if (!this.db) return 0;
    try {
      const rows = await this.db.getConnectorPatterns(this.tenantId);
      for (const row of rows) {
        const key = this.patternKeyFromRow(row);
        this.patterns.set(key, {
          id: row.id,
          patternType: row.pattern_type as ConnectorPattern['patternType'],
          sourceContext: row.source_context,
          patternData: row.pattern_data,
          confidence: row.confidence,
          usageCount: row.usage_count,
        });
      }
      logger.info({ count: rows.length }, 'Loaded patterns from DB');
      return rows.length;
    } catch (err) {
      logger.warn({ err }, 'Failed to load patterns from DB, using in-memory only');
      return 0;
    }
  }

  private patternKeyFromRow(row: { pattern_type: string; source_context: Record<string, unknown> }): string {
    const ctx = row.source_context;
    switch (row.pattern_type) {
      case 'field_mapping': return `field:${ctx['canonicalField']}:${ctx['bankName']}`;
      case 'orchestration': return `orch:${ctx['toolName']}:${ctx['bankName']}`;
      case 'error_handling': return `error:${ctx['errorType']}:${ctx['bankName']}`;
      default: return `${row.pattern_type}:${JSON.stringify(ctx)}`;
    }
  }

  private persistPattern(key: string, pattern: ConnectorPattern): void {
    if (!this.db) return;
    this.db.upsertConnectorPattern({
      id: pattern.id,
      tenantId: this.tenantId,
      patternType: pattern.patternType,
      sourceContext: pattern.sourceContext,
      patternData: pattern.patternData,
      confidence: pattern.confidence,
      usageCount: pattern.usageCount,
    }).catch(err => logger.warn({ err, key }, 'Failed to persist pattern to DB'));
  }

  recordSuccessfulMapping(
    bankName: string,
    toolName: string,
    fieldMappings: FieldMappingRule[],
  ): void {
    for (const mapping of fieldMappings) {
      const patternKey = `field:${mapping.canonicalField}:${bankName}`;
      const existing = this.patterns.get(patternKey);

      if (existing) {
        existing.usageCount++;
        existing.confidence = Math.min(1, existing.confidence + 0.1);
        existing.patternData = { ...existing.patternData, ...mapping };
        this.persistPattern(patternKey, existing);
        logger.debug({ patternKey, confidence: existing.confidence }, 'Pattern reinforced');
      } else {
        const pattern: ConnectorPattern = {
          id: uuid(),
          patternType: 'field_mapping',
          sourceContext: { bankName, toolName, canonicalField: mapping.canonicalField },
          patternData: { ...mapping },
          confidence: 0.5,
          usageCount: 1,
        };
        this.patterns.set(patternKey, pattern);
        this.persistPattern(patternKey, pattern);
        logger.info({ patternKey }, 'New pattern learned');
      }
    }
  }

  recordOrchestrationPattern(
    bankName: string,
    toolName: string,
    stepCount: number,
    success: boolean,
  ): void {
    const patternKey = `orch:${toolName}:${bankName}`;
    const existing = this.patterns.get(patternKey);

    if (existing) {
      existing.usageCount++;
      if (success) {
        existing.confidence = Math.min(1, existing.confidence + 0.05);
      } else {
        existing.confidence = Math.max(0, existing.confidence - 0.1);
      }
      this.persistPattern(patternKey, existing);
    } else {
      const pattern: ConnectorPattern = {
        id: uuid(),
        patternType: 'orchestration',
        sourceContext: { bankName, toolName },
        patternData: { stepCount, lastSuccess: success },
        confidence: success ? 0.6 : 0.3,
        usageCount: 1,
      };
      this.patterns.set(patternKey, pattern);
      this.persistPattern(patternKey, pattern);
    }
  }

  recordErrorPattern(
    bankName: string,
    toolName: string,
    errorType: string,
    errorMessage: string,
  ): void {
    const patternKey = `error:${errorType}:${bankName}`;
    const existing = this.patterns.get(patternKey);

    if (existing) {
      existing.usageCount++;
      (existing.patternData['occurrences'] as number) =
        ((existing.patternData['occurrences'] as number) ?? 0) + 1;
    } else {
      this.patterns.set(patternKey, {
        id: uuid(),
        patternType: 'error_handling',
        sourceContext: { bankName, toolName, errorType },
        patternData: { errorMessage, occurrences: 1, suggestedFix: this.suggestFix(errorType, errorMessage) },
        confidence: 0.4,
        usageCount: 1,
      });
    }
  }

  getLearnedMappings(bankName: string): FieldMappingRule[] {
    const mappings: FieldMappingRule[] = [];
    for (const [key, pattern] of this.patterns.entries()) {
      if (key.startsWith(`field:`) && key.endsWith(`:${bankName}`) && pattern.confidence >= 0.5) {
        mappings.push(pattern.patternData as unknown as FieldMappingRule);
      }
    }
    return mappings.sort((a, b) => {
      const pa = this.patterns.get(`field:${a.canonicalField}:${bankName}`);
      const pb = this.patterns.get(`field:${b.canonicalField}:${bankName}`);
      return (pb?.confidence ?? 0) - (pa?.confidence ?? 0);
    });
  }

  enhanceToolSpec(toolSpec: MCPToolSpec): MCPToolSpec {
    for (const bankPlan of toolSpec.supportedBanks) {
      const learnedMappings = this.getLearnedMappings(bankPlan.bankName);
      for (const learned of learnedMappings) {
        const exists = bankPlan.fieldMappings.some(m => m.canonicalField === learned.canonicalField);
        if (!exists) {
          bankPlan.fieldMappings.push(learned);
          logger.info({
            bank: bankPlan.bankName,
            field: learned.canonicalField,
          }, 'Applied learned mapping');
        }
      }
    }
    return toolSpec;
  }

  getPatterns(): ConnectorPattern[] {
    return [...this.patterns.values()];
  }

  getPatternsByType(type: ConnectorPattern['patternType']): ConnectorPattern[] {
    return [...this.patterns.values()].filter(p => p.patternType === type);
  }

  getStats(): { total: number; byType: Record<string, number>; avgConfidence: number } {
    const patterns = [...this.patterns.values()];
    const byType: Record<string, number> = {};
    let totalConfidence = 0;

    for (const p of patterns) {
      byType[p.patternType] = (byType[p.patternType] ?? 0) + 1;
      totalConfidence += p.confidence;
    }

    return {
      total: patterns.length,
      byType,
      avgConfidence: patterns.length > 0 ? totalConfidence / patterns.length : 0,
    };
  }

  private suggestFix(errorType: string, errorMessage: string): string {
    if (errorMessage.includes('401') || errorMessage.includes('Unauthorized')) {
      return 'Check authentication credentials. Token may have expired.';
    }
    if (errorMessage.includes('404')) {
      return 'Endpoint not found. Check path and path parameter mapping.';
    }
    if (errorMessage.includes('422') || errorMessage.includes('Insufficient')) {
      return 'Validation failed. Check field mapping and data types.';
    }
    if (errorMessage.includes('429')) {
      return 'Rate limited. Implement backoff and retry logic.';
    }
    return `Investigate ${errorType}: ${errorMessage}`;
  }
}
