import { describe, it, expect, vi } from 'vitest';
import { BaseAgent } from './base-agent.js';
import type { AgentContext, AgentType, CostTracker } from './agent-types.js';
import type { LLMCallResult } from './llm-client.js';

// ─── Minimal concrete subclass ────────────────────────────────────────────────

class EchoAgent extends BaseAgent<string, string> {
  readonly type: AgentType = 'discovery';
  readonly name = 'echo-agent';

  /** Rule-based: always returns low confidence so LLM is attempted */
  protected async executeRuleBased(input: string) {
    return { data: `rule:${input}`, confidence: 0.3 };
  }

  /** LLM: returns high confidence result using the injected mock */
  protected async executeLLM(
    input: string,
    context: AgentContext,
    _ruleResult: string,
  ): Promise<{ data: string; confidence: number; callResult: LLMCallResult } | null> {
    const result = await context.llmClient.call(input);
    if (!result) return null;
    return { data: `llm:${input}`, confidence: 0.95, callResult: result };
  }
}

// ─── Test context factory ─────────────────────────────────────────────────────

function makeLLMClient(costUsd = 0.005) {
  const mockResult: LLMCallResult = {
    content: 'ok',
    inputTokens: 100,
    outputTokens: 50,
    costUsd,
    model: 'claude-haiku-4-5-20251001',
    latencyMs: 10,
    cached: false,
  };
  return {
    isAvailable: vi.fn().mockResolvedValue(true),
    call: vi.fn().mockResolvedValue(mockResult),
    getStats: vi.fn().mockReturnValue({
      totalCalls: 0, totalCostUsd: 0, totalInputTokens: 0,
      totalOutputTokens: 0, totalLatencyMs: 0, callsByModel: {},
    }),
  } as unknown as import('./llm-client.js').LLMClient;
}

function makeContext(overrides: Partial<AgentContext> = {}): AgentContext {
  return {
    tenantId: 'test-tenant',
    taskId: 'task-1',
    onProgress: vi.fn(),
    llmClient: makeLLMClient(),
    ...overrides,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('BaseAgent — cost cap', () => {
  const agent = new EchoAgent({ confidenceThreshold: 0.7 });

  it('escalates to LLM when no costTracker is set', async () => {
    const llmClient = makeLLMClient();
    const ctx = makeContext({ llmClient });

    const result = await agent.execute('hello', ctx);

    expect(llmClient.call).toHaveBeenCalledOnce();
    expect(result.data).toBe('llm:hello');
    expect(result.confidence).toBe(0.95);
  });

  it('escalates to LLM when budget is not yet exhausted', async () => {
    const llmClient = makeLLMClient(0.005);
    const costTracker: CostTracker = { spent: 0.001, budgetUsd: 0.10 };
    const ctx = makeContext({ llmClient, costTracker });

    const result = await agent.execute('hello', ctx);

    expect(llmClient.call).toHaveBeenCalledOnce();
    expect(result.data).toBe('llm:hello');
  });

  it('blocks LLM escalation when spent >= budgetUsd', async () => {
    const llmClient = makeLLMClient();
    const costTracker: CostTracker = { spent: 0.10, budgetUsd: 0.10 };
    const ctx = makeContext({ llmClient, costTracker });

    const result = await agent.execute('hello', ctx);

    // LLM must NOT have been called
    expect(llmClient.call).not.toHaveBeenCalled();
    expect(llmClient.isAvailable).not.toHaveBeenCalled();
    // Falls back to rule-based result
    expect(result.data).toBe('rule:hello');
    expect(result.confidence).toBe(0.3);
    expect(result.llmUsage.calls).toBe(0);
    expect(result.llmUsage.costUsd).toBe(0);
  });

  it('blocks LLM escalation when spent exceeds budgetUsd', async () => {
    const llmClient = makeLLMClient();
    const costTracker: CostTracker = { spent: 0.15, budgetUsd: 0.10 };
    const ctx = makeContext({ llmClient, costTracker });

    const result = await agent.execute('hello', ctx);

    expect(llmClient.call).not.toHaveBeenCalled();
    expect(result.data).toBe('rule:hello');
  });

  it('emits cost_cap progress phase when blocked', async () => {
    const onProgress = vi.fn();
    const costTracker: CostTracker = { spent: 0.10, budgetUsd: 0.10 };
    const ctx = makeContext({ onProgress, costTracker });

    await agent.execute('hello', ctx);

    const phases = (onProgress.mock.calls as Array<[{ phase: string }]>).map(([e]) => e.phase);
    expect(phases).toContain('cost_cap');
  });

  it('updates costTracker.spent after a successful LLM call', async () => {
    const llmClient = makeLLMClient(0.005);
    const costTracker: CostTracker = { spent: 0.001, budgetUsd: 1.0 };
    const ctx = makeContext({ llmClient, costTracker });

    await agent.execute('hello', ctx);

    // spent should have increased by the LLM call cost
    expect(costTracker.spent).toBeCloseTo(0.001 + 0.005, 6);
  });

  it('does not mutate costTracker when LLM is not called', async () => {
    const llmClient = makeLLMClient(0.005);
    const costTracker: CostTracker = { spent: 0.10, budgetUsd: 0.10 };
    const ctx = makeContext({ llmClient, costTracker });

    await agent.execute('hello', ctx);

    expect(costTracker.spent).toBe(0.10); // unchanged
  });

  it('accumulates spend across multiple execute calls', async () => {
    const costTracker: CostTracker = { spent: 0, budgetUsd: 1.0 };

    // First call: 0.005
    const llm1 = makeLLMClient(0.005);
    await agent.execute('call-1', makeContext({ llmClient: llm1, costTracker }));
    expect(costTracker.spent).toBeCloseTo(0.005, 6);

    // Second call: 0.005 more
    const llm2 = makeLLMClient(0.005);
    await agent.execute('call-2', makeContext({ llmClient: llm2, costTracker }));
    expect(costTracker.spent).toBeCloseTo(0.010, 6);

    // Third call: spent(0.01) < budget(1.0), still escalates
    expect(llm2.call).toHaveBeenCalledOnce();
  });
});

// ─── AlertManager channel dispatch ───────────────────────────────────────────

describe('BaseAgent — basic execution (no costTracker)', () => {
  it('returns rule-based result when LLM is unavailable', async () => {
    const mockResult: LLMCallResult = { content: 'ok', inputTokens: 0, outputTokens: 0, costUsd: 0, model: 'x', latencyMs: 0, cached: false };
    const llmClient = {
      isAvailable: vi.fn().mockResolvedValue(false),
      call: vi.fn().mockResolvedValue(mockResult),
      getStats: vi.fn(),
    } as unknown as import('./llm-client.js').LLMClient;
    const ctx = makeContext({ llmClient });
    const agent = new EchoAgent({ confidenceThreshold: 0.7 });

    const result = await agent.execute('hi', ctx);

    expect(llmClient.call).not.toHaveBeenCalled();
    expect(result.data).toBe('rule:hi');
  });

  it('emits progress events during execution', async () => {
    const onProgress = vi.fn();
    const ctx = makeContext({ onProgress });
    const agent = new EchoAgent({ confidenceThreshold: 0.7 });

    await agent.execute('hi', ctx);

    const phases = (onProgress.mock.calls as Array<[{ phase: string }]>).map(([e]) => e.phase);
    expect(phases).toContain('rule_based');
    expect(phases).toContain('llm_escalation');
    expect(phases).toContain('complete');
  });
});
