import { Queue, Worker } from 'bullmq';
import type { Job, ConnectionOptions } from 'bullmq';
import pino from 'pino';
import type { AgentContext, AgentProgress, AgentResult, TaskType, KnowledgeBase, GuardrailCheck } from '@bankbridge/builder';
import { getLLMClient } from '@bankbridge/builder';
import { sseManager } from './sse-manager.js';
import { AgentRegistry } from './agent-registry.js';
import * as db from './db.js';

const logger = pino({
  name: 'task-queue',
  level: process.env['LOG_LEVEL'] ?? 'info',
});

// --- Types ---

interface TaskPayload {
  taskId: string;
  tenantId: string;
  taskType: TaskType;
  input: Record<string, unknown>;
}

const TASK_TYPE_TO_AGENT: Record<TaskType, string> = {
  'discover-bank': 'discovery',
  'build-connector': 'builder',
  'deploy-connector': 'builder', // uses builder agent for now
};

// --- TaskQueue ---

export class TaskQueue {
  private readonly redisConfig: ConnectionOptions;
  private readonly queue: Queue<TaskPayload>;
  private readonly worker: Worker<TaskPayload>;
  private readonly agentRegistry: AgentRegistry;
  private readonly knowledgeBase?: KnowledgeBase;
  private readonly guardrails?: GuardrailCheck;

  constructor(agentRegistry: AgentRegistry, knowledgeBase?: KnowledgeBase, guardrails?: GuardrailCheck) {
    this.agentRegistry = agentRegistry;
    this.knowledgeBase = knowledgeBase;
    this.guardrails = guardrails;

    const redisHost = process.env['REDIS_HOST'] ?? 'localhost';
    const redisPort = parseInt(process.env['REDIS_PORT'] ?? '6379', 10);

    this.redisConfig = {
      host: redisHost,
      port: redisPort,
      maxRetriesPerRequest: null, // Required by BullMQ
      enableReadyCheck: false,
      lazyConnect: true,
    };

    this.queue = new Queue<TaskPayload>('bankbridge-tasks', {
      connection: this.redisConfig,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 50 },
      },
    });

    this.worker = new Worker<TaskPayload>('bankbridge-tasks', this.processJob.bind(this), {
      connection: this.redisConfig,
      concurrency: 3,
    });

    this.worker.on('completed', (job: Job<TaskPayload>) => {
      logger.info({ taskId: job.data.taskId, taskType: job.data.taskType }, 'Task completed');
    });

    this.worker.on('failed', (job: Job<TaskPayload> | undefined, err: Error) => {
      logger.error({ taskId: job?.data.taskId, error: err.message }, 'Task failed');
    });

    logger.info({ redisHost, redisPort }, 'Task queue initialized');
  }

  /**
   * Enqueue a new task.
   */
  async enqueue(payload: TaskPayload): Promise<string> {
    const job = await this.queue.add(payload.taskType, payload, {
      jobId: payload.taskId,
    });
    logger.info({ taskId: payload.taskId, jobId: job.id }, 'Task enqueued');
    return job.id!;
  }

  /**
   * Process a job from the queue.
   */
  private async processJob(job: Job<TaskPayload>): Promise<void> {
    const { taskId, tenantId, taskType, input } = job.data;

    logger.info({ taskId, taskType, tenantId }, 'Processing task');

    // Update task status to active
    try {
      await db.updateTaskExecution(taskId, { status: 'active', attempts: job.attemptsMade + 1 });
    } catch {
      // DB may not be available
    }

    // Get the appropriate agent
    const agentType = TASK_TYPE_TO_AGENT[taskType];
    if (!agentType) {
      const msg = `Unknown task type: ${taskType}`;
      sseManager.broadcast('tasks', 'task:failed', { taskId, error: msg });
      throw new Error(msg);
    }

    const agent = this.agentRegistry.getAgent(tenantId, agentType as 'discovery' | 'intent' | 'builder');
    if (!agent) {
      const msg = `No agent registered for type '${agentType}' in tenant '${tenantId}'`;
      sseManager.broadcast('tasks', 'task:failed', { taskId, error: msg });
      throw new Error(msg);
    }

    // Create agent context with SSE-wired progress
    const context: AgentContext = {
      tenantId,
      taskId,
      llmClient: getLLMClient(),
      knowledgeBase: this.knowledgeBase,
      guardrails: this.guardrails,
      onProgress: (progress: AgentProgress) => {
        sseManager.broadcast('tasks', 'task:progress', {
          taskId,
          phase: progress.phase,
          message: progress.message,
          progress: progress.progress,
          data: progress.data,
        });

        // Update DB progress
        db.updateTaskExecution(taskId, { progress: progress.progress }).catch(() => {});

        // Update BullMQ job progress
        job.updateProgress(progress.progress).catch(() => {});
      },
    };

    try {
      const result: AgentResult = await agent.execute(input, context);

      // Record execution
      await this.agentRegistry.recordExecution(tenantId, taskId, agent.type, result);

      // Broadcast completion
      sseManager.broadcast('tasks', 'task:completed', {
        taskId,
        success: result.success,
        confidence: result.confidence,
        durationMs: result.durationMs,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);

      try {
        await db.updateTaskExecution(taskId, {
          status: 'failed',
          errorMessage: msg,
        });
      } catch {
        // DB error
      }

      sseManager.broadcast('tasks', 'task:failed', { taskId, error: msg });
      throw error; // Re-throw for BullMQ retry logic
    }
  }

  /**
   * Test Redis connectivity. BullMQ manages its own connections via the config.
   */
  async connect(): Promise<boolean> {
    try {
      // BullMQ creates connections lazily; test by pinging via the queue client
      const client = await this.queue.client;
      await client.ping();
      logger.info('Connected to Redis');
      return true;
    } catch (err) {
      logger.warn({ err }, 'Failed to connect to Redis — task queue will not be available');
      return false;
    }
  }

  /**
   * Gracefully shut down the queue and worker.
   */
  async shutdown(): Promise<void> {
    logger.info('Shutting down task queue...');
    await this.worker.close();
    await this.queue.close();
    logger.info('Task queue shut down');
  }
}
