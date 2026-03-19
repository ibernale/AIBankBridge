import { describe, it, expect } from 'vitest';
import { FieldMapper } from './field-mapper.js';
import type { FieldMappingRule } from '@bankbridge/builder';

// Silence pino logs during tests
const silentLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silentLogger,
} as any;

function createMapper(): FieldMapper {
  return new FieldMapper(silentLogger);
}

function rule(
  canonicalField: string,
  bankField: string,
  direction: 'input' | 'output' | 'both',
  transformation: FieldMappingRule['transformation'],
): FieldMappingRule {
  return { canonicalField, bankField, direction, transformation };
}

describe('FieldMapper', () => {
  // -------------------------------------------------------
  // applyTransformation — individual transformation types
  // -------------------------------------------------------

  describe('applyTransformation', () => {
    const mapper = createMapper();

    it('direct: passes value through unchanged', () => {
      expect(mapper.applyTransformation('hello', { type: 'direct' }, 'input')).toBe('hello');
      expect(mapper.applyTransformation(42, { type: 'direct' }, 'output')).toBe(42);
    });

    it('rename: passes value through unchanged', () => {
      expect(mapper.applyTransformation('world', { type: 'rename' }, 'input')).toBe('world');
    });

    it('multiply: multiplies numeric value by factor', () => {
      expect(mapper.applyTransformation(10, { type: 'multiply', factor: 100 }, 'input')).toBe(1000);
    });

    it('multiply: coerces string to number', () => {
      expect(mapper.applyTransformation('25.5', { type: 'multiply', factor: 2 }, 'input')).toBe(51);
    });

    it('divide: divides numeric value by factor', () => {
      expect(mapper.applyTransformation(500, { type: 'divide', factor: 100 }, 'input')).toBe(5);
    });

    it('divide: returns original value on division by zero', () => {
      expect(mapper.applyTransformation(42, { type: 'divide', factor: 0 }, 'input')).toBe(42);
    });

    it('date_format: ISO to DD/MM/YYYY on input', () => {
      const result = mapper.applyTransformation(
        '2024-01-15',
        { type: 'date_format', from: 'ISO', to: 'DD/MM/YYYY' },
        'input',
      );
      expect(result).toBe('15/01/2024');
    });

    it('date_format: DD/MM/YYYY to ISO on input', () => {
      const result = mapper.applyTransformation(
        '15/01/2024',
        { type: 'date_format', from: 'DD/MM/YYYY', to: 'ISO' },
        'input',
      );
      expect(result).toBe('2024-01-15');
    });

    it('date_format: output direction reverses from/to', () => {
      // On output, from and to are swapped: it reads from "to" format, writes to "from" format
      const result = mapper.applyTransformation(
        '15/01/2024',
        { type: 'date_format', from: 'ISO', to: 'DD/MM/YYYY' },
        'output',
      );
      expect(result).toBe('2024-01-15');
    });

    it('number_format: decimal to european on input', () => {
      const result = mapper.applyTransformation(
        '1234.56',
        { type: 'number_format', from: 'decimal', to: 'european' },
        'input',
      );
      expect(result).toBe('1.234,56');
    });

    it('number_format: european to decimal on input', () => {
      const result = mapper.applyTransformation(
        '1.234,56',
        { type: 'number_format', from: 'european', to: 'decimal' },
        'input',
      );
      expect(result).toBe(1234.56);
    });

    it('number_format: decimal to cents on input', () => {
      const result = mapper.applyTransformation(
        '100.50',
        { type: 'number_format', from: 'decimal', to: 'cents' },
        'input',
      );
      expect(result).toBe(10050);
    });

    it('number_format: cents to decimal on input', () => {
      const result = mapper.applyTransformation(
        '10050',
        { type: 'number_format', from: 'cents', to: 'decimal' },
        'input',
      );
      expect(result).toBe(100.5);
    });

    it('uppercase: converts string to uppercase', () => {
      expect(mapper.applyTransformation('hello', { type: 'uppercase' }, 'input')).toBe('HELLO');
    });

    it('lowercase: converts string to lowercase', () => {
      expect(mapper.applyTransformation('HELLO', { type: 'lowercase' }, 'input')).toBe('hello');
    });

    it('template: replaces {{value}} placeholder', () => {
      const result = mapper.applyTransformation(
        'World',
        { type: 'template', template: 'Hello {{value}}!' },
        'input',
      );
      expect(result).toBe('Hello World!');
    });

    it('template: replaces multiple {{value}} occurrences', () => {
      const result = mapper.applyTransformation(
        'X',
        { type: 'template', template: '{{value}}-{{value}}' },
        'input',
      );
      expect(result).toBe('X-X');
    });

    it('custom: value.trim() strips whitespace', () => {
      expect(mapper.applyTransformation('  hello  ', { type: 'custom', fn: 'value.trim()' }, 'input')).toBe('hello');
    });

    it('custom: value * 100 multiplies number', () => {
      expect(mapper.applyTransformation(5.5, { type: 'custom', fn: 'value * 100' }, 'input')).toBe(550);
    });

    it('custom: Math.round(value) rounds number', () => {
      expect(mapper.applyTransformation(3.7, { type: 'custom', fn: 'Math.round(value)' }, 'input')).toBe(4);
    });

    it('custom: blocked unknown operation returns original value', () => {
      const result = mapper.applyTransformation('data', { type: 'custom', fn: 'process.exit(1)' }, 'input');
      expect(result).toBe('data');
    });

    it('custom: value * 100 returns original for non-number', () => {
      expect(mapper.applyTransformation('abc', { type: 'custom', fn: 'value * 100' }, 'input')).toBe('abc');
    });
  });

  // -------------------------------------------------------
  // mapInput
  // -------------------------------------------------------

  describe('mapInput', () => {
    it('maps canonical fields to bank fields using rename', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('amount', 'importe', 'input', { type: 'rename' }),
      ];
      const result = mapper.mapInput({ amount: 100 }, mappings);
      expect(result).toEqual({ importe: 100 });
    });

    it('applies multiply transformation during input mapping', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('amount', 'amount_cents', 'input', { type: 'multiply', factor: 100 }),
      ];
      const result = mapper.mapInput({ amount: 12.5 }, mappings);
      expect(result).toEqual({ amount_cents: 1250 });
    });

    it('passes through unmapped fields as-is', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('amount', 'importe', 'input', { type: 'rename' }),
      ];
      const result = mapper.mapInput({ amount: 100, currency: 'EUR' }, mappings);
      expect(result).toEqual({ importe: 100, currency: 'EUR' });
    });

    it('skips undefined input values', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('amount', 'importe', 'input', { type: 'rename' }),
        rule('description', 'concepto', 'input', { type: 'rename' }),
      ];
      const result = mapper.mapInput({ amount: 50 }, mappings);
      expect(result).toEqual({ importe: 50 });
      expect(result).not.toHaveProperty('concepto');
    });

    it('ignores output-only mappings', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('balance', 'saldo', 'output', { type: 'rename' }),
      ];
      const result = mapper.mapInput({ balance: 500 }, mappings);
      // balance passes through unmapped since the rule is output-only
      expect(result).toEqual({ balance: 500 });
    });

    it('uses both-direction mappings for input', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('currency', 'divisa', 'both', { type: 'uppercase' }),
      ];
      const result = mapper.mapInput({ currency: 'eur' }, mappings);
      expect(result).toEqual({ divisa: 'EUR' });
    });

    it('handles complex step mapping scenario', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('amount', 'importe', 'input', { type: 'multiply', factor: 100 }),
        rule('date', 'fecha', 'input', { type: 'date_format', from: 'ISO', to: 'DD/MM/YYYY' }),
        rule('name', 'nombre', 'input', { type: 'uppercase' }),
      ];
      const result = mapper.mapInput(
        { amount: 25.5, date: '2024-06-01', name: 'test' },
        mappings,
      );
      expect(result).toEqual({
        importe: 2550,
        fecha: '01/06/2024',
        nombre: 'TEST',
      });
    });
  });

  // -------------------------------------------------------
  // mapOutput
  // -------------------------------------------------------

  describe('mapOutput', () => {
    it('maps bank fields to canonical fields', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('balance', 'saldo', 'output', { type: 'rename' }),
      ];
      const result = mapper.mapOutput({ saldo: 1000 }, mappings);
      expect(result).toEqual({ balance: 1000 });
    });

    it('reads nested bank response values', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('balance', 'data.account.balance', 'output', { type: 'direct' }),
      ];
      const bankResponse = {
        data: { account: { balance: 2500 } },
      };
      const result = mapper.mapOutput(bankResponse, mappings);
      expect(result['balance']).toBe(2500);
    });

    it('output date_format reverses from/to', () => {
      const mapper = createMapper();
      // Rule says from: ISO, to: DD/MM/YYYY. On output, it reads DD/MM/YYYY and writes ISO.
      const mappings: FieldMappingRule[] = [
        rule('date', 'fecha', 'output', { type: 'date_format', from: 'ISO', to: 'DD/MM/YYYY' }),
      ];
      const result = mapper.mapOutput({ fecha: '15/01/2024' }, mappings);
      expect(result['date']).toBe('2024-01-15');
    });

    it('output number_format reverses from/to', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('amount', 'importe', 'output', { type: 'number_format', from: 'decimal', to: 'european' }),
      ];
      // On output, reads european format, writes decimal
      const result = mapper.mapOutput({ importe: '1.234,56' }, mappings);
      expect(result['amount']).toBe(1234.56);
    });

    it('passes through unmapped bank response fields', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('balance', 'saldo', 'output', { type: 'rename' }),
      ];
      const result = mapper.mapOutput({ saldo: 100, status: 'ok' }, mappings);
      expect(result['status']).toBe('ok');
    });

    it('handles missing nested value gracefully', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('balance', 'data.account.balance', 'output', { type: 'direct' }),
      ];
      const result = mapper.mapOutput({ data: {} }, mappings);
      expect(result).not.toHaveProperty('balance');
    });

    it('handles divide transformation on output', () => {
      const mapper = createMapper();
      const mappings: FieldMappingRule[] = [
        rule('amount', 'amount_cents', 'output', { type: 'divide', factor: 100 }),
      ];
      const result = mapper.mapOutput({ amount_cents: 5000 }, mappings);
      expect(result['amount']).toBe(50);
    });
  });
});
