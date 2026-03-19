import { describe, it, expect } from 'vitest';
import { detectPII, maskPII } from './pii-detector.js';

describe('PII Detector', () => {
  describe('Credit Card Detection', () => {
    it('detects valid Visa card', () => {
      const matches = detectPII('Card: 4111111111111111');
      expect(matches.some(m => m.type === 'CREDIT_CARD')).toBe(true);
    });

    it('detects Visa with dashes', () => {
      const matches = detectPII('Card: 4111-1111-1111-1111');
      expect(matches.some(m => m.type === 'CREDIT_CARD')).toBe(true);
    });

    it('rejects invalid Luhn', () => {
      const matches = detectPII('Number: 1234567890123456');
      expect(matches.filter(m => m.type === 'CREDIT_CARD')).toHaveLength(0);
    });
  });

  describe('IBAN Detection', () => {
    it('detects Spanish IBAN', () => {
      const matches = detectPII('IBAN: ES9121000418450200051332');
      expect(matches.some(m => m.type === 'IBAN')).toBe(true);
    });

    it('detects German IBAN', () => {
      const matches = detectPII('IBAN: DE89370400440532013000');
      expect(matches.some(m => m.type === 'IBAN')).toBe(true);
    });

    it('detects IBAN with spaces', () => {
      const matches = detectPII('IBAN: ES91 2100 0418 4502 0005 1332');
      expect(matches.some(m => m.type === 'IBAN')).toBe(true);
    });
  });

  describe('SSN Detection', () => {
    it('detects US SSN', () => {
      const matches = detectPII('SSN: 123-45-6789');
      expect(matches.some(m => m.type === 'SSN')).toBe(true);
    });

    it('rejects invalid SSN (000 area)', () => {
      const matches = detectPII('SSN: 000-45-6789');
      expect(matches.filter(m => m.type === 'SSN')).toHaveLength(0);
    });
  });

  describe('Spanish ID Detection', () => {
    it('detects DNI', () => {
      const matches = detectPII('DNI: 12345678Z');
      expect(matches.some(m => m.type === 'DNI')).toBe(true);
    });

    it('detects NIE', () => {
      const matches = detectPII('NIE: X1234567L');
      expect(matches.some(m => m.type === 'NIE')).toBe(true);
    });
  });

  describe('Email Detection', () => {
    it('detects email', () => {
      const matches = detectPII('Contact: user@example.com');
      expect(matches.some(m => m.type === 'EMAIL')).toBe(true);
    });

    it('detects complex email', () => {
      const matches = detectPII('Email: john.doe+tag@sub.domain.co.uk');
      expect(matches.some(m => m.type === 'EMAIL')).toBe(true);
    });
  });

  describe('Phone Detection', () => {
    it('detects international phone', () => {
      const matches = detectPII('Phone: +34 612 345 678');
      expect(matches.some(m => m.type === 'PHONE')).toBe(true);
    });
  });

  describe('maskPII', () => {
    it('masks IBAN in text', () => {
      const result = maskPII('My IBAN is ES9121000418450200051332 please transfer');
      expect(result.masked).toContain('[REDACTED:IBAN]');
      expect(result.masked).not.toContain('ES9121000418450200051332');
      expect(result.matches).toHaveLength(1);
    });

    it('masks multiple PII types', () => {
      const result = maskPII('IBAN: ES9121000418450200051332, email: test@example.com');
      expect(result.masked).toContain('[REDACTED:IBAN]');
      expect(result.masked).toContain('[REDACTED:EMAIL]');
    });

    it('returns unchanged text if no PII', () => {
      const result = maskPII('This is a normal banking API endpoint description');
      expect(result.masked).toBe('This is a normal banking API endpoint description');
      expect(result.matches).toHaveLength(0);
    });
  });
});
