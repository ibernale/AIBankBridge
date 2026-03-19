import { describe, it, expect } from 'vitest';
import { MCPIntentAgent } from './mcp-intent-agent.js';
import { INTENT_TEST_CASES, createMockInventory } from './__fixtures__/golden-dataset.js';

describe('MCPIntentAgent', () => {
  const agent = new MCPIntentAgent();

  describe('analyzeIntent (rule-based)', () => {
    for (const testCase of INTENT_TEST_CASES) {
      it(`maps "${testCase.input}" → ${testCase.expected.toolName}`, () => {
        const result = agent.analyzeIntent(testCase.input);
        expect(result.toolName).toBe(testCase.expected.toolName);
        expect(result.semanticConcept).toBe(testCase.expected.semanticConcept);
        if (testCase.expected.hasInputFields) {
          expect(result.suggestedInputFields.length).toBeGreaterThan(0);
        }
        if (testCase.expected.hasOutputFields) {
          expect(result.suggestedOutputFields.length).toBeGreaterThan(0);
        }
      });
    }

    it('handles unknown intents gracefully', () => {
      const result = agent.analyzeIntent('do something completely unrelated to banking');
      expect(result.toolName).toBeTruthy();
      expect(result.toolDescription).toBeTruthy();
    });

    it('infers category from keywords', () => {
      const result = agent.analyzeIntent('show me all my deposits and savings');
      expect(result.semanticConcept).toBe('accounts');
    });
  });

  describe('buildToolSpec', () => {
    it('builds spec with matching endpoints', () => {
      const intent = agent.analyzeIntent('List all accounts');
      const inventory = createMockInventory('TestBank', ['accounts', 'payments'], 10);
      const spec = agent.buildToolSpec(intent, [inventory]);

      expect(spec.name).toBe('list_accounts');
      expect(spec.supportedBanks.length).toBeGreaterThan(0);
      expect(spec.inputSchema).toBeDefined();
      expect(spec.outputSchema).toBeDefined();
    });

    it('handles multiple banks', () => {
      const intent = agent.analyzeIntent('Make a payment');
      const inv1 = createMockInventory('Bank1', ['payments'], 5);
      const inv2 = createMockInventory('Bank2', ['payments'], 5);
      const spec = agent.buildToolSpec(intent, [inv1, inv2]);

      expect(spec.supportedBanks.length).toBe(2);
    });

    it('skips banks without matching endpoints', () => {
      const intent = agent.analyzeIntent('List loans');
      const inv = createMockInventory('NoLoansBank', ['accounts', 'payments'], 5);
      const spec = agent.buildToolSpec(intent, [inv]);

      expect(spec.supportedBanks.length).toBe(0);
    });

    it('generates execution plans with steps', () => {
      const intent = agent.analyzeIntent('Get account balance');
      const inv = createMockInventory('TestBank', ['accounts'], 5);
      const spec = agent.buildToolSpec(intent, [inv]);

      if (spec.supportedBanks.length > 0) {
        const plan = spec.supportedBanks[0]!;
        expect(plan.steps.length).toBeGreaterThan(0);
        expect(plan.steps[0]!.endpointPath).toBeTruthy();
        expect(plan.steps[0]!.method).toBeTruthy();
      }
    });

    it('infers field mappings for endpoints', () => {
      const intent = agent.analyzeIntent('Get account balance');
      const inv = createMockInventory('TestBank', ['accounts'], 5);
      const spec = agent.buildToolSpec(intent, [inv]);

      if (spec.supportedBanks.length > 0) {
        const plan = spec.supportedBanks[0]!;
        // Steps should have input/output mappings
        for (const step of plan.steps) {
          expect(step.inputMapping).toBeDefined();
          expect(step.outputMapping).toBeDefined();
        }
      }
    });
  });
});
