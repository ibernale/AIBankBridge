import { describe, it, expect } from 'vitest';
import { BuilderAgent } from './builder-agent.js';
import { MCPIntentAgent } from './mcp-intent-agent.js';
import { getLLMClient } from './llm-client.js';
import { createMockInventory } from './__fixtures__/golden-dataset.js';
import type { AgentContext } from './agent-types.js';

function createTestContext(): AgentContext {
  return {
    tenantId: 'test',
    taskId: 'test-task',
    onProgress: () => {},
    llmClient: getLLMClient(),
  };
}

describe('BuilderAgent', () => {
  const builder = new BuilderAgent();
  const intentAgent = new MCPIntentAgent();

  it('has correct type and name', () => {
    expect(builder.type).toBe('builder');
    expect(builder.name).toBe('builder-agent');
  });

  it('builds tool spec from intent and inventories (rule-based)', async () => {
    const intent = intentAgent.analyzeIntent('List all accounts');
    const inventory = createMockInventory('TestBank', ['accounts', 'payments'], 10);
    const context = createTestContext();

    const result = await builder.execute(
      { intent, inventories: [inventory] },
      context,
    );

    expect(result.success).toBe(true);
    expect(result.data.name).toBe('list_accounts');
    expect(result.confidence).toBeGreaterThan(0);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('returns higher confidence when banks have matching endpoints', async () => {
    const intent = intentAgent.analyzeIntent('Make a payment');
    const inv = createMockInventory('PaymentBank', ['payments'], 5);
    const context = createTestContext();

    const result = await builder.execute({ intent, inventories: [inv] }, context);
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it('returns lower confidence when no banks match', async () => {
    const intent = intentAgent.analyzeIntent('List loans');
    const inv = createMockInventory('NoLoansBank', ['accounts'], 5);
    const context = createTestContext();

    const result = await builder.execute({ intent, inventories: [inv] }, context);
    expect(result.confidence).toBeLessThanOrEqual(0.8);
  });

  it('tracks LLM usage (zero when rule-based only)', async () => {
    const intent = intentAgent.analyzeIntent('Get balance');
    const inv = createMockInventory('Bank', ['accounts'], 5);
    const context = createTestContext();

    const result = await builder.execute({ intent, inventories: [inv] }, context);
    // Without ANTHROPIC_API_KEY, LLM is not used
    expect(result.llmUsage.calls).toBe(0);
    expect(result.llmUsage.costUsd).toBe(0);
  });

  it('emits progress events during execution', async () => {
    const phases: string[] = [];
    const intent = intentAgent.analyzeIntent('List cards');
    const inv = createMockInventory('CardBank', ['cards'], 5);

    const result = await builder.execute(
      { intent, inventories: [inv] },
      { ...createTestContext(), onProgress: (p) => phases.push(p.phase) },
    );

    expect(phases.length).toBeGreaterThan(0);
    expect(phases).toContain('rule_based');
    expect(result.success).toBe(true);
  });
});
