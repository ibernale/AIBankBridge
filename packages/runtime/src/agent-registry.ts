import pino from 'pino';
import { v4 as uuidv4 } from 'uuid';
import type { Agent, AgentType, AgentResult } from '@bankbridge/builder';
import * as db from './db.js';

const logger = pino({
  name: 'agent-registry',
  level: process.env['LOG_LEVEL'] ?? 'info',
});

/**
 * Manages agent instances per tenant, persists definitions to PostgreSQL,
 * and records execution history.
 */
export class AgentRegistry {
  // In-memory agent instances keyed by `${tenantId}:${agentType}`
  private readonly agents: Map<string, Agent> = new Map();

  /**
   * Register an agent instance and persist its definition to DB.
   */
  async registerAgent(tenantId: string, agent: Agent, description?: string): Promise<string> {
    const key = `${tenantId}:${agent.type}`;
    this.agents.set(key, agent);

    const id = uuidv4();
    try {
      await db.upsertAgentDefinition({
        id,
        tenantId,
        agentType: agent.type,
        name: agent.name,
        description,
      });
      logger.info({ tenantId, agentType: agent.type, name: agent.name }, 'Agent registered');
    } catch (err) {
      // DB might not be available; agent still works in-memory
      logger.warn({ err }, 'Failed to persist agent definition to DB');
    }

    return id;
  }

  /**
   * Get an agent instance by tenant and type.
   */
  getAgent(tenantId: string, agentType: AgentType): Agent | undefined {
    return this.agents.get(`${tenantId}:${agentType}`);
  }

  /**
   * List all agents for a tenant (from DB if available, else in-memory).
   */
  async listAgents(tenantId: string): Promise<db.DBAgentDefinition[]> {
    try {
      return await db.getAgentDefinitions(tenantId);
    } catch {
      // Fallback: return info from in-memory agents
      const results: db.DBAgentDefinition[] = [];
      for (const [key, agent] of this.agents.entries()) {
        if (key.startsWith(`${tenantId}:`)) {
          results.push({
            id: key,
            tenant_id: tenantId,
            agent_type: agent.type,
            name: agent.name,
            description: null,
            config: {},
            llm_model: 'claude-sonnet-4-20250514',
            confidence_threshold: 0.7,
            status: 'active',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
      }
      return results;
    }
  }

  /**
   * Record a completed task execution.
   */
  async recordExecution(
    tenantId: string,
    taskId: string,
    agentType: AgentType,
    result: AgentResult,
  ): Promise<void> {
    try {
      await db.updateTaskExecution(taskId, {
        status: result.success ? 'completed' : 'failed',
        outputData: result.data as Record<string, unknown>,
        progress: 100,
      });

      // Record LLM usage if any
      if (result.llmUsage.calls > 0) {
        await db.recordLLMUsage({
          tenantId,
          taskId,
          model: 'claude-sonnet-4-20250514', // default model
          inputTokens: result.llmUsage.inputTokens,
          outputTokens: result.llmUsage.outputTokens,
          costUsd: result.llmUsage.costUsd,
          latencyMs: result.durationMs,
        });
      }

      logger.info(
        { taskId, agentType, success: result.success, confidence: result.confidence, durationMs: result.durationMs },
        'Task execution recorded',
      );
    } catch (err) {
      logger.error({ err, taskId }, 'Failed to record task execution');
    }
  }
}
