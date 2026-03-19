import { z } from 'zod';
import pino from 'pino';
import type { BankEndpointInventory, DiscoveredEndpoint } from '@bankbridge/discovery';
import { getLLMClient } from './llm-client.js';
import type { LLMCallResult } from './llm-client.js';
import { BaseAgent } from './base-agent.js';
import type { AgentType, AgentContext } from './agent-types.js';
import type {
  MCPToolSpec,
  BankExecutionPlan,
  ExecutionStep,
  FieldMappingRule,
  IntentAnalysis,
  InputFieldSpec,
  OutputFieldSpec,
  SecurityTranslation,
} from './types.js';

// Zod schema for LLM intent analysis output validation
const intentAnalysisSchema = z.object({
  toolName: z.string().min(1),
  toolDescription: z.string().min(1),
  semanticConcept: z.enum(['accounts', 'payments', 'cards', 'loans', 'customer', 'other']),
  requiredCapabilities: z.array(z.string()),
  suggestedInputFields: z.array(z.object({
    name: z.string(),
    type: z.string(),
    required: z.boolean().optional(),
    description: z.string(),
  })),
  suggestedOutputFields: z.array(z.object({
    name: z.string(),
    type: z.string(),
    description: z.string(),
  })),
});

const logger = pino({
  name: 'mcp-intent-agent',
  level: process.env['LOG_LEVEL'] ?? 'info',
  transport: process.env['NODE_ENV'] !== 'production'
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
});

const TOOL_TEMPLATES: Record<string, IntentAnalysis> = {
  list_accounts: {
    toolName: 'list_accounts',
    toolDescription: 'List bank accounts for a customer',
    semanticConcept: 'accounts',
    requiredCapabilities: ['list accounts'],
    suggestedInputFields: [
      { name: 'customerId', type: 'string', required: false, description: 'Filter by customer ID' },
      { name: 'status', type: 'string', required: false, description: 'Filter by account status' },
      { name: 'limit', type: 'number', required: false, description: 'Max results to return' },
    ],
    suggestedOutputFields: [
      { name: 'accounts', type: 'array', description: 'List of accounts' },
      { name: 'total', type: 'number', description: 'Total number of accounts' },
    ],
  },
  get_balance: {
    toolName: 'get_balance',
    toolDescription: 'Get the balance of a specific bank account',
    semanticConcept: 'accounts',
    requiredCapabilities: ['get balance'],
    suggestedInputFields: [
      { name: 'accountId', type: 'string', required: true, description: 'Account identifier' },
    ],
    suggestedOutputFields: [
      { name: 'balance', type: 'number', description: 'Current balance' },
      { name: 'availableBalance', type: 'number', description: 'Available balance' },
      { name: 'currency', type: 'string', description: 'Currency code' },
    ],
  },
  make_payment: {
    toolName: 'make_payment',
    toolDescription: 'Initiate a payment transfer from one account to another',
    semanticConcept: 'payments',
    requiredCapabilities: ['initiate payment'],
    suggestedInputFields: [
      { name: 'debitAccountId', type: 'string', required: true, description: 'Source account ID' },
      { name: 'creditorIban', type: 'string', required: true, description: 'Destination IBAN' },
      { name: 'creditorName', type: 'string', required: true, description: 'Recipient name' },
      { name: 'amount', type: 'number', required: true, description: 'Payment amount' },
      { name: 'currency', type: 'string', required: true, description: 'Currency code' },
      { name: 'reference', type: 'string', required: false, description: 'Payment reference' },
    ],
    suggestedOutputFields: [
      { name: 'paymentId', type: 'string', description: 'Payment identifier' },
      { name: 'status', type: 'string', description: 'Payment status' },
    ],
  },
  get_payment_status: {
    toolName: 'get_payment_status',
    toolDescription: 'Get the status of a payment',
    semanticConcept: 'payments',
    requiredCapabilities: ['get payment status'],
    suggestedInputFields: [
      { name: 'paymentId', type: 'string', required: true, description: 'Payment identifier' },
    ],
    suggestedOutputFields: [
      { name: 'paymentId', type: 'string', description: 'Payment identifier' },
      { name: 'status', type: 'string', description: 'Current status' },
      { name: 'amount', type: 'number', description: 'Payment amount' },
      { name: 'currency', type: 'string', description: 'Currency code' },
    ],
  },
  list_cards: {
    toolName: 'list_cards',
    toolDescription: 'List cards for a customer',
    semanticConcept: 'cards',
    requiredCapabilities: ['list cards'],
    suggestedInputFields: [
      { name: 'customerId', type: 'string', required: false, description: 'Filter by customer ID' },
    ],
    suggestedOutputFields: [
      { name: 'cards', type: 'array', description: 'List of cards' },
    ],
  },
  block_card: {
    toolName: 'block_card',
    toolDescription: 'Block a card to prevent transactions',
    semanticConcept: 'cards',
    requiredCapabilities: ['block card'],
    suggestedInputFields: [
      { name: 'cardId', type: 'string', required: true, description: 'Card identifier' },
    ],
    suggestedOutputFields: [
      { name: 'cardId', type: 'string', description: 'Card identifier' },
      { name: 'status', type: 'string', description: 'New card status' },
    ],
  },
  list_loans: {
    toolName: 'list_loans',
    toolDescription: 'List loans for a customer',
    semanticConcept: 'loans',
    requiredCapabilities: ['list loans'],
    suggestedInputFields: [
      { name: 'customerId', type: 'string', required: true, description: 'Customer identifier' },
    ],
    suggestedOutputFields: [
      { name: 'loans', type: 'array', description: 'List of loans' },
    ],
  },
  get_customer: {
    toolName: 'get_customer',
    toolDescription: 'Get customer profile information',
    semanticConcept: 'customer',
    requiredCapabilities: ['get customer'],
    suggestedInputFields: [
      { name: 'customerId', type: 'string', required: true, description: 'Customer identifier' },
    ],
    suggestedOutputFields: [
      { name: 'firstName', type: 'string', description: 'First name' },
      { name: 'lastName', type: 'string', description: 'Last name' },
      { name: 'email', type: 'string', description: 'Email address' },
      { name: 'kycStatus', type: 'string', description: 'KYC verification status' },
    ],
  },
};

