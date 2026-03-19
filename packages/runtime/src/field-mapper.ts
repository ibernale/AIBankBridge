import type { FieldMappingRule, FieldTransformation } from '@bankbridge/builder';
import pino from 'pino';

export class FieldMapper {
  private readonly logger: pino.Logger;

  constructor(logger?: pino.Logger) {
    this.logger = logger ?? pino({ name: 'field-mapper' });
  }

  /**
   * Transform canonical input fields to bank-specific fields using mapping rules.
   */
  mapInput(
    inputs: Record<string, unknown>,
    mappings: FieldMappingRule[],
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    const inputMappings = mappings.filter(
      (m) => m.direction === 'input' || m.direction === 'both',
    );

    for (const mapping of inputMappings) {
      const value = inputs[mapping.canonicalField];
      if (value === undefined) continue;

      const transformed = this.applyTransformation(value, mapping.transformation, 'input');
      result[mapping.bankField] = transformed;
    }

    // Pass through any unmapped fields as-is
    for (const [key, value] of Object.entries(inputs)) {
      const isMapped = inputMappings.some((m) => m.canonicalField === key);
      if (!isMapped) {
        result[key] = value;
      }
    }

    this.logger.debug({ inputKeys: Object.keys(inputs), outputKeys: Object.keys(result) }, 'Mapped input fields');
    return result;
  }

  /**
   * Transform bank response to canonical output fields using mapping rules.
   */
  mapOutput(
    bankResponse: Record<string, unknown>,
    mappings: FieldMappingRule[],
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    const outputMappings = mappings.filter(
      (m) => m.direction === 'output' || m.direction === 'both',
    );

    for (const mapping of outputMappings) {
      const value = this.getNestedValue(bankResponse, mapping.bankField);
      if (value === undefined) continue;

      const transformed = this.applyTransformation(value, mapping.transformation, 'output');
      result[mapping.canonicalField] = transformed;
    }

    // Pass through unmapped fields
    for (const [key, value] of Object.entries(bankResponse)) {
      const isMapped = outputMappings.some((m) => m.bankField === key);
      if (!isMapped) {
        result[key] = value;
      }
    }

    this.logger.debug({ inputKeys: Object.keys(bankResponse), outputKeys: Object.keys(result) }, 'Mapped output fields');
    return result;
  }

  /**
   * Apply a single field transformation.
   */
  applyTransformation(
    value: unknown,
    transformation: FieldTransformation,
    direction: 'input' | 'output',
  ): unknown {
    switch (transformation.type) {
      case 'direct':
      case 'rename':
        return value;

      case 'multiply':
        return this.asNumber(value) * transformation.factor;

      case 'divide': {
        const divisor = transformation.factor;
        if (divisor === 0) {
          this.logger.warn('Division by zero in field transformation, returning original value');
          return value;
        }
        return this.asNumber(value) / divisor;
      }

      case 'date_format':
        return this.transformDate(
          String(value),
          direction === 'input' ? transformation.from : transformation.to,
          direction === 'input' ? transformation.to : transformation.from,
        );

      case 'number_format':
        return this.transformNumber(
          value,
          direction === 'input' ? transformation.from : transformation.to,
          direction === 'input' ? transformation.to : transformation.from,
        );

      case 'uppercase':
        return String(value).toUpperCase();

      case 'lowercase':
        return String(value).toLowerCase();

      case 'template':
        return this.applyTemplate(transformation.template, value);

      case 'custom':
        return this.applyCustom(transformation.fn, value);

      default: {
        const _exhaustive: never = transformation;
        this.logger.warn({ transformation: _exhaustive }, 'Unknown transformation type');
        return value;
      }
    }
  }

  // --- Date format helpers ---

  private transformDate(value: string, fromFormat: string, toFormat: string): string {
    const parsed = this.parseDate(value, fromFormat);
    if (!parsed) {
      this.logger.warn({ value, fromFormat }, 'Failed to parse date');
      return value;
    }
    return this.formatDate(parsed, toFormat);
  }

