import pino from 'pino';
import type { ZodSchema, ZodError } from 'zod';

const logger = pino({
  name: 'llm-client',
  level: process.env['LOG_LEVEL'] ?? 'info',
});

// Cost per 1K tokens (approximate, as of 2025)
const MODEL_COSTS: Record<string, { input: number; output: number }> = {
  'claude-sonnet-4-20250514': { input: 0.003, output: 0.015 },
  'claude-haiku-4-5-20251001': { input: 0.0008, output: 0.004 },
};

export interface LLMCallOptions {
  model?: string;
  maxTokens?: number;
  temperature?: number;
  systemPrompt?: string;
  stream?: boolean;
  onToken?: (token: string) => void;
}

export interface LLMCallResult {
  content: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  costUsd: number;
  cached: boolean;
}

export interface LLMUsageStats {
  totalCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  totalLatencyMs: number;
  callsByModel: Record<string, number>;
}

/**
 * Claude API client with retry, streaming, cost tracking, and structured output parsing.
 *
 * Uses the @anthropic-ai/sdk package. Falls back to rule-based behavior
 * if ANTHROPIC_API_KEY is not set.
 */
export class LLMClient {
  private anthropic: import('@anthropic-ai/sdk').default | null = null;
  private readonly stats: LLMUsageStats = {
    totalCalls: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalCostUsd: 0,
    totalLatencyMs: 0,
    callsByModel: {},
  };
  private readonly maxCostPerSession: number;
  private initialized = false;

  constructor(maxCostPerSessionUsd: number = 5.0) {
    this.maxCostPerSession = maxCostPerSessionUsd;
  }

  /**
   * Lazy initialization — only creates the Anthropic client when first used.
   * Returns false if API key is not available.
   */
  private async ensureInitialized(): Promise<boolean> {
    if (this.initialized) return this.anthropic !== null;

    this.initialized = true;
    const apiKey = process.env['ANTHROPIC_API_KEY'];
    if (!apiKey) {
      logger.info('ANTHROPIC_API_KEY not set — LLM calls will use rule-based fallback');
      return false;
    }

    try {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      this.anthropic = new Anthropic({ apiKey });
      logger.info('Anthropic client initialized');
      return true;
    } catch (err) {
      logger.error({ err }, 'Failed to initialize Anthropic SDK');
      return false;
    }
  }

  /**
   * Check if LLM is available (API key set and SDK loaded).
   */
  async isAvailable(): Promise<boolean> {
    return this.ensureInitialized();
  }

  /**
   * Make an LLM call with retry and cost tracking.
   * Returns null if LLM is not available (caller should use rule-based fallback).
   */
  async call(
    userMessage: string,
    options: LLMCallOptions = {},
  ): Promise<LLMCallResult | null> {
    const available = await this.ensureInitialized();
    if (!available || !this.anthropic) return null;

    // Cost guard
    if (this.stats.totalCostUsd >= this.maxCostPerSession) {
      logger.warn({ currentCost: this.stats.totalCostUsd, limit: this.maxCostPerSession },
        'Session cost limit reached, refusing LLM call');
      return null;
    }

    const model = options.model ?? 'claude-sonnet-4-20250514';
    const maxTokens = options.maxTokens ?? 4096;
    const maxRetries = 3;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const start = Date.now();
      try {
        const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [
          { role: 'user', content: userMessage },
        ];

        if (options.stream && options.onToken) {
          // Streaming mode
          const stream = this.anthropic.messages.stream({
            model,
            max_tokens: maxTokens,
            temperature: options.temperature ?? 0,
            system: options.systemPrompt,
            messages,
          });

          let fullContent = '';
          let inputTokens = 0;
          let outputTokens = 0;

          stream.on('text', (text) => {
            fullContent += text;
            options.onToken!(text);
          });

          const finalMessage = await stream.finalMessage();
          inputTokens = finalMessage.usage.input_tokens;
          outputTokens = finalMessage.usage.output_tokens;

          const latencyMs = Date.now() - start;
          const costUsd = this.computeCost(model, inputTokens, outputTokens);
          this.recordUsage(model, inputTokens, outputTokens, latencyMs, costUsd);

          return {
            content: fullContent,
            model,
            inputTokens,
            outputTokens,
            latencyMs,
            costUsd,
            cached: false,
          };
        } else {
          // Non-streaming mode
          const response = await this.anthropic.messages.create({
            model,
            max_tokens: maxTokens,
            temperature: options.temperature ?? 0,
            system: options.systemPrompt,
            messages,
          });

          const content = response.content
            .filter(block => block.type === 'text')
            .map(block => (block as { type: 'text'; text: string }).text)
            .join('');

          const latencyMs = Date.now() - start;
          const inputTokens = response.usage.input_tokens;
          const outputTokens = response.usage.output_tokens;
          const costUsd = this.computeCost(model, inputTokens, outputTokens);
          this.recordUsage(model, inputTokens, outputTokens, latencyMs, costUsd);

          return {
            content,
            model,
            inputTokens,
            outputTokens,
            latencyMs,
            costUsd,
            cached: false,
          };
        }
      } catch (err) {
        const error = err as Error & { status?: number };
        const isRetryable = error.status === 429 || error.status === 500 || error.status === 529;

        if (isRetryable && attempt < maxRetries) {
          const delay = Math.pow(2, attempt) * 1000; // exponential backoff: 2s, 4s
          logger.warn({ attempt, delay, error: error.message }, 'LLM call failed, retrying');
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }

        logger.error({ attempt, error: error.message }, 'LLM call failed permanently');
        throw error;
      }
    }

