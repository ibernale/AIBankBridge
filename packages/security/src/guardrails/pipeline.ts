import pino from 'pino';
import type { GuardrailResult, GuardrailConfig, Violation } from './types.js';
import { DEFAULT_GUARDRAIL_CONFIG } from './types.js';
import { detectPII, maskPII } from './pii-detector.js';
import { detectPromptInjection } from './prompt-injection.js';

const logger = pino({ name: 'guardrails', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * Guardrail pipeline that chains input/output checks.
 * Runs: size check → prompt injection → PII → custom patterns.
 */
export class GuardrailPipeline {
  private readonly config: GuardrailConfig;

  constructor(config?: Partial<GuardrailConfig>) {
    this.config = { ...DEFAULT_GUARDRAIL_CONFIG, ...config };
  }

  /**
   * Check input text before sending to LLM.
   */
  checkInput(text: string): GuardrailResult {
    const violations: Violation[] = [];

    // 1. Size check
    if (text.length > this.config.maxInputLength) {
      violations.push({
        rule: 'max_input_length',
        severity: 'block',
        description: `Input exceeds maximum length (${text.length}/${this.config.maxInputLength} chars)`,
      });
      return { passed: false, violations };
    }

    // 2. Prompt injection detection
    if (this.config.enablePromptInjection) {
      const injection = detectPromptInjection(text);
      if (injection.detected) {
        const severity = this.config.injectionAction === 'block' ? injection.severity : 'warn';
        violations.push({
          rule: 'prompt_injection',
          severity,
          description: `Potential prompt injection detected: ${injection.patterns.join(', ')}`,
        });
        logger.warn({ patterns: injection.patterns }, 'Prompt injection detected in input');

        if (severity === 'block') {
          return { passed: false, violations };
        }
      }
    }

    // 3. PII detection in input (warn, don't redact inputs)
    if (this.config.enablePII) {
      const piiMatches = detectPII(text);
      if (piiMatches.length > 0) {
        const types = [...new Set(piiMatches.map(m => m.type))];
        violations.push({
          rule: 'pii_in_input',
          severity: 'warn',
          description: `PII detected in input: ${types.join(', ')} (${piiMatches.length} instances)`,
        });
        logger.warn({ piiTypes: types, count: piiMatches.length }, 'PII detected in input');
      }
    }

    // 4. Custom block patterns
    for (const pattern of this.config.customBlockPatterns) {
      try {
        const regex = new RegExp(pattern, 'i');
        if (regex.test(text)) {
          violations.push({
            rule: 'custom_pattern',
            severity: 'block',
            description: `Custom block pattern matched: ${pattern}`,
          });
          return { passed: false, violations };
        }
      } catch {
        // Invalid regex, skip
      }
    }

    const hasBlocking = violations.some(v => v.severity === 'block');
    return { passed: !hasBlocking, violations };
  }

  /**
   * Check and sanitize output text from LLM/bank responses.
   */
  checkOutput(text: string): GuardrailResult {
    const violations: Violation[] = [];
    let sanitized = text;

    // 1. Size check
    if (text.length > this.config.maxOutputLength) {
      sanitized = text.slice(0, this.config.maxOutputLength);
      violations.push({
        rule: 'max_output_length',
        severity: 'warn',
        description: `Output truncated (${text.length}/${this.config.maxOutputLength} chars)`,
      });
    }

    // 2. PII detection and masking in output
    if (this.config.enablePII) {
      const { masked, matches } = maskPII(sanitized);

      if (matches.length > 0) {
        const types = [...new Set(matches.map(m => m.type))];

        if (this.config.piiAction === 'block') {
          violations.push({
            rule: 'pii_in_output',
            severity: 'block',
            description: `PII found in output: ${types.join(', ')}. Output blocked.`,
          });
          return { passed: false, violations };
        }

        if (this.config.piiAction === 'redact') {
          sanitized = masked;
          violations.push({
            rule: 'pii_redacted',
            severity: 'info',
            description: `PII redacted in output: ${types.join(', ')} (${matches.length} instances)`,
          });
        } else {
          violations.push({
            rule: 'pii_in_output',
            severity: 'warn',
            description: `PII detected in output: ${types.join(', ')} (${matches.length} instances)`,
          });
        }

        logger.info({ piiTypes: types, count: matches.length, action: this.config.piiAction }, 'PII processed in output');
      }
    }

    const hasBlocking = violations.some(v => v.severity === 'block');
    return {
      passed: !hasBlocking,
      violations,
      sanitizedContent: sanitized !== text ? sanitized : undefined,
    };
  }
}