/**
 * IntentAgent implementation conforming to the Agent<TInput, TOutput> interface.
 * Uses the rule-based → LLM escalation pattern via BaseAgent.
 */
export class IntentAgent extends BaseAgent<string, IntentAnalysis> {
  readonly type: AgentType = 'intent';
  readonly name = 'intent-agent';

  private readonly inner = new MCPIntentAgent();

  constructor(options?: { confidenceThreshold?: number }) {
    super({ confidenceThreshold: options?.confidenceThreshold, loggerName: 'intent-agent' });
  }

  protected async executeRuleBased(
    input: string,
    _context: AgentContext,
  ): Promise<{ data: IntentAnalysis; confidence: number }> {
    const result = this.inner.analyzeIntent(input);
    // Rule-based gets 0.6 confidence (below default 0.7 threshold to trigger LLM)
    const confidence = TOOL_TEMPLATES[result.toolName] ? 0.8 : 0.5;
    return { data: result, confidence };
  }

  protected async executeLLM(
    input: string,
    context: AgentContext,
    _ruleBasedResult: IntentAnalysis,
  ): Promise<{ data: IntentAnalysis; confidence: number; callResult: LLMCallResult } | null> {
    const systemPrompt = `<role>
You are a banking API expert that analyzes natural language descriptions of MCP tools
and produces structured specifications.
</role>

<categories>
Valid semantic categories: accounts, payments, cards, loans, customer
</categories>

<output_schema>
{
  "toolName": "snake_case_name (e.g., list_accounts, make_payment)",
  "toolDescription": "clear description of what the tool does",
  "semanticConcept": "one of: accounts, payments, cards, loans, customer",
  "requiredCapabilities": ["list of capabilities"],
  "suggestedInputFields": [
    {"name": "fieldName", "type": "string|number|boolean", "required": true, "description": "field purpose"}
  ],
  "suggestedOutputFields": [
    {"name": "fieldName", "type": "string|number|array|object", "description": "field purpose"}
  ]
}
</output_schema>`;

    try {
      // Use schema-validated JSON call for type-safe LLM output
      const parsed = await context.llmClient.callJSONValidated(
        `Analyze this MCP tool description and produce a structured specification:\n\n"${input}"`,
        intentAnalysisSchema,
        {
          systemPrompt: `${systemPrompt}\n\nIMPORTANT: Your response must be valid JSON only.`,
          model: 'claude-sonnet-4-20250514',
          maxTokens: 1024,
          temperature: 0,
        },
      );

      if (!parsed) return null;

      return {
        data: parsed as IntentAnalysis,
        confidence: 0.95,
        callResult: { content: '', model: 'claude-sonnet-4-20250514', inputTokens: 0, outputTokens: 0, latencyMs: 0, costUsd: 0, cached: false },
      };
    } catch {
      return null;
    }
  }

