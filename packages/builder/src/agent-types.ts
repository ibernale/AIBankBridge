import type { LLMClient, LLMCallResult } from './llm-client.js';

// --- Agent type system ---

export type AgentType = 'discovery' | 'intent' | 'builder';

export type TaskType = 'discover-bank' | 'build-connector' | 'deploy-connector';

export type TaskStatus = 'pending' | 'active' | 'completed' | 'failed' | 'dead-letter';

// --- Agent context & progress ---

export interface AgentProgress {
  phase: string;
  message: string;
  progress: number; // 0-100
  data?: Record<string, unknown>;
}

/**
 * Knowledge Base interface consumed by agents for RAG-enhanced responses.
 * Implemented by @bankbridge/knowledge RAGContextBuilder.
 */
export interface KnowledgeBase {
  search(query: string, opts?: { bankId?: string; topK?: number }): Promise<Array<{ title: string; content: string; score: number }>>;
  buildRAGContext(query: string, opts?: { bankId?: string; maxTokens?: number; tenantId?: string }): Promise<{ formattedContext: string; tokenEstimate: number }>;
}

/**
 * Guardrail pipeline interface consumed by agents.
 * Implemented by @bankbridge/security GuardrailPipeline.
 */
export interface GuardrailCheck {
  checkInput(text: string): { passed: boolean; violations: Array<{ rule: string; severity: string; description: string }> };
  checkOutput(text: string): { passed: boolean; violations: Array<{ rule: string; severity: string; description: string }>; sanitizedContent?: string };
}

/**
 * Optional cost cap tracker. When provided, BaseAgent will refuse to escalate
 * to the LLM if spent has reached or exceeded budgetUsd, protecting against
 * runaway LLM costs per task.
 */
export interface CostTracker {
  /** Cumulative USD already spent by this agent execution. */
  spent: number;
  /** Hard limit in USD. LLM escalation is blocked once spent >= budgetUsd. */
  budgetUsd: number;
}

export interface AgentContext {
  tenantId: string;
  taskId: string;
  correlationId?: string;
  onProgress: (progress: AgentProgress) => void;
  llmClient: LLMClient;
  abortSignal?: AbortSignal;
  knowledgeBase?: KnowledgeBase;
  guardrails?: GuardrailCheck;
  /** Optional per-task spend cap. Mutated in-place by BaseAgent after each LLM call. */
  costTracker?: CostTracker;
}

// --- Agent result ---

export interface LLMUsageSummary {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  calls: number;
}

export interface AgentResult<T = unknown> {
  success: boolean;
  data: T;
  confidence: number;
  llmUsage: LLMUsageSummary;
  durationMs: number;
}

// --- Agent interface ---

export interface Agent<TInput = unknown, TOutput = unknown> {
  readonly type: AgentType;
  readonly name: string;
  execute(input: TInput, context: AgentContext): Promise<AgentResult<TOutput>>;
}

// --- Helper to accumulate LLM usage ---

export function emptyLLMUsage(): LLMUsageSummary {
  return { inputTokens: 0, outputTokens: 0, costUsd: 0, calls: 0 };
}

export function accumulateLLMUsage(summary: LLMUsageSummary, result: LLMCallResult): void {
  summary.inputTokens += result.inputTokens;
  summary.outputTokens += result.outputTokens;
  summary.costUsd += result.costUsd;
  summary.calls++;
}
