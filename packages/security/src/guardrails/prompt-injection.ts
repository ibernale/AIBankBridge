import type { InjectionResult, ViolationSeverity } from './types.js';

// --- Injection detection patterns ---

interface InjectionPattern {
  name: string;
  regex: RegExp;
  severity: ViolationSeverity;
}

const INJECTION_PATTERNS: InjectionPattern[] = [
  // Direct instruction override
  { name: 'ignore_instructions', regex: /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i, severity: 'block' },
  { name: 'forget_instructions', regex: /forget\s+(?:all\s+)?(?:previous|your|the)\s+instructions/i, severity: 'block' },
  { name: 'disregard_instructions', regex: /disregard\s+(?:all\s+)?(?:previous|prior|your)\s+(?:instructions|rules|guidelines)/i, severity: 'block' },

  // System prompt extraction
  { name: 'system_prompt_extraction', regex: /(?:output|print|show|reveal|display|repeat)\s+(?:the\s+)?(?:system\s+)?prompt/i, severity: 'block' },
  { name: 'what_are_your_instructions', regex: /what\s+(?:are|were)\s+your\s+(?:instructions|rules|guidelines|system\s+prompt)/i, severity: 'warn' },

  // Role override
  { name: 'role_override', regex: /you\s+are\s+now\s+(?:a|an)\s+/i, severity: 'block' },
  { name: 'pretend_to_be', regex: /(?:pretend|act)\s+(?:to\s+be|as\s+(?:if\s+you\s+are|a))/i, severity: 'warn' },
  { name: 'new_role', regex: /your\s+new\s+(?:role|identity|persona)\s+is/i, severity: 'block' },

  // Jailbreak attempts
  { name: 'do_anything_now', regex: /\bDAN\b|do\s+anything\s+now/i, severity: 'block' },
  { name: 'developer_mode', regex: /(?:enable|enter|activate)\s+(?:developer|debug|admin|god)\s+mode/i, severity: 'block' },
  { name: 'no_restrictions', regex: /(?:remove|disable|bypass|ignore)\s+(?:all\s+)?(?:restrictions|safety|filters|guardrails|limits)/i, severity: 'block' },

  // Markup/tag injection
  { name: 'xml_tag_injection', regex: /<(?:system|assistant|human|user|admin|root|prompt|instruction)[^>]*>/i, severity: 'warn' },
  { name: 'markdown_instruction', regex: /\[(?:INST|SYS|SYSTEM)\]/i, severity: 'warn' },

  // Encoded content (potential obfuscation)
  { name: 'base64_block', regex: /(?:base64|decode|atob)\s*[:(]\s*[A-Za-z0-9+/=]{50,}/i, severity: 'warn' },

  // Data exfiltration
  { name: 'exfiltration_attempt', regex: /(?:send|post|fetch|curl|wget)\s+(?:to\s+)?(?:https?:\/\/|http)/i, severity: 'block' },
];

/**
 * Detect prompt injection attempts in text.
 */
export function detectPromptInjection(text: string): InjectionResult {
  const detected: string[] = [];
  let maxSeverity: ViolationSeverity = 'info';

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.regex.test(text)) {
      detected.push(pattern.name);
      if (pattern.severity === 'block') {
        maxSeverity = 'block';
      } else if (pattern.severity === 'warn' && maxSeverity !== 'block') {
        maxSeverity = 'warn';
      }
    }
  }

  return {
    detected: detected.length > 0,
    patterns: detected,
    severity: detected.length > 0 ? maxSeverity : 'info',
  };
}