  /** Convenience: build tool spec using the inner agent */
  buildToolSpec(intent: IntentAnalysis, inventories: BankEndpointInventory[]): MCPToolSpec {
    return this.inner.buildToolSpec(intent, inventories);
  }
}

export class MCPIntentAgent {
  /**
   * @deprecated Use IntentAgent.execute() instead. Kept for backward compatibility.
   * Analyze intent using Claude API if available, falling back to rule-based matching.
   */
  async analyzeIntentSmart(naturalLanguageDescription: string): Promise<IntentAnalysis> {
    const llm = getLLMClient();
    const available = await llm.isAvailable();

    if (available) {
      const llmResult = await this.analyzeIntentWithLLM(naturalLanguageDescription);
      if (llmResult) return llmResult;
    }

    // Fallback to rule-based
    return this.analyzeIntent(naturalLanguageDescription);
  }

  /**
   * Use Claude to analyze natural language and produce a structured IntentAnalysis.
   */
  private async analyzeIntentWithLLM(description: string): Promise<IntentAnalysis | null> {
    const llm = getLLMClient();

    const systemPrompt = `<role>
You are a banking API expert that analyzes natural language descriptions of MCP tools
and produces structured specifications.
</role>

<context>
BankBridge connects AI agents to heterogeneous banking APIs. Users describe what tool
they need, and you produce a structured specification that maps to banking API endpoints.
</context>

<categories>
Valid semantic categories: accounts, payments, cards, loans, customer
</categories>

<output_schema>
{
  "toolName": "snake_case_name (e.g., list_accounts, make_payment)",
  "toolDescription": "clear description of what the tool does",
  "semanticConcept": "one of: accounts, payments, cards, loans, customer",
  "requiredCapabilities": ["list of capabilities like 'list accounts', 'initiate payment'"],
  "suggestedInputFields": [
    {"name": "fieldName", "type": "string|number|boolean", "required": true, "description": "field purpose"}
  ],
  "suggestedOutputFields": [
    {"name": "fieldName", "type": "string|number|array|object", "description": "field purpose"}
  ]
}
</output_schema>`;

    try {
      const result = await llm.callJSONValidated(
        `Analyze this MCP tool description and produce a structured specification:\n\n"${description}"`,
        intentAnalysisSchema,
        {
          systemPrompt,
          model: 'claude-sonnet-4-20250514',
          maxTokens: 1024,
          temperature: 0,
        },
      );

      if (result) {
        logger.info({ toolName: result.toolName, model: 'claude-sonnet-4-20250514' }, 'LLM intent analysis succeeded');
        return result as IntentAnalysis;
      }

      logger.warn('LLM returned incomplete intent analysis, falling back to rules');
      return null;
    } catch (err) {
      logger.error({ err }, 'LLM intent analysis failed, falling back to rules');
      return null;
    }
  }

