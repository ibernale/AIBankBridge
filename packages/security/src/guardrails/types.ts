// --- Guardrail violation types ---

export type ViolationSeverity = 'block' | 'warn' | 'info';

export interface Violation {
  rule: string;
  severity: ViolationSeverity;
  description: string;
  field?: string;
}

export interface GuardrailResult {
  passed: boolean;
  violations: Violation[];
  sanitizedContent?: string;
}

// --- PII types ---

export type PIIType = 'CREDIT_CARD' | 'IBAN' | 'SSN' | 'DNI' | 'NIE' | 'EMAIL' | 'PHONE' | 'ACCOUNT_NUMBER';

export interface PIIMatch {
  type: PIIType;
  start: number;
  end: number;
  original: string;
  masked: string;
}

// --- Prompt injection types ---

export interface InjectionResult {
  detected: boolean;
  patterns: string[];
  severity: ViolationSeverity;
}

// --- Rate limiting types ---

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
  limit: number;
}

export interface RateLimitConfig {
  requestsPerMinute: number;
  llmCallsPerMinute: number;
}

// --- Pipeline config ---

export interface GuardrailConfig {
  enablePII: boolean;
  enablePromptInjection: boolean;
  maxInputLength: number;       // chars
  maxOutputLength: number;      // chars
  customBlockPatterns: string[];
  piiAction: 'block' | 'redact' | 'warn';
  injectionAction: 'block' | 'warn';
}

export const DEFAULT_GUARDRAIL_CONFIG: GuardrailConfig = {
  enablePII: true,
  enablePromptInjection: true,
  maxInputLength: 50000,
  maxOutputLength: 100000,
  customBlockPatterns: [],
  piiAction: 'redact',
  injectionAction: 'warn',
};