  private parseDate(value: string, format: string): { year: number; month: number; day: number } | null {
    if (format === 'ISO' || format === 'iso' || format === 'YYYY-MM-DD') {
      // ISO 8601: 2024-01-15 or 2024-01-15T00:00:00Z
      const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
      if (!match) return null;
      return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
    }

    if (format === 'DD/MM/YYYY') {
      const match = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(value);
      if (!match) return null;
      return { year: Number(match[3]), month: Number(match[2]), day: Number(match[1]) };
    }

    if (format === 'MM/DD/YYYY') {
      const match = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(value);
      if (!match) return null;
      return { year: Number(match[3]), month: Number(match[1]), day: Number(match[2]) };
    }

    if (format === 'YYYYMMDD') {
      const match = /^(\d{4})(\d{2})(\d{2})/.exec(value);
      if (!match) return null;
      return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
    }

    // Fallback: try ISO parse
    const date = new Date(value);
    if (isNaN(date.getTime())) return null;
    return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
  }

  private formatDate(d: { year: number; month: number; day: number }, format: string): string {
    const pad = (n: number) => String(n).padStart(2, '0');

    if (format === 'ISO' || format === 'iso' || format === 'YYYY-MM-DD') {
      return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
    }
    if (format === 'DD/MM/YYYY') {
      return `${pad(d.day)}/${pad(d.month)}/${d.year}`;
    }
    if (format === 'MM/DD/YYYY') {
      return `${pad(d.month)}/${pad(d.day)}/${d.year}`;
    }
    if (format === 'YYYYMMDD') {
      return `${d.year}${pad(d.month)}${pad(d.day)}`;
    }
    return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
  }

  // --- Number format helpers ---

  private transformNumber(value: unknown, fromFormat: string, toFormat: string): unknown {
    // Parse the number from its source format
    const num = this.parseNumber(value, fromFormat);
    // Format to the target format
    return this.formatNumber(num, toFormat);
  }

  private parseNumber(value: unknown, format: string): number {
    const str = String(value);

    switch (format) {
      case 'decimal':
        // Standard: 1234.56
        return parseFloat(str.replace(/,/g, ''));

      case 'european':
        // European: 1.234,56 -> 1234.56
        return parseFloat(str.replace(/\./g, '').replace(',', '.'));

      case 'cents':
        // Cents: 123456 -> 1234.56
        return parseInt(str, 10) / 100;

      default:
        return this.asNumber(value);
    }
  }

  private formatNumber(num: number, format: string): unknown {
    switch (format) {
      case 'decimal':
        // Standard decimal: 1234.56
        return num;

      case 'european': {
        // European: 1.234,56
        const [intPart = '0', decPart] = num.toFixed(2).split('.');
        const withDots = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        return decPart ? `${withDots},${decPart}` : withDots;
      }

      case 'cents':
        // Cents: 1234.56 -> 123456
        return Math.round(num * 100);

      default:
        return num;
    }
  }

  // --- Template helper ---

  private applyTemplate(template: string, value: unknown): string {
    // Replace {{value}} with the actual value
    return template.replace(/\{\{value\}\}/g, String(value));
  }

  // --- Custom function helper ---

  /**
   * Safe custom transformations using a whitelist of allowed operations.
   * SECURITY: new Function() / eval() is NOT used to prevent code injection.
   */
  private applyCustom(fn: string, value: unknown): unknown {
    const SAFE_OPS: Record<string, (v: unknown) => unknown> = {
      'value.trim()': (v) => String(v).trim(),
      'value.toUpperCase()': (v) => String(v).toUpperCase(),
      'value.toLowerCase()': (v) => String(v).toLowerCase(),
      'value * 100': (v) => (typeof v === 'number' ? v * 100 : v),
      'value / 100': (v) => (typeof v === 'number' ? v / 100 : v),
      'Math.round(value)': (v) => (typeof v === 'number' ? Math.round(v) : v),
      'Math.round(value * 100)': (v) => (typeof v === 'number' ? Math.round(v * 100) : v),
      'String(value)': (v) => String(v),
      'Number(value)': (v) => Number(v),
      'Boolean(value)': (v) => Boolean(v),
    };

    const safeOp = SAFE_OPS[fn];
    if (safeOp) {
      return safeOp(value);
    }

    this.logger.warn({ fn }, 'Unknown custom transformation (blocked for security). Add to SAFE_OPS whitelist if needed.');
    return value;
  }

  // --- Utility ---

  private asNumber(value: unknown): number {
    if (typeof value === 'number') return value;
    const parsed = parseFloat(String(value));
    return isNaN(parsed) ? 0 : parsed;
  }

  private getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.');
    let current: unknown = obj;
    for (const part of parts) {
      if (current == null || typeof current !== 'object') return undefined;
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }
}