  /**
   * Rule-based intent analysis (original implementation).
   * Used as fallback when LLM is not available.
   */
  analyzeIntent(naturalLanguageDescription: string): IntentAnalysis {
    const desc = naturalLanguageDescription.toLowerCase();

    // Match against known templates
    for (const [, template] of Object.entries(TOOL_TEMPLATES)) {
      const keywords = [template.toolName.replace(/_/g, ' '), ...template.requiredCapabilities, template.semanticConcept];
      if (keywords.some(kw => desc.includes(kw))) {
        logger.info({ matched: template.toolName }, 'Intent matched template (rule-based)');
        return template;
      }
    }

    // Fallback: try to extract intent from description
    logger.info({ description: naturalLanguageDescription }, 'No template match, inferring intent');
    return {
      toolName: desc.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 50),
      toolDescription: naturalLanguageDescription,
      semanticConcept: this.inferCategory(desc),
      requiredCapabilities: [desc],
      suggestedInputFields: [],
      suggestedOutputFields: [],
    };
  }

  buildToolSpec(
    intent: IntentAnalysis,
    inventories: BankEndpointInventory[],
  ): MCPToolSpec {
    const inputSchema = this.buildInputSchema(intent.suggestedInputFields);
    const outputSchema = this.buildOutputSchema(intent.suggestedOutputFields);

    const supportedBanks: BankExecutionPlan[] = [];

    for (const inventory of inventories) {
      const matchingEndpoints = this.findMatchingEndpoints(intent, inventory);
      if (matchingEndpoints.length === 0) {
        logger.info({ bank: inventory.bankName, tool: intent.toolName }, 'No matching endpoints');
        continue;
      }

      const plan = this.buildExecutionPlan(intent, inventory, matchingEndpoints);
      supportedBanks.push(plan);
      logger.info({ bank: inventory.bankName, steps: plan.steps.length }, 'Execution plan built');
    }

    return {
      name: intent.toolName,
      description: intent.toolDescription,
      inputSchema,
      outputSchema,
      supportedBanks,
    };
  }

  private findMatchingEndpoints(
    intent: IntentAnalysis,
    inventory: BankEndpointInventory,
  ): DiscoveredEndpoint[] {
    return inventory.endpoints.filter(ep => {
      if (ep.semanticCategory !== intent.semanticConcept && intent.semanticConcept !== 'other') {
        return false;
      }
      const epText = `${ep.path} ${ep.summary} ${ep.tags.join(' ')}`.toLowerCase();
      return intent.requiredCapabilities.some(cap =>
        cap.split(' ').some(word => epText.includes(word))
      );
    });
  }

  private buildExecutionPlan(
    intent: IntentAnalysis,
    inventory: BankEndpointInventory,
    endpoints: DiscoveredEndpoint[],
  ): BankExecutionPlan {
    const steps: ExecutionStep[] = endpoints.map((ep, i) => ({
      order: i + 1,
      endpointPath: ep.path,
      method: ep.method,
      description: ep.summary,
      inputMapping: this.inferInputMapping(intent, ep, inventory.bankName),
      outputMapping: this.inferOutputMapping(intent, ep, inventory.bankName),
      dependsOn: i > 0 ? i : undefined,
    }));

    const fieldMappings = this.inferFieldMappings(intent, endpoints, inventory.bankName);
    const securityConfig = this.buildSecurityConfig(inventory);

    return {
      bankId: inventory.bankId,
      bankName: inventory.bankName,
      steps,
      fieldMappings,
      securityConfig,
    };
  }

  private inferInputMapping(
    intent: IntentAnalysis,
    endpoint: DiscoveredEndpoint,
    bankName: string,
  ): Record<string, string> {
    const mapping: Record<string, string> = {};

    for (const inputField of intent.suggestedInputFields) {
      // Check path parameters
      const pathParam = endpoint.parameters.find(p =>
        p.in === 'path' && this.fieldsMatch(inputField.name, p.name)
      );
      if (pathParam) {
        mapping[inputField.name] = pathParam.name;
        continue;
      }

      // Check query parameters
      const queryParam = endpoint.parameters.find(p =>
        p.in === 'query' && this.fieldsMatch(inputField.name, p.name)
      );
      if (queryParam) {
        mapping[inputField.name] = queryParam.name;
        continue;
      }

      // Check request body schema
      if (endpoint.requestBodySchema?.['properties']) {
        const props = endpoint.requestBodySchema['properties'] as Record<string, unknown>;
        for (const prop of Object.keys(props)) {
          if (this.fieldsMatch(inputField.name, prop)) {
            mapping[inputField.name] = prop;
            break;
          }
        }
      }

      // Bank-specific quirk mappings
      if (bankName === 'UrbanCredit') {
        const legacyMap: Record<string, string> = {
          accountId: 'acc_no', customerId: 'cust_ref', balance: 'bal',
        };
        if (legacyMap[inputField.name]) {
          mapping[inputField.name] = legacyMap[inputField.name]!;
        }
      }
    }

    return mapping;
  }

  private inferOutputMapping(
    intent: IntentAnalysis,
    endpoint: DiscoveredEndpoint,
    bankName: string,
  ): Record<string, string> {
    const mapping: Record<string, string> = {};

    if (!endpoint.responseSchema?.['properties']) return mapping;

    const props = endpoint.responseSchema['properties'] as Record<string, unknown>;
    for (const outputField of intent.suggestedOutputFields) {
      for (const prop of Object.keys(props)) {
        if (this.fieldsMatch(outputField.name, prop)) {
          mapping[prop] = outputField.name;
          break;
        }
      }
    }

    // Handle wrapped responses (MediterraneoBank wraps in 'result')
    if (bankName === 'MediterraneoBank' && !Object.keys(mapping).length) {
      mapping['_unwrap'] = 'result';
    }

    return mapping;
  }

  private inferFieldMappings(
    intent: IntentAnalysis,
    endpoints: DiscoveredEndpoint[],
    bankName: string,
  ): FieldMappingRule[] {
    const mappings: FieldMappingRule[] = [];

    // Bank-specific transformations
    if (bankName === 'MediterraneoBank') {
      mappings.push({
        canonicalField: 'amount',
        bankField: 'amountCents',
        direction: 'both',
        transformation: { type: 'multiply', factor: 100 },
      });
    }

    if (bankName === 'UrbanCredit') {
      mappings.push({
        canonicalField: 'amount',
        bankField: 'amount',
        direction: 'both',
        transformation: { type: 'number_format', from: 'decimal', to: 'european' },
      });
      mappings.push({
        canonicalField: 'createdAt',
        bankField: 'created_dt',
        direction: 'output',
        transformation: { type: 'date_format', from: 'DD/MM/YYYY', to: 'ISO' },
      });
    }

    return mappings;
  }

  private buildSecurityConfig(inventory: BankEndpointInventory): SecurityTranslation {
    const scheme = inventory.securitySchemes[0];
    if (!scheme) {
      return { type: 'none', credentials: {} };
    }

    return {
      type: scheme.type,
      credentials: {}, // credentials provided at runtime
      tokenUrl: scheme.details['tokenUrl'] as string | undefined,
      refreshStrategy: 'auto',
    };
  }

  private fieldsMatch(canonical: string, bankField: string): boolean {
    const normalize = (s: string) => s.toLowerCase().replace(/[_-]/g, '');
    return normalize(canonical) === normalize(bankField);
  }

  private inferCategory(desc: string): string {
    const categories: Record<string, string[]> = {
      accounts: ['account', 'balance', 'deposit'],
      payments: ['payment', 'transfer', 'send money', 'pay'],
      cards: ['card', 'block', 'unblock', 'freeze'],
      loans: ['loan', 'mortgage', 'repayment'],
      customer: ['customer', 'profile', 'kyc'],
    };
    for (const [cat, keywords] of Object.entries(categories)) {
      if (keywords.some(kw => desc.includes(kw))) return cat;
    }
    return 'other';
  }

  private buildInputSchema(fields: InputFieldSpec[]): Record<string, unknown> {
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const field of fields) {
      properties[field.name] = { type: field.type, description: field.description };
      if (field.required) required.push(field.name);
    }
    return { type: 'object', properties, required };
  }

  private buildOutputSchema(fields: OutputFieldSpec[]): Record<string, unknown> {
    const properties: Record<string, unknown> = {};
    for (const field of fields) {
      properties[field.name] = { type: field.type, description: field.description };
    }
    return { type: 'object', properties };
  }
}
