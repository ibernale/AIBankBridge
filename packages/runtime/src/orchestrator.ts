import type {
  BankExecutionPlan,
  ExecutionStep,
  SecurityTranslation,
} from '@bankbridge/builder';
import type {
  SecurityAdapter,
  SecurityCredentials,
  TokenResponse,
} from '@bankbridge/security';
import { createSecurityAdapter } from '@bankbridge/security';
import type { SecuritySchemeType } from '@bankbridge/security';
import pino from 'pino';

import { FieldMapper } from './field-mapper.js';
import type { StepResult, ToolExecutionResult } from './types.js';

const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 500;

/** Progress event emitted during streaming tool execution */
export interface StepProgressEvent {
  type: 'step:start' | 'step:complete' | 'step:error' | 'step:retry' | 'execution:complete';
  stepOrder: number;
  totalSteps: number;
  endpointPath: string;
  method: string;
  bankId: string;
  latencyMs?: number;
  statusCode?: number;
  success?: boolean;
  error?: string;
  retryAttempt?: number;
}

export interface ExecuteOptions {
  correlationId?: string;
  onStepProgress?: (event: StepProgressEvent) => void;
}

export class Orchestrator {
  private readonly fieldMapper: FieldMapper;
  private readonly logger: pino.Logger;
  private tokenCache: Map<string, TokenResponse> = new Map();

  constructor(logger?: pino.Logger) {
    this.logger = logger ?? pino({ name: 'orchestrator' });
    this.fieldMapper = new FieldMapper(this.logger);
  }

  /**
   * Execute a bank execution plan with the given inputs and credentials.
   * Runs all steps in order, passing results between steps for multi-step flows.
   */
  async execute(
    plan: BankExecutionPlan,
    inputs: Record<string, unknown>,
    credentials: SecurityCredentials,
    correlationIdOrOpts?: string | ExecuteOptions,
  ): Promise<ToolExecutionResult> {
    const opts = typeof correlationIdOrOpts === 'string'
      ? { correlationId: correlationIdOrOpts }
      : correlationIdOrOpts ?? {};
    const cid = opts.correlationId ?? 'no-cid';
    const onProgress = opts.onStepProgress;
    this.logger.info({ correlationId: cid, bankId: plan.bankId, steps: plan.steps.length }, 'Executing plan');
    const startTime = Date.now();
    const stepResults: StepResult[] = [];
    let accumulatedData: Record<string, unknown> = {};

    // Map canonical inputs to bank-specific fields
    const mappedInputs = this.fieldMapper.mapInput(inputs, plan.fieldMappings);

    this.logger.info(
      { bankId: plan.bankId, stepCount: plan.steps.length },
      'Starting plan execution',
    );

    // Get security adapter and authenticate
    const securityAdapter = this.getSecurityAdapter(plan.securityConfig);
    const authHeaders = await this.getAuthHeaders(
      securityAdapter,
      credentials,
      plan.bankId,
    );

    // Sort steps by order
    const sortedSteps = [...plan.steps].sort((a, b) => a.order - b.order);

    for (const step of sortedSteps) {
      // Check step condition
      if (step.condition && !this.evaluateCondition(step.condition, accumulatedData)) {
        this.logger.info(
          { stepOrder: step.order, condition: step.condition },
          'Skipping step - condition not met',
        );
        continue;
      }

      // Check dependency
      if (step.dependsOn !== undefined) {
        const depResult = stepResults.find((r) => r.stepOrder === step.dependsOn);
        if (depResult && !depResult.success) {
          this.logger.warn(
            { stepOrder: step.order, dependsOn: step.dependsOn },
            'Skipping step - dependency failed',
          );
          stepResults.push({
            stepOrder: step.order,
            endpointPath: step.endpointPath,
            method: step.method,
            statusCode: 0,
            latencyMs: 0,
            success: false,
            error: `Dependency step ${step.dependsOn} failed`,
          });
          continue;
        }
      }

      // Build step input from mapped inputs + accumulated data from previous steps
      const stepInput = this.buildStepInput(step, mappedInputs, accumulatedData);

      // Emit step:start progress event
      onProgress?.({
        type: 'step:start', stepOrder: step.order, totalSteps: sortedSteps.length,
        endpointPath: step.endpointPath, method: step.method, bankId: plan.bankId,
      });

      // Execute step with retries
      const stepResult = await this.executeStepWithRetry(
        step,
        stepInput,
        authHeaders,
        credentials,
        securityAdapter,
        plan.bankId,
        onProgress ? (attempt) => onProgress({
          type: 'step:retry', stepOrder: step.order, totalSteps: sortedSteps.length,
          endpointPath: step.endpointPath, method: step.method, bankId: plan.bankId, retryAttempt: attempt,
        }) : undefined,
      );

      stepResults.push(stepResult.result);

      // Emit step:complete or step:error progress event
      onProgress?.({
        type: stepResult.result.success ? 'step:complete' : 'step:error',
        stepOrder: step.order, totalSteps: sortedSteps.length,
        endpointPath: step.endpointPath, method: step.method, bankId: plan.bankId,
        latencyMs: stepResult.result.latencyMs, statusCode: stepResult.result.statusCode,
        success: stepResult.result.success, error: stepResult.result.error,
      });

      if (stepResult.result.success && stepResult.responseData) {
        // Apply output mappings and accumulate data
        const mappedOutput = this.applyStepOutputMapping(step, stepResult.responseData);
        accumulatedData = { ...accumulatedData, ...mappedOutput };
      } else if (!stepResult.result.success) {
        // Step failed after retries
        this.logger.error(
          { stepOrder: step.order, error: stepResult.result.error },
          'Step failed after retries',
        );
        const totalLatency = Date.now() - startTime;
        return {
          success: false,
          data: accumulatedData,
          bankId: plan.bankId,
          latencyMs: totalLatency,
          steps: stepResults,
        };
      }
    }

    // Map accumulated bank data back to canonical output
    const canonicalOutput = this.fieldMapper.mapOutput(accumulatedData, plan.fieldMappings);

    const totalLatency = Date.now() - startTime;
    this.logger.info(
      { bankId: plan.bankId, latencyMs: totalLatency, success: true },
      'Plan execution completed',
    );

    const result: ToolExecutionResult = {
      success: true,
      data: canonicalOutput,
      bankId: plan.bankId,
      latencyMs: totalLatency,
      steps: stepResults,
    };

    onProgress?.({
      type: 'execution:complete', stepOrder: sortedSteps.length, totalSteps: sortedSteps.length,
      endpointPath: '', method: '', bankId: plan.bankId, latencyMs: totalLatency, success: true,
    });

    return result;
  }

