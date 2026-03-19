import type { PIIMatch, PIIType } from './types.js';

// --- PII detection patterns ---

interface PIIPattern {
  type: PIIType;
  regex: RegExp;
  validate?: (match: string) => boolean;
}

const PII_PATTERNS: PIIPattern[] = [
  // Credit card numbers (13-19 digits, with optional spaces/dashes)
  {
    type: 'CREDIT_CARD',
    regex: /\b(?:\d[ -]*?){13,19}\b/g,
    validate: luhnCheck,
  },
  // IBAN (2 letter country + 2 check digits + up to 30 alphanumeric)
  {
    type: 'IBAN',
    regex: /\b[A-Z]{2}\d{2}[ ]?[\dA-Z]{4}[ ]?(?:[\dA-Z]{4}[ ]?){1,7}[\dA-Z]{1,4}\b/gi,
    validate: (match) => {
      const cleaned = match.replace(/\s/g, '');
      return cleaned.length >= 15 && cleaned.length <= 34;
    },
  },
  // US SSN (XXX-XX-XXXX)
  {
    type: 'SSN',
    regex: /\b\d{3}[-]\d{2}[-]\d{4}\b/g,
    validate: (match) => {
      const parts = match.split('-');
      return parts[0] !== '000' && parts[1] !== '00' && parts[2] !== '0000';
    },
  },
  // Spanish DNI (8 digits + letter)
  {
    type: 'DNI',
    regex: /\b\d{8}[A-Z]\b/gi,
  },
  // Spanish NIE (X/Y/Z + 7 digits + letter)
  {
    type: 'NIE',
    regex: /\b[XYZ]\d{7}[A-Z]\b/gi,
  },
  // Email addresses
  {
    type: 'EMAIL',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  // International phone numbers (+XX XXXXXXXXX)
  {
    type: 'PHONE',
    regex: /\b\+?\d{1,4}[-.\s]?\(?\d{1,4}\)?[-.\s]?\d{3,4}[-.\s]?\d{3,4}\b/g,
    validate: (match) => {
      const digits = match.replace(/\D/g, '');
      return digits.length >= 9 && digits.length <= 15;
    },
  },
  // Generic account numbers (10-20 digits)
  {
    type: 'ACCOUNT_NUMBER',
    regex: /\b\d{10,20}\b/g,
    validate: (match) => {
      // Avoid matching timestamps, IDs, etc. — require at least some structure context
      // This is a weak pattern; in production use context-aware detection
      return match.length >= 12;
    },
  },
];

/**
 * Luhn algorithm for credit card validation.
 */
function luhnCheck(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;

  let sum = 0;
  let alternate = false;

  for (let i = digits.length - 1; i >= 0; i--) {
    let n = parseInt(digits[i]!, 10);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }

  return sum % 10 === 0;
}

/**
 * Detect PII in text. Returns all matches with positions and types.
 */
export function detectPII(text: string): PIIMatch[] {
  const matches: PIIMatch[] = [];

  for (const pattern of PII_PATTERNS) {
    // Reset regex lastIndex for global patterns
    pattern.regex.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = pattern.regex.exec(text)) !== null) {
      const original = match[0];

      // Run optional validator
      if (pattern.validate && !pattern.validate(original)) continue;

      const masked = maskValue(original, pattern.type);
      matches.push({
        type: pattern.type,
        start: match.index,
        end: match.index + original.length,
        original,
        masked,
      });
    }
  }

  // Sort by position, deduplicate overlapping matches (keep longest)
  matches.sort((a, b) => a.start - b.start);
  return deduplicateOverlapping(matches);
}

/**
 * Mask PII in text. Replaces detected PII with [REDACTED:TYPE].
 */
export function maskPII(text: string): { masked: string; matches: PIIMatch[] } {
  const matches = detectPII(text);
  if (matches.length === 0) return { masked: text, matches };

  let result = '';
  let lastEnd = 0;

  for (const match of matches) {
    result += text.slice(lastEnd, match.start);
    result += match.masked;
    lastEnd = match.end;
  }
  result += text.slice(lastEnd);

  return { masked: result, matches };
}

// --- Helpers ---

function maskValue(value: string, type: PIIType): string {
  return `[REDACTED:${type}]`;
}

function deduplicateOverlapping(matches: PIIMatch[]): PIIMatch[] {
  if (matches.length <= 1) return matches;

  const result: PIIMatch[] = [matches[0]!];
  for (let i = 1; i < matches.length; i++) {
    const current = matches[i]!;
    const prev = result[result.length - 1]!;

    if (current.start < prev.end) {
      // Overlapping: keep the longer match
      if (current.end - current.start > prev.end - prev.start) {
        result[result.length - 1] = current;
      }
    } else {
      result.push(current);
    }
  }
  return result;
}