    return null; // Should not reach here
  }

  /**
   * Make a call and parse the response as JSON.
   * Wraps the prompt with instructions to return valid JSON.
   */
  async callJSON<T>(
    userMessage: string,
    options: LLMCallOptions = {},
  ): Promise<T | null> {
    const jsonPrompt = `${userMessage}

<output_format>
Respond ONLY with valid JSON. No markdown, no code fences, no explanation.
</output_format>`;

    const systemWithJson = options.systemPrompt
      ? `${options.systemPrompt}\n\nIMPORTANT: Your response must be valid JSON only.`
      : 'You are a helpful assistant. Respond only with valid JSON.';

    const result = await this.call(jsonPrompt, {
      ...options,
      systemPrompt: systemWithJson,
      stream: false, // JSON parsing needs the full response
    });

    if (!result) return null;

    // Try to extract JSON from the response
    let jsonStr = result.content.trim();

    // Strip markdown code fences if present
    if (jsonStr.startsWith('```')) {
      jsonStr = jsonStr.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
    }

    try {
      return JSON.parse(jsonStr) as T;
    } catch {
      logger.error({ content: jsonStr.slice(0, 200) }, 'Failed to parse LLM response as JSON');
      return null;
    }
  }

  /**
   * Make a call, parse as JSON, and validate against a Zod schema.
   * Returns null if LLM is unavailable, JSON parse fails, or schema validation fails.
   * This is the preferred method for all LLM calls that expect structured output.
   */
  async callJSONValidated<T>(
    userMessage: string,
    schema: ZodSchema<T>,
    options: LLMCallOptions = {},
  ): Promise<T | null> {
    const raw = await this.callJSON<unknown>(userMessage, options);
    if (raw === null) return null;

    const result = schema.safeParse(raw);
    if (!result.success) {
      logger.error(
        { errors: result.error.issues.map(i => ({ path: i.path.join('.'), message: i.message })), raw: JSON.stringify(raw).slice(0, 300) },
        'LLM output failed schema validation',
      );
      return null;
    }

    return result.data;
  }

  /**
   * Quick categorization call using Haiku (cheap and fast).
   */
  async categorize(text: string, categories: string[]): Promise<string | null> {
    const result = await this.callJSON<{ category: string }>(
      `Categorize the following text into exactly one of these categories: ${categories.join(', ')}

Text: "${text}"

Respond with: {"category": "<chosen_category>"}`,
      {
        model: 'claude-haiku-4-5-20251001',
        maxTokens: 100,
        temperature: 0,
      },
    );

    return result?.category ?? null;
  }

  private computeCost(model: string, inputTokens: number, outputTokens: number): number {
    const costs = MODEL_COSTS[model] ?? MODEL_COSTS['claude-sonnet-4-20250514']!;
    return (inputTokens / 1000) * costs.input + (outputTokens / 1000) * costs.output;
  }

  private recordUsage(
    model: string,
    inputTokens: number,
    outputTokens: number,
    latencyMs: number,
    costUsd: number,
  ): void {
    this.stats.totalCalls++;
    this.stats.totalInputTokens += inputTokens;
    this.stats.totalOutputTokens += outputTokens;
    this.stats.totalLatencyMs += latencyMs;
    this.stats.totalCostUsd += costUsd;
    this.stats.callsByModel[model] = (this.stats.callsByModel[model] ?? 0) + 1;

    logger.info({
      model,
      inputTokens,
      outputTokens,
      latencyMs,
      costUsd: costUsd.toFixed(4),
      sessionCost: this.stats.totalCostUsd.toFixed(4),
    }, 'LLM call completed');
  }

  getStats(): LLMUsageStats {
    return { ...this.stats };
  }
}

/** Singleton instance */
let _client: LLMClient | null = null;

export function getLLMClient(): LLMClient {
  if (!_client) {
    _client = new LLMClient();
  }
  return _client;
}