  private async executeStepWithRetry(
    step: ExecutionStep,
    input: Record<string, unknown>,
    authHeaders: Record<string, string>,
    credentials: SecurityCredentials,
    securityAdapter: SecurityAdapter,
    bankId: string,
    onRetry?: (attempt: number) => void,
  ): Promise<{ result: StepResult; responseData?: Record<string, unknown> }> {
    let lastResult: StepResult | undefined;
    let responseData: Record<string, unknown> | undefined;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (attempt > 0) {
        this.logger.info(
          { stepOrder: step.order, attempt },
          'Retrying step',
        );
        onRetry?.(attempt);
        await this.delay(RETRY_DELAY_MS * attempt);

        // Refresh auth headers on retry in case token expired
        const freshHeaders = await this.getAuthHeaders(
          securityAdapter,
          credentials,
          bankId,
        );
        Object.assign(authHeaders, freshHeaders);
      }

      const stepStart = Date.now();

      try {
        const response = await this.makeHttpCall(
          step.endpointPath,
          step.method,
          input,
          authHeaders,
        );

        const stepLatency = Date.now() - stepStart;

        if (response.ok) {
          responseData = (await response.json()) as Record<string, unknown>;
          lastResult = {
            stepOrder: step.order,
            endpointPath: step.endpointPath,
            method: step.method,
            statusCode: response.status,
            latencyMs: stepLatency,
            success: true,
          };
          return { result: lastResult, responseData };
        }

        lastResult = {
          stepOrder: step.order,
          endpointPath: step.endpointPath,
          method: step.method,
          statusCode: response.status,
          latencyMs: stepLatency,
          success: false,
          error: `HTTP ${response.status}: ${response.statusText}`,
        };

        // Only retry on 5xx server errors
        if (response.status < 500) {
          return { result: lastResult };
        }
      } catch (error) {
        const stepLatency = Date.now() - stepStart;
        const errorMessage = error instanceof Error ? error.message : String(error);
        lastResult = {
          stepOrder: step.order,
          endpointPath: step.endpointPath,
          method: step.method,
          statusCode: 0,
          latencyMs: stepLatency,
          success: false,
          error: errorMessage,
        };
      }
    }

