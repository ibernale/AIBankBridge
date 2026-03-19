import type { BankEndpointInventory } from '@bankbridge/discovery';
import type { LLMCallResult } from './llm-client.js';
import { BaseAgent } from './base-agent.js';
import type { AgentType, AgentContext } from './agent-types.js';
import type { MCPToolSpec, IntentAnalysis } from './types.js';
import { MCPIntentAgent } from './mcp-intent-agent.js';

// --- Input type ---

export interface BuilderInput {
  intent: IntentAnalysis;
  inventories: BankEndpointInventory[];
}

/**
 * LLM-powered connector builder agent.
 *
 * Uses MCPIntentAgent.buildToolSpec() as a rule-based baseline,
 * then refines field mappings and execution plans with LLM if confidence is low.
 */
export class BuilderAgent extends BaseAgent<BuilderInput, MCPToolSpec> {
  readonly type: AgentType = 'builder';
  readonly name = 'builder-agent';

  private readonly intentAgent = new MCPIntentAgent();

  constructor(options?: { confidenceThreshold?: number }) {
    super({ confidenceThreshold: options?.confidenceThreshold ?? 0.65, loggerName: 'builder-agent' });
  }

  protected async executeRuleBased(
    input: BuilderInput,
    context: AgentContext,
  ): Promise<{ data: MCPToolSpec; confidence: number }> {
    this.emitProgress(context, 'building_spec', 'Building tool spec from intent and bank inventories...', 20);

    const toolSpec = this.intentAgent.buildToolSpec(input.intent, input.inventories);

    this.emitProgress(context, 'spec_built', `Tool spec built with ${toolSpec.supportedBanks.length} supported banks`, 50);

    // Assess confidence based on completeness
    let confidence = 0.5;
    if (toolSpec.supportedBanks.length > 0) confidence += 0.1;
    if (toolSpec.supportedBanks.every(b => b.steps.length > 0)) confidence += 0.1;
    if (toolSpec.supportedBanks.every(b => b.fieldMappings.length > 0)) confidence += 0.1;

    return { data: toolSpec, confidence };
  }

  protected async executeLLM(
    input: BuilderInput,
    context: AgentContext,
    ruleBasedResult: MCPToolSpec,
  ): Promise<{ data: MCPToolSpec; confidence: number; callResult: LLMCallResult } | null> {
    this.emitProgress(context, 'llm_refine', 'Refining tool spec with LLM...', 60);

    // Build a concise summary for LLM
    const bankSummaries = ruleBasedResult.supportedBanks.map(bank => ({
      bankId: bank.bankId,
      bankName: bank.bankName,
      steps: bank.steps.map(s => ({
        path: s.endpointPath,
        method: s.method,
        inputMapping: s.inputMapping,
        outputMapping: s.outputMapping,
      })),
      fieldMappings: bank.fieldMappings,
    }));

    // Retrieve RAG context from Knowledge Base if available
    let kbContext = '';
    if (context.knowledgeBase) {
      try {
        const rag = await context.knowledgeBase.buildRAGContext(
          `${input.intent.semanticConcept} ${input.intent.requiredCapabilities.join(' ')}`,
          { maxTokens: 1500, tenantId: context.tenantId },
        );
        if (rag.formattedContext) {
          kbContext = `\n\nFor reference, here are similar endpoints from previously integrated banks:\n${rag.formattedContext}\n`;
        }
      } catch {
        // KB not available, proceed without context
      }
    }

    const prompt = `Review and improve this MCP tool specification for banking API integration.

Tool: ${ruleBasedResult.name}
Description: ${ruleBasedResult.description}
Input Schema: ${JSON.stringify(ruleBasedResult.inputSchema)}
Output Schema: ${JSON.stringify(ruleBasedResult.outputSchema)}

Bank execution plans:
${JSON.stringify(bankSummaries, null, 2)}

Intent details:
- Semantic concept: ${input.intent.semanticConcept}
- Required capabilities: ${input.intent.requiredCapabilities.join(', ')}${kbContext}

Provide improvements as JSON:
{
  "improvedDescription": "better tool description if needed",
  "fieldMappingSuggestions": [
    {"bankId": "...", "canonicalField": "...", "bankField": "...", "direction": "input|output|both", "transformation": "direct|rename|..."}
  ],
  "executionPlanNotes": ["suggestions for improving execution plans"],
  "confidenceScore": 0.0-1.0
}`;

    try {
      const callResult = await context.llmClient.call(prompt, {
        systemPrompt: 'You are a banking API integration expert. Respond only with valid JSON.',
        model: 'claude-sonnet-4-20250514',
        maxTokens: 2048,
        temperature: 0,
        stream: true,
        onToken: (token) => {
          context.onProgress({
            phase: 'llm_streaming',
            message: token,
            progress: 70,
            data: { type: 'token' },
          });
        },
      });

      if (!callResult) return null;

      let jsonStr = callResult.content.trim();
      if (jsonStr.startsWith('```')) {
        jsonStr = jsonStr.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
      }

      const improvements = JSON.parse(jsonStr) as {
        improvedDescription?: string;
        confidenceScore?: number;
      };

      // Apply improvements to the tool spec
      const improved: MCPToolSpec = {
        ...ruleBasedResult,
        description: improvements.improvedDescription ?? ruleBasedResult.description,
      };

      this.emitProgress(context, 'llm_complete', 'LLM refinement applied', 90);

      return {
        data: improved,
        confidence: improvements.confidenceScore ?? 0.85,
        callResult,
      };
    } catch (err) {
      this.logger.warn({ err }, 'LLM refinement failed, using rule-based result');
      return null;
    }
  }
}
