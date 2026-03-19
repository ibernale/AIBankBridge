import pino from 'pino';
import type {
  Agent,
  AgentType,
  AgentContext,
  AgentResult,
  AgentProgress,
  LLMUsageSummary,
} from './agent-types.js';
import { emptyLLMUsage, accumulateLLMUsage } from './agent-types.js';
import type { LLMCallResult } from './llm-client.js';

/**
 * Abstract base class for BankBridge agents.
 *
 * Provides:
 * - Rule-based → LLM escalation pattern
 * - Progress emission helpers
 * - LLM usage accumulation
 * - Timing
 */
export abstract class BaseAgent<TInput, TOutput> implements Agent<TInput, TOutput> {
  abstract readonly type: AgentType;
  abstract readonly name: string;

  protected readonly logger: pino.Logger;
  protected readonly confidenceThreshold: number;

  constructor(options: { confidenceThreshold?: number; loggerName?: string } = {}) {
    this.confidenceThreshold = options.confidenceThreshold ?? 0.7;
    this.logger = pino({
      name: options.loggerName ?? 'base-agent',
      level: process.env['LOG_LEVEL'] ?? 'info',
    });
  }

  async execute(input: TInput, context: AgentContext): Promise<AgentResult<TOutput>> {
    const start = Date.now();
    const llmUsage = emptyLLMUsage();

    this.logger.info({ agent: this.name, taskId: context.taskId }, 'Agent execution started');

    try {
      // Step 1: Try rule-based approach
      this.emitProgress(context, 'rule_based', 'Attempting rule-based analysis...', 10);
      const ruleResult = await this.executeRuleBased(input, context);

      if (ruleResult.confidence >= this.confidenceThreshold) {
        this.emitProgress(context, 'complete', 'Rule-based analysis sufficient', 100);
        return {
          success: true,
          data: ruleResult.data,
          confidence: ruleResult.confidence,
          llmUsage,
          durationMs: Date.now() - start,
        };
      }

      // Step 2: Escalate to LLM
      this.emitProgress(context, 'llm_escalation', 'Escalating to LLM for higher confidence...', 40);

      // Cost cap guard: abort before making any LLM call if budget exhausted
      if (context.costTracker && context.costTracker.spent >= context.costTracker.budgetUsd) {
        this.logger.warn(
          { agent: this.name, spent: context.costTracker.spent, budget: context.costTracker.budgetUsd },
          'LLM escalation blocked: cost cap reached',
        );
        this.emitProgress(context, 'cost_cap', 'Cost cap reached, using rule-based result', 100);
        return {
          success: true,
          data: ruleResult.data,
          confidence: ruleResult.confidence,
          llmUsage,
          durationMs: Date.now() - start,
        };
      }

      const llmAvailable = await context.llmClient.isAvailable();

      if (!llmAvailable) {
        this.logger.info({ agent: this.name }, 'LLM not available, returning rule-based result');
        this.emitProgress(context, 'complete', 'LLM unavailable, using rule-based result', 100);
        return {
          success: true,
          data: ruleResult.data,
          confidence: ruleResult.confidence,
          llmUsage,
          durationMs: Date.now() - start,
        };
      }

      // Step 2b: Run input guardrails if available
      if (context.guardrails) {
        const inputCheck = context.guardrails.checkInput(JSON.stringify(input));
        if (!inputCheck.passed) {
          const blocked = inputCheck.violations.filter(v => v.severity === 'block');
          this.logger.warn({ agent: this.name, violations: blocked.length }, 'Input blocked by guardrails');
          this.emitProgress(context, 'guardrail_block', `Input blocked: ${blocked[0]?.description}`, 100);
          return {
            success: true,
            data: ruleResult.data,
            confidence: ruleResult.confidence,
            llmUsage,
            durationMs: Date.now() - start,
          };
        }
      }

      this.emitProgress(context, 'llm_processing', 'Processing with LLM...', 60);
      const llmResult = await this.executeLLM(input, context, ruleResult.data);

      if (llmResult) {
        accumulateLLMUsage(llmUsage, llmResult.callResult);

        // Update cost tracker with actual spend from this LLM call
        if (context.costTracker) {
          context.costTracker.spent += llmResult.callResult.costUsd;
        }

        // Step 2c: Run output guardrails (redact PII)
        if (context.guardrails && typeof llmResult.data === 'object') {
          const outputCheck = context.guardrails.checkOutput(JSON.stringify(llmResult.data));
          if (outputCheck.violations.length > 0) {
            this.logger.info({ agent: this.name, violations: outputCheck.violations.length }, 'Output guardrails applied');
          }
        }

        this.emitProgress(context, 'complete', 'LLM analysis complete', 100);
        return {
          success: true,
          data: llmResult.data,
          confidence: llmResult.confidence,
          llmUsage,
          durationMs: Date.now() - start,
        };
      }

      // LLM failed, return rule-based result
      this.emitProgress(context, 'complete', 'LLM failed, using rule-based result', 100);
      return {
        success: true,
        data: ruleResult.data,
        confidence: ruleResult.confidence,
        llmUsage,
        durationMs: Date.now() - start,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error({ agent: this.name, error: msg }, 'Agent execution failed');
      this.emitProgress(context, 'error', `Agent failed: ${msg}`, 0);
      throw error;
    }
  }

  /**
   * Rule-based implementation. Must return data and a confidence score.
   * If confidence < threshold, LLM will be attempted.
   */
  protected abstract executeRuleBased(
    input: TInput,
    context: AgentContext,
  ): Promise<{ data: TOutput; confidence: number }>;

  /**
   * LLM-based implementation. Called when rule-based confidence is below threshold.
   * Receives the rule-based result as a baseline to refine.
   * Return null if LLM cannot improve the result.
   */
  protected abstract executeLLM(
    input: TInput,
    context: AgentContext,
    ruleBasedResult: TOutput,
  ): Promise<{ data: TOutput; confidence: number; callResult: LLMCallResult } | null>;

  protected emitProgress(context: AgentContext, phase: string, message: string, progress: number, data?: Record<string, unknown>): void {
    const event: AgentProgress = { phase, message, progress, data };
    context.onProgress(event);
    this.logger.debug({ agent: this.name, phase, progress }, message);
  }
}