    return { result: lastResult! };
  }

  private async makeHttpCall(
    endpointPath: string,
    method: string,
    body: Record<string, unknown>,
    headers: Record<string, string>,
  ): Promise<Response> {
    const requestHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...headers,
    };

    const fetchOptions: RequestInit = {
      method: method.toUpperCase(),
      headers: requestHeaders,
    };

    // Don't send body for GET/HEAD/DELETE
    const methodUpper = method.toUpperCase();
    if (methodUpper !== 'GET' && methodUpper !== 'HEAD' && methodUpper !== 'DELETE') {
      fetchOptions.body = JSON.stringify(body);
    }

    this.logger.debug(
      { endpointPath, method: methodUpper },
      'Making HTTP call',
    );

    return fetch(endpointPath, {
      ...fetchOptions,
      signal: AbortSignal.timeout(30000), // 30s timeout per bank API call
    });
  }

  private getSecurityAdapter(config: SecurityTranslation): SecurityAdapter {
    return createSecurityAdapter(config.type as SecuritySchemeType);
  }

  private async getAuthHeaders(
    adapter: SecurityAdapter,
    credentials: SecurityCredentials,
    bankId: string,
  ): Promise<Record<string, string>> {
    // Check token cache
    const cachedToken = this.tokenCache.get(bankId);
    if (cachedToken && !adapter.isTokenExpired(cachedToken)) {
      return adapter.getHeaders(credentials);
    }

    // Authenticate if needed
    const token = await adapter.authenticate(credentials);
    if (token) {
      this.tokenCache.set(bankId, token);
    }

    return adapter.getHeaders(credentials);
  }

  private buildStepInput(
    step: ExecutionStep,
    mappedInputs: Record<string, unknown>,
    accumulatedData: Record<string, unknown>,
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const [canonicalField, bankField] of Object.entries(step.inputMapping)) {
      // Look for value in mapped inputs first, then accumulated data
      const value = mappedInputs[canonicalField] ?? accumulatedData[canonicalField];
      if (value !== undefined) {
        result[bankField] = value;
      }
    }

    return result;
  }

  private applyStepOutputMapping(
    step: ExecutionStep,
    responseData: Record<string, unknown>,
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const [bankField, canonicalField] of Object.entries(step.outputMapping)) {
      const value = this.getNestedValue(responseData, bankField);
      if (value !== undefined) {
        result[canonicalField] = value;
      }
    }

    // Also include raw response data under step key for downstream access
    result[`_step${step.order}_raw`] = responseData;

    return result;
  }

  /**
   * Safe condition evaluator using structured expressions instead of eval/new Function.
   * SECURITY: Arbitrary code execution via new Function() has been removed.
   *
   * Supported condition formats:
   *   "data.status === 'requires_confirmation'"
   *   "data.paymentId !== undefined"
   *   "data.amount > 0"
   *   "true" / "false"
   */
  private evaluateCondition(
    condition: string,
    data: Record<string, unknown>,
  ): boolean {
    if (!condition || condition === 'true') return true;
    if (condition === 'false') return false;

    // Parse simple conditions: "data.field operator value"
    const match = condition.match(/^data\.(\w+(?:\.\w+)*)\s*(===|!==|>|<|>=|<=)\s*(.+)$/);
    if (!match) {
      this.logger.warn({ condition }, 'Unsupported condition format, defaulting to true');
      return true;
    }

    const [, fieldPath, operator, rawValue] = match;
    if (!fieldPath || !operator || rawValue === undefined) return true;

    const actualValue = this.getNestedValue(data, fieldPath);

    // Parse the expected value (handle strings, numbers, booleans, undefined/null)
    let expectedValue: unknown;
    const trimmed = rawValue.trim();
    if (trimmed === 'undefined') expectedValue = undefined;
    else if (trimmed === 'null') expectedValue = null;
    else if (trimmed === 'true') expectedValue = true;
    else if (trimmed === 'false') expectedValue = false;
    else if (trimmed.startsWith("'") && trimmed.endsWith("'")) expectedValue = trimmed.slice(1, -1);
    else if (trimmed.startsWith('"') && trimmed.endsWith('"')) expectedValue = trimmed.slice(1, -1);
    else if (!isNaN(Number(trimmed))) expectedValue = Number(trimmed);
    else expectedValue = trimmed;

    switch (operator) {
      case '===': return actualValue === expectedValue;
      case '!==': return actualValue !== expectedValue;
      case '>': return Number(actualValue) > Number(expectedValue);
      case '<': return Number(actualValue) < Number(expectedValue);
      case '>=': return Number(actualValue) >= Number(expectedValue);
      case '<=': return Number(actualValue) <= Number(expectedValue);
      default: return true;
    }
  }

  private getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.');
    let current: unknown = obj;
    for (const part of parts) {
      if (current == null || typeof current !== 'object') return undefined;
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
