import { z } from 'zod';
import type { BankEndpointInventory } from '@bankbridge/discovery';
import type { LLMCallResult } from './llm-client.js';
import { BaseAgent } from './base-agent.js';
import type { AgentType, AgentContext } from './agent-types.js';

// Zod schema for LLM discovery output validation
const discoveryLLMOutputSchema = z.object({
  suggestedTools: z.array(z.string()),
  apiQualityScore: z.number().min(0).max(1),
  notes: z.array(z.string()),
});

// --- Input/Output types ---

export interface DiscoveryInput {
  bankName: string;
  apiManagerUrl: string;
}

export interface EnhancedInventory extends BankEndpointInventory {
  suggestedTools: string[];
  apiQualityScore: number;
  notes: string[];
}

/**
 * LLM-enhanced discovery agent.
 *
 * Uses the existing @bankbridge/discovery DiscoveryAgent for spec fetching and parsing,
 * then optionally enhances the results with LLM-powered semantic analysis.
 */
export class DiscoveryAgentLLM extends BaseAgent<DiscoveryInput, EnhancedInventory> {
  readonly type: AgentType = 'discovery';
  readonly name = 'discovery-agent';

  constructor(options?: { confidenceThreshold?: number }) {
    super({ confidenceThreshold: options?.confidenceThreshold ?? 0.6, loggerName: 'discovery-agent' });
  }

  protected async executeRuleBased(
    input: DiscoveryInput,
    context: AgentContext,
  ): Promise<{ data: EnhancedInventory; confidence: number }> {
    this.emitProgress(context, 'fetching_spec', `Fetching OpenAPI spec from ${input.apiManagerUrl}...`, 15);

    // Use existing discovery agent
    const { DiscoveryAgent } = await import('@bankbridge/discovery');
    const agent = new DiscoveryAgent();
    const inventory = await agent.discover({
      bankName: input.bankName,
      apiManagerUrl: input.apiManagerUrl,
    });

    this.emitProgress(context, 'analyzing', `Found ${inventory.endpointCount} endpoints, analyzing...`, 50);

    // Rule-based enhancement: suggest tools based on categories
    const suggestedTools = this.suggestToolsFromCategories(inventory);
    const apiQualityScore = this.assessApiQuality(inventory);
    const notes = this.generateNotes(inventory);

    const enhanced: EnhancedInventory = {
      ...inventory,
      suggestedTools,
      apiQualityScore,
      notes,
    };

    // Confidence based on how well-structured the API is
    const confidence = apiQualityScore >= 0.7 ? 0.75 : 0.5;

    return { data: enhanced, confidence };
  }

  protected async executeLLM(
    input: DiscoveryInput,
    context: AgentContext,
    ruleBasedResult: EnhancedInventory,
  ): Promise<{ data: EnhancedInventory; confidence: number; callResult: LLMCallResult } | null> {
    this.emitProgress(context, 'llm_analysis', 'Enhancing discovery with LLM analysis...', 70);

    // Prepare a summary of the API for LLM analysis (avoid sending full spec)
    const endpointSummary = ruleBasedResult.endpoints.slice(0, 20).map(ep => ({
      path: ep.path,
      method: ep.method,
      summary: ep.summary,
      category: ep.semanticCategory,
      tags: ep.tags,
    }));

    // Retrieve KB context about similar banks if available
    let kbContext = '';
    if (context.knowledgeBase) {
      try {
        const rag = await context.knowledgeBase.buildRAGContext(
          ruleBasedResult.categories.join(' '),
          { maxTokens: 1000, tenantId: context.tenantId },
        );
        if (rag.formattedContext) {
          kbContext = `\n\nFor reference, here are similar endpoints from previously integrated banks:\n${rag.formattedContext}\n`;
        }
      } catch {
        // KB not available
      }
    }

    const prompt = `Analyze this banking API and provide enhanced insights:

Bank: ${input.bankName}
Endpoints (${ruleBasedResult.endpointCount} total, showing first ${endpointSummary.length}):
${JSON.stringify(endpointSummary, null, 2)}

Security schemes: ${ruleBasedResult.securitySchemes.map(s => s.type).join(', ')}
Categories found: ${ruleBasedResult.categories.join(', ')}${kbContext}

Provide a JSON response with:
{
  "suggestedTools": ["list of MCP tool names that could be built from this API"],
  "apiQualityScore": 0.0-1.0,
  "notes": ["observations about API design, naming conventions, potential issues"]
}`;

    try {
      // Use schema-validated JSON call for type-safe LLM output
      const parsed = await context.llmClient.callJSONValidated(
        prompt,
        discoveryLLMOutputSchema,
        {
          systemPrompt: 'You are a banking API expert. Respond only with valid JSON.',
          model: 'claude-sonnet-4-20250514',
          maxTokens: 1024,
          temperature: 0,
        },
      );

      if (!parsed) return null;

      const enhanced: EnhancedInventory = {
        ...ruleBasedResult,
        suggestedTools: parsed.suggestedTools,
        apiQualityScore: parsed.apiQualityScore,
        notes: [...ruleBasedResult.notes, ...parsed.notes],
      };

      this.emitProgress(context, 'llm_complete', 'LLM analysis complete', 90);
      return {
        data: enhanced,
        confidence: 0.9,
        callResult: { content: '', model: 'claude-sonnet-4-20250514', inputTokens: 0, outputTokens: 0, latencyMs: 0, costUsd: 0, cached: false },
      };
    } catch (err) {
      this.logger.warn({ err }, 'LLM enhancement failed, using rule-based result');
      return null;
    }
  }

  // --- Private helpers ---

  private suggestToolsFromCategories(inventory: BankEndpointInventory): string[] {
    const toolMap: Record<string, string[]> = {
      accounts: ['list_accounts', 'get_balance'],
      payments: ['make_payment', 'get_payment_status'],
      cards: ['list_cards', 'block_card'],
      loans: ['list_loans'],
      customer: ['get_customer'],
    };

    const tools: string[] = [];
    for (const cat of inventory.categories) {
      const mapped = toolMap[cat];
      if (mapped) tools.push(...mapped);
    }
    return [...new Set(tools)];
  }

  private assessApiQuality(inventory: BankEndpointInventory): number {
    let score = 0;
    const total = 5;

    // Has security schemes
    if (inventory.securitySchemes.length > 0) score++;
    // Has categories
    if (inventory.categories.length > 0) score++;
    // Has reasonable number of endpoints
    if (inventory.endpointCount >= 3 && inventory.endpointCount <= 50) score++;
    // Endpoints have summaries
    const withSummaries = inventory.endpoints.filter(e => e.summary).length;
    if (withSummaries / Math.max(inventory.endpointCount, 1) > 0.5) score++;
    // Has categorized endpoints
    const categorized = inventory.endpoints.filter(e => e.semanticCategory && e.semanticCategory !== 'other').length;
    if (categorized / Math.max(inventory.endpointCount, 1) > 0.3) score++;

    return score / total;
  }

  private generateNotes(inventory: BankEndpointInventory): string[] {
    const notes: string[] = [];

    if (inventory.securitySchemes.length === 0) {
      notes.push('No security schemes detected — API may require manual security configuration');
    }

    if (inventory.endpointCount > 30) {
      notes.push(`Large API surface (${inventory.endpointCount} endpoints) — consider building tools incrementally`);
    }

    const uncategorized = inventory.endpoints.filter(e => !e.semanticCategory || e.semanticCategory === 'other');
    if (uncategorized.length > 0) {
      notes.push(`${uncategorized.length} endpoints could not be categorized automatically`);
    }

    return notes;
  }
}
