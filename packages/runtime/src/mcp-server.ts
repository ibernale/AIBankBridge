import Fastify from 'fastify';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import fastifyCors from '@fastify/cors';
import pino from 'pino';
import { v4 as uuidv4 } from 'uuid';
import * as db from './db.js';

import type { BankExecutionPlan } from '@bankbridge/builder';
import type { SecurityCredentials } from '@bankbridge/security';

import { ConnectorRegistry } from './connector-registry.js';
import { Orchestrator } from './orchestrator.js';
import { AgentRegistry } from './agent-registry.js';
import { registerAuthMiddleware, getAuthContext } from './auth-middleware.js';
import * as authService from './auth-service.js';
import * as marketplace from './marketplace-manager.js';
import * as webhooks from './webhook-manager.js';
import { executeBodySchema, registerBodySchema, validateBody } from './validation.js';
import type {
  ConnectorRegistryEntry,
  ToolExecutionRequest,
  ToolExecutionResult,
  EnvironmentConfig,
} from './types.js';
import { sseManager } from './sse-manager.js';
import type { MetricsCollector } from '@bankbridge/monitoring';
import type { SLOTracker } from '@bankbridge/monitoring';

// --- Allowed CORS origins ---
const ALLOWED_ORIGINS = (process.env['CORS_ORIGINS'] ?? 'http://localhost:5180,http://localhost:4000').split(',');

// --- Metrics tracking ---

interface ToolMetrics {
  totalCalls: number;
  successCount: number;
  errorCount: number;
  totalLatencyMs: number;
  lastCallAt: string;
}

// --- Request/Response schemas ---

interface ExecuteBody {
  bankId?: string;
  inputs: Record<string, unknown>;
}

interface RegisterBody {
  entry: ConnectorRegistryEntry;
  plan: BankExecutionPlan;
  credentials: SecurityCredentials;
}

export class MCPServer {
  private readonly app: FastifyInstance;
  private readonly registry: ConnectorRegistry;
  private readonly orchestrator: Orchestrator;
  private readonly agentRegistry: AgentRegistry;
  private readonly logger: pino.Logger;
  private readonly metrics: Map<string, ToolMetrics> = new Map();

  // Observable metrics — injected from server.ts for persistence
  private metricsCollector?: MetricsCollector;
  private sloTracker?: SLOTracker;

  // Store execution plans and credentials per bank connector
  private readonly plans: Map<string, BankExecutionPlan> = new Map(); // key: `${toolName}:${bankId}`
  private readonly credentialStore: Map<string, SecurityCredentials> = new Map(); // key: bankId

  private readonly startTime: number;

  constructor(config?: { logger?: pino.Logger; envConfig?: EnvironmentConfig; metricsCollector?: MetricsCollector; sloTracker?: SLOTracker }) {
    this.logger = config?.logger ?? pino({ name: 'mcp-server' });
    this.metricsCollector = config?.metricsCollector;
    this.sloTracker = config?.sloTracker;

    this.app = Fastify({ logger: false }); // We use our own logger
    this.registry = new ConnectorRegistry(this.logger, db.pool);
    this.orchestrator = new Orchestrator(this.logger);
    this.agentRegistry = new AgentRegistry();
    this.startTime = Date.now();

    // CORS — restrict to known origins (SEC-8)
    void this.app.register(fastifyCors, {
      origin: ALLOWED_ORIGINS,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'X-Tenant-ID', 'X-Correlation-ID'],
      credentials: true,
      maxAge: 86400,
    });

    // HTTP security headers (SEC-9)
    this.app.addHook('onSend', async (_request, reply) => {
      reply.header('X-Frame-Options', 'DENY');
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('X-XSS-Protection', '1; mode=block');
      reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      reply.header('X-Permitted-Cross-Domain-Policies', 'none');
    });

    // API authentication (enabled when BANKBRIDGE_API_KEY env var is set)
    registerAuthMiddleware(this.app);

    this.registerRoutes();
  }

  get fastify(): FastifyInstance {
    return this.app;
  }

  get connectorRegistry(): ConnectorRegistry {
    return this.registry;
  }

  get agents(): AgentRegistry {
    return this.agentRegistry;
  }

  // --- Route registration ---

  private registerRoutes(): void {
    // OpenAPI spec endpoint
    this.app.get('/openapi.json', async (_request: FastifyRequest, reply: FastifyReply) => {
      try {
        const { readFileSync } = await import('node:fs');
        const { fileURLToPath } = await import('node:url');
        const { dirname, join } = await import('node:path');
        const dir = dirname(fileURLToPath(import.meta.url));
        const spec = readFileSync(join(dir, '..', 'openapi.json'), 'utf-8');
        return reply.type('application/json').send(spec);
      } catch {
        return reply.status(404).send({ error: 'OpenAPI spec not found' });
      }
    });

    // List all MCP tools
    this.app.get('/mcp/tools', async (_request: FastifyRequest, reply: FastifyReply) => {
      const tools = this.registry.getAllTools();
      const toolList = tools.map((toolName) => {
        const connectors = this.registry.getConnectors(toolName);
        return {
          toolName,
          banks: connectors.map((c) => ({
            bankId: c.bankId,
            bankName: c.bankName,
            status: c.status,
            version: c.version,
          })),
          bankCount: connectors.length,
        };
      });

      return reply.send({
        tools: toolList,
        totalTools: tools.length,
      });
    });

    // Execute a tool
    this.app.post(
      '/mcp/tools/:toolName/execute',
      { preValidation: validateBody(executeBodySchema) },
      async (
        request: FastifyRequest<{ Params: { toolName: string }; Body: ExecuteBody }>,
        reply: FastifyReply,
      ) => {
        const { toolName } = request.params;
        const { bankId, inputs } = request.body;
        const correlationId = uuidv4();

        this.logger.info({ toolName, bankId, correlationId }, 'Tool execution requested');

        // Find the connector
        let connector: ConnectorRegistryEntry | undefined;
        if (bankId) {
          connector = this.registry.getConnector(toolName, bankId);
          if (!connector) {
            return reply.status(404).send({
              error: `No connector found for tool '${toolName}' with bankId '${bankId}'`,
              correlationId,
            });
          }
        } else {
          connector = this.registry.selectBest(toolName);
          if (!connector) {
            return reply.status(404).send({
              error: `No connectors registered for tool '${toolName}'`,
              correlationId,
            });
          }
        }

        // Check connector status
        if (connector.status !== 'active') {
          return reply.status(503).send({
            error: `Connector for bank '${connector.bankId}' is ${connector.status}`,
            correlationId,
          });
        }

        // Get execution plan and credentials
        const planKey = `${toolName}:${connector.bankId}`;
        const plan = this.plans.get(planKey);
        if (!plan) {
          return reply.status(500).send({
            error: `No execution plan found for ${planKey}`,
            correlationId,
          });
        }

        const credentials = this.credentialStore.get(connector.bankId);
        if (!credentials) {
          return reply.status(500).send({
            error: `No credentials found for bank '${connector.bankId}'`,
            correlationId,
          });
        }

        // Execute
        try {
          const result = await this.orchestrator.execute(plan, inputs, credentials, correlationId);
          this.recordMetrics(toolName, result);

          return reply.send({
            ...result,
            correlationId,
          });
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          this.logger.error({ toolName, bankId: connector.bankId, error: errorMessage, correlationId }, 'Tool execution failed');

          this.recordMetrics(toolName, {
            success: false,
            data: {},
            bankId: connector.bankId,
            latencyMs: 0,
            steps: [],
          });

          return reply.status(500).send({
            error: errorMessage,
            correlationId,
          });
        }
      },
    );

    // Streaming tool execution via SSE (Feature 12)
    this.app.post('/mcp/tools/:toolName/execute/stream', async (request: FastifyRequest, reply: FastifyReply) => {
      const { toolName } = request.params as { toolName: string };
      const body = request.body as ExecuteBody;

      const connectors = this.registry.getConnectors(toolName);
      if (connectors.length === 0) {
        return reply.status(404).send({ error: `No connectors registered for tool: ${toolName}` });
      }

      const selected = body.bankId
        ? connectors.find(c => c.bankId === body.bankId)
        : this.registry.selectBest(toolName);

      if (!selected) {
        return reply.status(404).send({ error: `No healthy connector for ${toolName}` });
      }

      const planKey = `${toolName}:${selected.bankId}`;
      const plan = this.plans.get(planKey);
      const creds = this.credentialStore.get(selected.bankId);

      if (!plan || !creds) {
        return reply.status(500).send({ error: 'Execution plan or credentials not found' });
      }

      // Set SSE headers
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      const writeSSE = (event: string, data: unknown) => {
        reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      try {
        const result = await this.orchestrator.execute(plan, body.inputs, creds, {
          correlationId: request.headers['x-correlation-id'] as string,
          onStepProgress: (event) => {
            writeSSE(event.type, event);
          },
        });

        writeSSE('execution:result', result);
        this.recordMetrics(toolName, result);
      } catch (err) {
        writeSSE('execution:error', { error: err instanceof Error ? err.message : 'Unknown error' });
      } finally {
        reply.raw.end();
      }
    });

    // Health per bank for a tool
    this.app.get(
      '/mcp/tools/:toolName/health',
      async (
        request: FastifyRequest<{ Params: { toolName: string } }>,
        reply: FastifyReply,
      ) => {
        const { toolName } = request.params;
        const connectors = this.registry.getConnectors(toolName);

        if (connectors.length === 0) {
          return reply.status(404).send({
            error: `No connectors found for tool '${toolName}'`,
          });
        }

        const health = connectors.map((c) => ({
          bankId: c.bankId,
          bankName: c.bankName,
          status: c.status,
          health: c.healthStatus,
          metrics: this.metrics.get(toolName),
        }));

        return reply.send({ toolName, connectors: health });
      },
    );

    // Liveness probe — always returns 200 if process is alive
    this.app.get('/health', async (_request: FastifyRequest, reply: FastifyReply) => {
      return reply.send({
        status: 'alive',
        uptime: Date.now() - this.startTime,
        version: process.env['APP_VERSION'] ?? 'dev',
        commit: process.env['GIT_COMMIT'] ?? 'unknown',
        buildTime: process.env['BUILD_TIME'] ?? 'unknown',
        nodeVersion: process.version,
      });
    });

    // Readiness probe — checks DB + Redis connectivity
    this.app.get('/ready', async (_request: FastifyRequest, reply: FastifyReply) => {
      const dbHealthy = await db.checkHealth();
      const status = dbHealthy ? 'ready' : 'not_ready';
      const statusCode = dbHealthy ? 200 : 503;
      return reply.status(statusCode).send({ status, database: dbHealthy });
    });

    // Readiness probe — checks actual service health including connectors
    this.app.get('/mcp/health', async (_request: FastifyRequest, reply: FastifyReply) => {
      const allHealth = this.registry.getHealthStatus();
      const toolCount = this.registry.getAllTools().length;

      let totalConnectors = 0;
      let healthyConnectors = 0;
      for (const entries of Object.values(allHealth)) {
        for (const entry of entries) {
          totalConnectors++;
          if (entry.healthy) healthyConnectors++;
        }
      }

      // Check mock bank reachability (sample check on first registered bank)
      const bankChecks: Array<{ bankId: string; reachable: boolean }> = [];
      for (const [, creds] of this.credentialStore) {
        if (creds.tokenUrl) {
          try {
            const baseUrl = creds.tokenUrl.replace(/\/oauth\/token|\/auth\/token/, '');
            const resp = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(3000) });
            bankChecks.push({ bankId: baseUrl, reachable: resp.ok });
          } catch {
            bankChecks.push({ bankId: creds.tokenUrl, reachable: false });
          }
          if (bankChecks.length >= 3) break; // Sample max 3
        }
      }

      const overallStatus = totalConnectors === 0 ? 'no_connectors'
        : healthyConnectors === 0 ? 'unhealthy'
        : healthyConnectors < totalConnectors ? 'degraded'
        : 'healthy';

      const statusCode = overallStatus === 'unhealthy' ? 503 : 200;

      return reply.status(statusCode).send({
        status: overallStatus,
        uptime: Date.now() - this.startTime,
        tools: toolCount,
        connectors: {
          total: totalConnectors,
          healthy: healthyConnectors,
          unhealthy: totalConnectors - healthyConnectors,
        },
        bankChecks,
        details: allHealth,
      });
    });

    // Register a new connector
    this.app.post(
      '/mcp/connectors/register',
      { preValidation: validateBody(registerBodySchema) },
      async (
        request: FastifyRequest<{ Body: RegisterBody }>,
        reply: FastifyReply,
      ) => {
        const { entry, plan, credentials } = request.body;

        // Validate required fields
        if (!entry.toolName || !entry.bankId) {
          return reply.status(400).send({
            error: 'Missing required fields: toolName, bankId',
          });
        }

        // Register the connector
        this.registry.register(entry);

        // Store execution plan and credentials
        const planKey = `${entry.toolName}:${entry.bankId}`;
        this.plans.set(planKey, plan);
        this.credentialStore.set(entry.bankId, credentials);

        this.logger.info(
          { toolName: entry.toolName, bankId: entry.bankId },
          'Connector registered via API',
        );

        return reply.status(201).send({
          message: 'Connector registered successfully',
          toolName: entry.toolName,
          bankId: entry.bankId,
        });
      },
    );

    // Metrics endpoint
    this.app.get('/mcp/metrics', async (_request: FastifyRequest, reply: FastifyReply) => {
      const metricsObj: Record<string, ToolMetrics> = {};
      for (const [key, value] of this.metrics) {
        metricsObj[key] = value;
      }
      return reply.send({ metrics: metricsObj });
    });

    // Discovery endpoint — discover a bank's API from its OpenAPI spec URL
    this.app.post(
      '/mcp/discover',
      async (
        request: FastifyRequest<{ Body: { bankName: string; apiManagerUrl: string } }>,
        reply: FastifyReply,
      ) => {
        const { bankName, apiManagerUrl } = request.body;

        if (!bankName || !apiManagerUrl) {
          return reply.status(400).send({ error: 'bankName and apiManagerUrl are required' });
        }

        try {
          // Dynamic import to avoid hard dependency on discovery package
          const { DiscoveryAgent } = await import('@bankbridge/discovery');
          const agent = new DiscoveryAgent();
          const inventory = await agent.discover({ bankName, apiManagerUrl });

          return reply.send({
            success: true,
            inventory,
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          this.logger.error({ bankName, apiManagerUrl, error: msg }, 'Discovery failed');
          return reply.status(500).send({ error: `Discovery failed: ${msg}` });
        }
      },
    );

    // List all discovered banks (from registry)
    this.app.get('/mcp/banks', async (_request: FastifyRequest, reply: FastifyReply) => {
      const allTools = this.registry.getAllTools();
      const bankMap = new Map<string, { bankId: string; bankName: string; tools: string[] }>();

      for (const toolName of allTools) {
        for (const connector of this.registry.getConnectors(toolName)) {
          const existing = bankMap.get(connector.bankId);
          if (existing) {
            existing.tools.push(toolName);
          } else {
            bankMap.set(connector.bankId, {
              bankId: connector.bankId,
              bankName: connector.bankName,
              tools: [toolName],
            });
          }
        }
      }

      return reply.send({
        banks: [...bankMap.values()],
        totalBanks: bankMap.size,
      });
    });

    // SSE streaming endpoint (SEC-5: auth is enforced by global auth middleware)
    // Additional channel validation and tenant scoping
    this.app.get('/mcp/events/:channel', async (request, reply) => {
      const { channel } = request.params as { channel: string };
      if (!['discovery', 'builder', 'metrics', 'tasks'].includes(channel)) {
        return reply.status(400).send({ error: 'Invalid channel' });
      }
      const tenantId = (request.headers['x-tenant-id'] as string) ?? 'default';
      this.logger.info({ channel, tenantId }, 'SSE client connected');
      sseManager.addClient(reply, channel);
    });

    // === DB-backed CRUD endpoints (Phase 1 — real persistence) ===

    // Save/update a discovered bank to PostgreSQL
    this.app.post('/api/banks', async (request: FastifyRequest<{ Body: Record<string, unknown> }>, reply: FastifyReply) => {
      const body = request.body;
      try {
        await db.upsertBank({
          id: body['id'] as string,
          name: body['name'] as string,
          baseUrl: body['url'] as string,
          securityType: body['securityType'] as string,
          endpointCount: body['endpointCount'] as number,
          categories: body['categories'] as string[],
          endpoints: body['endpoints'] as unknown[],
        });
        await db.addAuditEvent({
          type: 'bank_discovered',
          entityType: 'bank',
          entityId: body['id'] as string,
          details: { name: body['name'], endpointCount: body['endpointCount'] },
        });
        return reply.status(201).send({ success: true });
      } catch (error) {
        this.logger.error({ error }, 'Failed to save bank');
        return reply.status(500).send({ error: 'Failed to save bank' });
      }
    });

    // List all banks from PostgreSQL
    this.app.get('/api/banks', async (_request: FastifyRequest, reply: FastifyReply) => {
      try {
        const banks = await db.getAllBanks();
        return reply.send({ banks });
      } catch (error) {
        this.logger.error({ error }, 'Failed to list banks');
        return reply.status(500).send({ error: 'Failed to list banks' });
      }
    });

    // Delete a bank
    this.app.delete('/api/banks/:bankId', async (request: FastifyRequest<{ Params: { bankId: string } }>, reply: FastifyReply) => {
      try {
        await db.deleteBank(request.params.bankId);
        return reply.send({ success: true });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to delete bank' });
      }
    });

    // Save a deployed connector to PostgreSQL
    this.app.post('/api/connectors', async (request: FastifyRequest<{ Body: Record<string, unknown> }>, reply: FastifyReply) => {
      const body = request.body;
      try {
        await db.upsertConnector({
          id: body['id'] as string,
          toolName: body['toolName'] as string,
          description: body['description'] as string,
          banks: body['banks'] as string[],
          fieldCount: body['fieldCount'] as number,
          status: body['status'] as string,
          environment: body['environment'] as string,
          version: body['version'] as number,
          deployedAt: body['deployedAt'] as string,
          mappingData: body['mappingData'] as Record<string, unknown>,
          deploymentConfig: body['deploymentConfig'] as Record<string, unknown>,
        });
        return reply.status(201).send({ success: true });
      } catch (error) {
        this.logger.error({ error }, 'Failed to save connector');
        return reply.status(500).send({ error: 'Failed to save connector' });
      }
    });

    // List all connectors from PostgreSQL
    this.app.get('/api/connectors', async (_request: FastifyRequest, reply: FastifyReply) => {
      try {
        const connectors = await db.getAllConnectors();
        return reply.send({ connectors });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to list connectors' });
      }
    });

    // DB health check
    this.app.get('/api/db-health', async (_request: FastifyRequest, reply: FastifyReply) => {
      const healthy = await db.checkHealth();
      return reply.status(healthy ? 200 : 503).send({ database: healthy ? 'connected' : 'disconnected' });
    });

    // === Agent Infrastructure API (Phase 2) ===

    // Register an agent definition
    this.app.post('/api/agents', async (request: FastifyRequest<{ Body: Record<string, unknown> }>, reply: FastifyReply) => {
      const body = request.body;
      try {
        await db.upsertAgentDefinition({
          id: (body['id'] as string) ?? uuidv4(),
          tenantId: (body['tenantId'] as string) ?? 'default',
          agentType: body['agentType'] as string,
          name: body['name'] as string,
          description: body['description'] as string | undefined,
          llmModel: body['llmModel'] as string | undefined,
          confidenceThreshold: body['confidenceThreshold'] as number | undefined,
        });
        return reply.status(201).send({ success: true });
      } catch (error) {
        this.logger.error({ error }, 'Failed to register agent');
        return reply.status(500).send({ error: 'Failed to register agent' });
      }
    });

    // List agents for a tenant
    this.app.get('/api/agents', async (request: FastifyRequest<{ Querystring: { tenantId?: string } }>, reply: FastifyReply) => {
      try {
        const tenantId = (request.query as Record<string, string>)['tenantId'] ?? 'default';
        const agents = await db.getAgentDefinitions(tenantId);
        return reply.send({ agents });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to list agents' });
      }
    });

    // Get agent details
    this.app.get('/api/agents/:agentId', async (request: FastifyRequest<{ Params: { agentId: string } }>, reply: FastifyReply) => {
      try {
        const agent = await db.getAgentDefinition(request.params.agentId);
        if (!agent) return reply.status(404).send({ error: 'Agent not found' });
        return reply.send({ agent });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get agent' });
      }
    });

    // Submit an async task
    this.app.post('/api/tasks', async (request: FastifyRequest<{ Body: Record<string, unknown> }>, reply: FastifyReply) => {
      const body = request.body;
      const taskId = uuidv4();
      const tenantId = (body['tenantId'] as string) ?? 'default';
      const taskType = body['taskType'] as string;
      const input = body['input'] as Record<string, unknown>;

      if (!taskType || !input) {
        return reply.status(400).send({ error: 'taskType and input are required' });
      }

      try {
        await db.createTaskExecution({
          id: taskId,
          tenantId,
          taskType,
          inputData: input,
        });

        // Broadcast task creation via SSE
        sseManager.broadcast('tasks', 'task:created', { taskId, taskType, tenantId });

        return reply.status(201).send({ taskId, status: 'pending' });
      } catch (error) {
        this.logger.error({ error }, 'Failed to create task');
        return reply.status(500).send({ error: 'Failed to create task' });
      }
    });

    // List tasks
    this.app.get('/api/tasks', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const query = request.query as Record<string, string>;
        const tasks = await db.getTaskExecutions(
          query['tenantId'] ?? 'default',
          {
            status: query['status'],
            taskType: query['taskType'],
            limit: query['limit'] ? parseInt(query['limit'], 10) : undefined,
          },
        );
        return reply.send({ tasks });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to list tasks' });
      }
    });

    // Get task details
    this.app.get('/api/tasks/:taskId', async (request: FastifyRequest<{ Params: { taskId: string } }>, reply: FastifyReply) => {
      try {
        const task = await db.getTaskExecution(request.params.taskId);
        if (!task) return reply.status(404).send({ error: 'Task not found' });
        return reply.send({ task });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get task' });
      }
    });

    // Cancel a task (mark as dead-letter)
    this.app.delete('/api/tasks/:taskId', async (request: FastifyRequest<{ Params: { taskId: string } }>, reply: FastifyReply) => {
      try {
        const task = await db.getTaskExecution(request.params.taskId);
        if (!task) return reply.status(404).send({ error: 'Task not found' });
        if (task.status === 'completed' || task.status === 'failed') {
          return reply.status(400).send({ error: 'Cannot cancel a finished task' });
        }
        await db.updateTaskExecution(request.params.taskId, { status: 'dead-letter' });
        return reply.send({ success: true });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to cancel task' });
      }
    });

    // Retry a failed task
    this.app.post('/api/tasks/:taskId/retry', async (request: FastifyRequest<{ Params: { taskId: string } }>, reply: FastifyReply) => {
      try {
        const task = await db.getTaskExecution(request.params.taskId);
        if (!task) return reply.status(404).send({ error: 'Task not found' });
        if (task.status !== 'failed' && task.status !== 'dead-letter') {
          return reply.status(400).send({ error: 'Can only retry failed tasks' });
        }
        await db.updateTaskExecution(request.params.taskId, {
          status: 'pending',
          errorMessage: '',
          progress: 0,
        });
        sseManager.broadcast('tasks', 'task:created', {
          taskId: request.params.taskId,
          taskType: task.task_type,
          tenantId: task.tenant_id,
        });
        return reply.send({ success: true, taskId: request.params.taskId });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to retry task' });
      }
    });

    // LLM usage summary
    this.app.get('/api/llm-usage', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const tenantId = (request.query as Record<string, string>)['tenantId'] ?? 'default';
        const usage = await db.getLLMUsageSummary(tenantId);
        return reply.send({ usage });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get LLM usage' });
      }
    });

    // === Knowledge Base API (Phase 3) ===

    // Index a bank's endpoints into the knowledge base
    this.app.post('/api/knowledge/index', async (request: FastifyRequest<{ Body: Record<string, unknown> }>, reply: FastifyReply) => {
      const body = request.body;
      const tenantId = (body['tenantId'] as string) ?? 'default';
      const bankId = body['bankId'] as string;
      const inventory = body['inventory'] as Record<string, unknown>;

      if (!inventory) {
        return reply.status(400).send({ error: 'inventory is required' });
      }

      try {
        const { IndexingPipeline, KBStore, EmbeddingService } = await import('@bankbridge/knowledge');
        const store = new KBStore();
        const pipeline = new IndexingPipeline(store, new EmbeddingService());
        const result = await pipeline.indexBankInventory(tenantId, inventory as any);
        await store.close();
        return reply.send({ success: true, ...result });
      } catch (error) {
        this.logger.error({ error }, 'Failed to index bank');
        return reply.status(500).send({ error: 'Failed to index bank' });
      }
    });

    // Search the knowledge base
    this.app.get('/api/knowledge/search', async (request: FastifyRequest, reply: FastifyReply) => {
      const query = request.query as Record<string, string>;
      const q = query['q'];
      if (!q) return reply.status(400).send({ error: 'q query parameter is required' });

      try {
        const { KBStore } = await import('@bankbridge/knowledge');
        const store = new KBStore();
        const results = await store.hybridSearch({
          tenantId: query['tenantId'] ?? 'default',
          query: q,
          bankId: query['bankId'],
          topK: query['topK'] ? parseInt(query['topK'], 10) : 10,
        });
        await store.close();
        return reply.send({ results, total: results.length });
      } catch (error) {
        this.logger.error({ error }, 'KB search failed');
        return reply.status(500).send({ error: 'KB search failed' });
      }
    });

    // Knowledge base statistics
    this.app.get('/api/knowledge/stats', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const tenantId = (request.query as Record<string, string>)['tenantId'] ?? 'default';
        const { KBStore } = await import('@bankbridge/knowledge');
        const store = new KBStore();
        const stats = await store.getStats(tenantId);
        await store.close();
        return reply.send({ stats });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get KB stats' });
      }
    });

    // === Observability API (Phase 6) ===

    // Correlation ID hook — adds X-Correlation-ID to every request
    this.app.addHook('onRequest', async (request, reply) => {
      const correlationId = (request.headers['x-correlation-id'] as string) ?? uuidv4();
      (request as any).correlationId = correlationId;
      reply.header('X-Correlation-ID', correlationId);
    });

    // Alert rules CRUD
    this.app.get('/api/alerts/rules', async (_request: FastifyRequest, reply: FastifyReply) => {
      try {
        const rules = await db.getAlertRules();
        return reply.send({ rules });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get alert rules' });
      }
    });

    this.app.post('/api/alerts/rules', async (request: FastifyRequest<{ Body: Record<string, unknown> }>, reply: FastifyReply) => {
      const body = request.body;
      try {
        await db.upsertAlertRule({
          id: (body['id'] as string) ?? uuidv4(),
          name: body['name'] as string,
          mcpToolId: body['mcpToolId'] as string | undefined,
          bankId: body['bankId'] as string | undefined,
          metricName: body['metricName'] as string,
          threshold: body['threshold'] as number,
          comparison: body['comparison'] as string,
          windowMinutes: body['windowMinutes'] as number ?? 5,
          enabled: body['enabled'] as boolean ?? true,
          notificationChannel: body['notificationChannel'] as string | undefined,
        });
        return reply.status(201).send({ success: true });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to save alert rule' });
      }
    });

    this.app.delete('/api/alerts/rules/:ruleId', async (request: FastifyRequest<{ Params: { ruleId: string } }>, reply: FastifyReply) => {
      try {
        const deleted = await db.deleteAlertRule(request.params.ruleId);
        return reply.send({ success: deleted });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to delete alert rule' });
      }
    });

    // Alert history (from audit_log)
    this.app.get('/api/alerts/history', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const limit = parseInt((request.query as Record<string, string>)['limit'] ?? '20', 10);
        const result = await db.query(
          `SELECT * FROM audit_log WHERE event_type = 'alert_triggered' ORDER BY created_at DESC LIMIT $1`,
          [limit],
        );
        return reply.send({ alerts: result.rows });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get alert history' });
      }
    });

    // SLO status — uses real SLOTracker if injected, otherwise returns defaults
    this.app.get('/api/observability/slo', async (_request: FastifyRequest, reply: FastifyReply) => {
      try {
        if (this.sloTracker) {
          const slo = this.sloTracker.getSLO();
          return reply.send({ slo, uptime: Date.now() - this.startTime });
        }
        return reply.send({ slo: { availability: 1, latencyP95Ms: 0, errorBudgetRemaining: 1, totalRequests: 0 }, uptime: Date.now() - this.startTime });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get SLO' });
      }
    });

    // Time-series metrics query
    this.app.get('/api/observability/metrics', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const q = request.query as Record<string, string>;
        const metrics = await db.getMetricsSummary(q['tenantId'] ?? 'default', {
          toolId: q['tool'],
          bankId: q['bank'],
          fromDate: q['from'],
          toDate: q['to'],
          limit: q['limit'] ? parseInt(q['limit'], 10) : undefined,
        });
        return reply.send({ metrics });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get metrics' });
      }
    });

    // =====================================================
    // Tenant Management & Authentication (Feature 10)
    // =====================================================

    // POST /api/tenants — Signup (public, creates tenant + admin user + API key)
    this.app.post('/api/tenants', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const { name, email, password } = request.body as { name: string; email: string; password: string };
        const result = await authService.createTenant(name, email, password);
        return reply.status(201).send({
          tenantId: result.tenantId,
          userId: result.userId,
          apiKey: result.apiKey,
          message: 'Tenant created. Save your API key — it will not be shown again.',
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed to create tenant';
        return reply.status(400).send({ error: msg });
      }
    });

    // POST /api/auth/login — Authenticate with email/password → JWT tokens
    this.app.post('/api/auth/login', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const { email, password } = request.body as { email: string; password: string };
        const result = await authService.authenticateUser(email, password);
        return reply.send({
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
          expiresIn: result.expiresIn,
          user: result.user,
        });
      } catch (error) {
        return reply.status(401).send({ error: 'Invalid email or password' });
      }
    });

    // POST /api/auth/refresh — Refresh access token
    this.app.post('/api/auth/refresh', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const { refreshToken } = request.body as { refreshToken: string };
        const result = await authService.refreshAccessToken(refreshToken);
        return reply.send(result);
      } catch (error) {
        return reply.status(401).send({ error: 'Invalid or expired refresh token' });
      }
    });

    // GET /api/tenants/me — Current tenant profile
    this.app.get('/api/tenants/me', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      try {
        const tenant = await db.query('SELECT id, name, status, settings, plan, max_banks, max_connectors FROM tenants WHERE id = $1', [auth.tenantId]);
        if (tenant.rows.length === 0) return reply.status(404).send({ error: 'Tenant not found' });
        const bankCount = await db.query('SELECT COUNT(*)::int as count FROM banks WHERE tenant_id = $1', [auth.tenantId]);
        const connectorCount = await db.query('SELECT COUNT(*)::int as count FROM mcp_tools WHERE tenant_id = $1', [auth.tenantId]);
        return reply.send({
          tenant: tenant.rows[0],
          usage: {
            banks: (bankCount.rows[0] as { count: number })?.count ?? 0,
            connectors: (connectorCount.rows[0] as { count: number })?.count ?? 0,
          },
          user: auth.userId ? { id: auth.userId, email: auth.email, role: auth.role } : null,
        });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get tenant profile' });
      }
    });

    // PATCH /api/tenants/me — Update tenant settings
    this.app.patch('/api/tenants/me', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      if (auth.role && auth.role !== 'admin') return reply.status(403).send({ error: 'Admin role required' });
      try {
        const { name, settings } = request.body as { name?: string; settings?: Record<string, unknown> };
        const updates: string[] = [];
        const params: unknown[] = [];
        let idx = 1;
        if (name) { updates.push(`name = $${idx++}`); params.push(name); }
        if (settings) { updates.push(`settings = $${idx++}`); params.push(JSON.stringify(settings)); }
        if (updates.length === 0) return reply.status(400).send({ error: 'No fields to update' });
        params.push(auth.tenantId);
        await db.query(`UPDATE tenants SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${idx}`, params);
        return reply.send({ success: true });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to update tenant' });
      }
    });

    // POST /api/tenants/me/api-keys — Generate new API key
    this.app.post('/api/tenants/me/api-keys', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      if (auth.role && auth.role !== 'admin') return reply.status(403).send({ error: 'Admin role required' });
      try {
        const { name, scopes } = request.body as { name?: string; scopes?: string[] };
        const result = await authService.generateTenantApiKey(auth.tenantId, name ?? 'API Key', scopes);
        return reply.status(201).send({
          keyId: result.keyId,
          apiKey: result.apiKey,
          prefix: result.prefix,
          message: 'Save this API key — it will not be shown again.',
        });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to generate API key' });
      }
    });

    // GET /api/tenants/me/api-keys — List API keys (no raw keys, only prefixes)
    this.app.get('/api/tenants/me/api-keys', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      try {
        const keys = await db.query(
          `SELECT id, name, key_prefix, scopes, last_used_at, expires_at, created_at FROM tenant_api_keys WHERE tenant_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`,
          [auth.tenantId],
        );
        return reply.send({ keys: keys.rows });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to list API keys' });
      }
    });

    // DELETE /api/tenants/me/api-keys/:keyId — Revoke API key
    this.app.delete('/api/tenants/me/api-keys/:keyId', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      if (auth.role && auth.role !== 'admin') return reply.status(403).send({ error: 'Admin role required' });
      try {
        const { keyId } = request.params as { keyId: string };
        await db.query('UPDATE tenant_api_keys SET revoked_at = NOW() WHERE id = $1 AND tenant_id = $2', [keyId, auth.tenantId]);
        return reply.send({ success: true });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to revoke API key' });
      }
    });

    // GET /api/tenants/me/usage — Usage summary
    this.app.get('/api/tenants/me/usage', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      try {
        const llmUsage = await db.getLLMUsageSummary(auth.tenantId);
        const bankCount = await db.query('SELECT COUNT(*)::int as count FROM banks WHERE tenant_id = $1', [auth.tenantId]);
        const connectorCount = await db.query('SELECT COUNT(*)::int as count FROM mcp_tools WHERE tenant_id = $1', [auth.tenantId]);
        const taskCount = await db.query('SELECT COUNT(*)::int as count FROM task_executions WHERE tenant_id = $1', [auth.tenantId]);
        return reply.send({
          banks: (bankCount.rows[0] as { count: number })?.count ?? 0,
          connectors: (connectorCount.rows[0] as { count: number })?.count ?? 0,
          tasks: (taskCount.rows[0] as { count: number })?.count ?? 0,
          llm: llmUsage,
        });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get usage' });
      }
    });

    // =====================================================
    // Connector Marketplace (Feature 11)
    // =====================================================

    // GET /api/marketplace — Browse public connectors
    this.app.get('/api/marketplace', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const q = request.query as Record<string, string>;
        const result = await marketplace.listMarketplaceConnectors({
          category: q['category'],
          search: q['search'],
          sortBy: (q['sort'] as 'rating' | 'downloads' | 'newest') ?? 'rating',
          limit: q['limit'] ? parseInt(q['limit'], 10) : 20,
          offset: q['offset'] ? parseInt(q['offset'], 10) : 0,
        });
        return reply.send(result);
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to list marketplace connectors' });
      }
    });

    // GET /api/marketplace/:id — Connector details
    this.app.get('/api/marketplace/:id', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const { id } = request.params as { id: string };
        const connector = await marketplace.getMarketplaceConnector(id);
        if (!connector) return reply.status(404).send({ error: 'Connector not found' });
        return reply.send({ connector });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get connector' });
      }
    });

    // POST /api/marketplace — Publish connector (requires auth)
    this.app.post('/api/marketplace', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      try {
        const body = request.body as { name: string; description: string; category: string; specData: Record<string, unknown>; readme?: string; bankCoverage?: string[]; tags?: string[] };
        const connector = await marketplace.publishConnector(auth.tenantId, body);
        return reply.status(201).send({ connector });
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed to publish';
        return reply.status(400).send({ error: msg });
      }
    });

    // POST /api/marketplace/:id/install — Install connector to tenant
    this.app.post('/api/marketplace/:id/install', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      try {
        const { id } = request.params as { id: string };
        await marketplace.installConnector(auth.tenantId, id);
        return reply.send({ success: true, message: 'Connector installed' });
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed to install';
        return reply.status(400).send({ error: msg });
      }
    });

    // POST /api/marketplace/:id/rate — Rate connector
    this.app.post('/api/marketplace/:id/rate', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      try {
        const { id } = request.params as { id: string };
        const { score, review } = request.body as { score: number; review?: string };
        await marketplace.rateConnector(auth.tenantId, id, score, review);
        return reply.send({ success: true });
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed to rate';
        return reply.status(400).send({ error: msg });
      }
    });

    // =====================================================
    // SDK Generation (Feature 17)
    // =====================================================

    this.app.get('/api/marketplace/:id/sdk', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const { id } = request.params as { id: string };
        const connector = await marketplace.getMarketplaceConnector(id);
        if (!connector) return reply.status(404).send({ error: 'Connector not found' });

        const { generateSDK } = await import('@bankbridge/builder/src/sdk-generator.js');
        const sdk = generateSDK({
          name: connector.name,
          description: connector.description,
          inputSchema: (connector.specData['inputSchema'] as Record<string, unknown>) ?? {},
          outputSchema: (connector.specData['outputSchema'] as Record<string, unknown>) ?? {},
          supportedBanks: connector.bankCoverage.map(b => ({ bankId: b.toLowerCase().replace(/\s+/g, '-'), bankName: b })),
        });

        reply.header('Content-Type', 'text/typescript');
        reply.header('Content-Disposition', `attachment; filename="${connector.name}-sdk.ts"`);
        return reply.send(sdk);
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to generate SDK' });
      }
    });

    // =====================================================
    // Webhook Notifications (Feature 16)
    // =====================================================

    // POST /api/tenants/me/webhooks — Register webhook
    this.app.post('/api/tenants/me/webhooks', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      try {
        const body = request.body as { url: string; events?: string[]; description?: string };
        const webhook = await webhooks.registerWebhook(auth.tenantId, body);
        return reply.status(201).send({ webhook: { ...webhook, secret: webhook.secret }, message: 'Save the webhook secret — it is used to verify signatures.' });
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed to register webhook';
        return reply.status(400).send({ error: msg });
      }
    });

    // GET /api/tenants/me/webhooks — List webhooks
    this.app.get('/api/tenants/me/webhooks', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      try {
        const list = await webhooks.listWebhooks(auth.tenantId);
        // Mask secrets for listing
        return reply.send({ webhooks: list.map(w => ({ ...w, secret: w.secret.slice(0, 8) + '...' })) });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to list webhooks' });
      }
    });

    // DELETE /api/tenants/me/webhooks/:id — Delete webhook
    this.app.delete('/api/tenants/me/webhooks/:id', async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = getAuthContext(request);
      if (!auth) return reply.status(401).send({ error: 'Not authenticated' });
      try {
        const { id } = request.params as { id: string };
        const deleted = await webhooks.deleteWebhook(auth.tenantId, id);
        return deleted ? reply.send({ success: true }) : reply.status(404).send({ error: 'Webhook not found' });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to delete webhook' });
      }
    });

    // =====================================================
    // Admin Console API
    // =====================================================

    // GET /admin/platform/metrics — CPU, memory, uptime + request throughput
    this.app.get('/admin/platform/metrics', async (_request: FastifyRequest, reply: FastifyReply) => {
      try {
        const mem = process.memoryUsage();
        const uptime = process.uptime();
        const throughput = await db.query<{ total: number; success: number; errors: number }>(
          `SELECT
            COALESCE(SUM(request_count),0)::int AS total,
            COALESCE(SUM(success_count),0)::int AS success,
            COALESCE(SUM(error_count),0)::int AS errors
           FROM metrics WHERE timestamp > NOW() - INTERVAL '1 hour'`,
          [],
        );
        const row = throughput.rows[0] ?? { total: 0, success: 0, errors: 0 };
        return reply.send({
          uptime: Math.floor(uptime),
          memory: {
            heapUsed: mem.heapUsed,
            heapTotal: mem.heapTotal,
            rss: mem.rss,
            external: mem.external,
          },
          throughput: {
            requestsLastHour: row.total,
            successLastHour: row.success,
            errorsLastHour: row.errors,
            successRate: row.total > 0 ? Math.round((row.success / row.total) * 100) : 100,
          },
          nodeVersion: process.version,
          pid: process.pid,
        });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get platform metrics' });
      }
    });

    // GET /admin/platform/pipelines — Pipeline stats from task_executions + llm_usage
    this.app.get('/admin/platform/pipelines', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const q = request.query as Record<string, string>;
        const limit = Math.min(parseInt(q['limit'] ?? '50', 10), 200);
        const tasks = await db.query(
          `SELECT
            te.id, te.agent_id, te.status, te.started_at, te.completed_at,
            te.error_message,
            EXTRACT(EPOCH FROM (te.completed_at - te.started_at))::int AS duration_sec,
            COALESCE(lu.llm_calls, 0) AS llm_calls,
            COALESCE(lu.total_cost_usd, 0) AS cost_usd
           FROM task_executions te
           LEFT JOIN (
             SELECT task_id, COUNT(*)::int AS llm_calls, SUM(cost_usd) AS total_cost_usd
             FROM llm_usage GROUP BY task_id
           ) lu ON lu.task_id = te.id
           ORDER BY te.started_at DESC LIMIT $1`,
          [limit],
        );
        const summary = await db.query<{ total: number; running: number; success: number; failed: number; avg_cost: number }>(
          `SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'running')::int AS running,
            COUNT(*) FILTER (WHERE status = 'completed')::int AS success,
            COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
            AVG(lu.total_cost_usd) AS avg_cost
           FROM task_executions te
           LEFT JOIN (SELECT task_id, SUM(cost_usd) AS total_cost_usd FROM llm_usage GROUP BY task_id) lu ON lu.task_id = te.id
           WHERE te.started_at > NOW() - INTERVAL '24 hours'`,
          [],
        );
        return reply.send({ pipelines: tasks.rows, summary: summary.rows[0] ?? {} });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get pipeline stats' });
      }
    });

    // GET /admin/platform/logs — Audit log with filters
    this.app.get('/admin/platform/logs', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const q = request.query as Record<string, string>;
        const conditions: string[] = [];
        const params: unknown[] = [];
        let idx = 1;

        if (q['level']) { conditions.push(`event_type ILIKE $${idx++}`); params.push(`%${q['level']}%`); }
        if (q['search']) { conditions.push(`(event_type ILIKE $${idx} OR entity_id ILIKE $${idx} OR details::text ILIKE $${idx})`); params.push(`%${q['search']}%`); idx++; }
        if (q['from']) { conditions.push(`created_at >= $${idx++}`); params.push(q['from']); }
        if (q['to']) { conditions.push(`created_at <= $${idx++}`); params.push(q['to']); }

        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const limit = Math.min(parseInt(q['limit'] ?? '100', 10), 500);
        params.push(limit);

        const result = await db.query(
          `SELECT id, event_type, entity_type, entity_id, environment, actor, details, created_at
           FROM audit_log ${where} ORDER BY created_at DESC LIMIT $${idx}`,
          params,
        );
        return reply.send({ logs: result.rows, total: result.rowCount });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get logs' });
      }
    });

    // GET /admin/ai/evaluation — LLM usage + cost breakdown by model/agent
    this.app.get('/admin/ai/evaluation', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const q = request.query as Record<string, string>;
        const days = Math.min(parseInt(q['days'] ?? '7', 10), 90);

        const byModel = await db.query(
          `SELECT
            model,
            COUNT(*)::int AS calls,
            SUM(input_tokens)::int AS input_tokens,
            SUM(output_tokens)::int AS output_tokens,
            SUM(cost_usd)::numeric(10,4) AS total_cost_usd,
            AVG(latency_ms)::int AS avg_latency_ms
           FROM llm_usage
           WHERE created_at > NOW() - ($1 || ' days')::interval
           GROUP BY model ORDER BY total_cost_usd DESC`,
          [days],
        );

        const byAgent = await db.query(
          `SELECT
            COALESCE(lu.agent_id, 'unknown') AS agent_id,
            COUNT(*)::int AS calls,
            SUM(lu.cost_usd)::numeric(10,4) AS total_cost_usd,
            AVG(lu.latency_ms)::int AS avg_latency_ms
           FROM llm_usage lu
           WHERE lu.created_at > NOW() - ($1 || ' days')::interval
           GROUP BY lu.agent_id ORDER BY total_cost_usd DESC`,
          [days],
        );

        const totals = await db.query<{ calls: number; cost: number; avg_latency: number }>(
          `SELECT COUNT(*)::int AS calls, SUM(cost_usd)::numeric(10,4) AS cost, AVG(latency_ms)::int AS avg_latency
           FROM llm_usage WHERE created_at > NOW() - ($1 || ' days')::interval`,
          [days],
        );

        return reply.send({
          byModel: byModel.rows,
          byAgent: byAgent.rows,
          totals: totals.rows[0] ?? { calls: 0, cost: 0, avg_latency: 0 },
          days,
        });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get evaluation data' });
      }
    });

    // GET /admin/config/env — Non-sensitive env vars
    this.app.get('/admin/config/env', async (_request: FastifyRequest, reply: FastifyReply) => {
      const SAFE_KEYS = [
        'NODE_ENV', 'LOG_LEVEL', 'PORT', 'OTEL_SERVICE_NAME',
        'OTEL_EXPORTER_OTLP_ENDPOINT', 'REDIS_URL', 'GRAFANA_URL',
        'VITE_REQUIRE_AUTH', 'npm_package_version',
      ];
      const SECRET_PATTERNS = /key|secret|password|token|credential|auth|cert|private/i;

      const vars: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (!v) continue;
        if (SAFE_KEYS.includes(k)) {
          vars[k] = v;
        } else if (!SECRET_PATTERNS.test(k)) {
          vars[k] = v.length > 80 ? v.slice(0, 80) + '…' : v;
        }
      }
      return reply.send({ env: vars });
    });

    // GET /admin/config/system — Runtime system info
    this.app.get('/admin/config/system', async (_request: FastifyRequest, reply: FastifyReply) => {
      try {
        const migrationResult = await db.query(
          `SELECT version, name, applied_at FROM schema_migrations ORDER BY version DESC LIMIT 10`,
          [],
        );
        const tableCount = await db.query<{ count: number }>(
          `SELECT COUNT(*)::int as count FROM information_schema.tables WHERE table_schema = 'public'`,
          [],
        );
        return reply.send({
          version: process.env['npm_package_version'] ?? '0.0.0',
          nodeVersion: process.version,
          platform: process.platform,
          arch: process.arch,
          uptime: Math.floor(process.uptime()),
          environment: process.env['NODE_ENV'] ?? 'development',
          database: {
            migrations: migrationResult.rows,
            tableCount: tableCount.rows[0]?.count ?? 0,
          },
          features: {
            redis: !!process.env['REDIS_URL'],
            otel: !!process.env['OTEL_EXPORTER_OTLP_ENDPOINT'],
            auth: !!process.env['JWT_SECRET'],
            grafana: !!process.env['GRAFANA_URL'],
          },
        });
      } catch (error) {
        return reply.status(500).send({ error: 'Failed to get system info' });
      }
    });
  }

  // --- Programmatic registration (for use in code, not just API) ---

  registerConnector(
    entry: ConnectorRegistryEntry,
    plan: BankExecutionPlan,
    credentials: SecurityCredentials,
  ): void {
    this.registry.register(entry);
    const planKey = `${entry.toolName}:${entry.bankId}`;
    this.plans.set(planKey, plan);
    this.credentialStore.set(entry.bankId, credentials);
  }

  // --- Metrics ---

  private recordMetrics(toolName: string, result: ToolExecutionResult): void {
    const existing = this.metrics.get(toolName) ?? {
      totalCalls: 0,
      successCount: 0,
      errorCount: 0,
      totalLatencyMs: 0,
      lastCallAt: '',
    };

    existing.totalCalls++;
    if (result.success) {
      existing.successCount++;
    } else {
      existing.errorCount++;
    }
    existing.totalLatencyMs += result.latencyMs;
    existing.lastCallAt = new Date().toISOString();

    this.metrics.set(toolName, existing);
  }

  // --- Server lifecycle ---

  async start(port: number): Promise<string> {
    // Restore connector registrations persisted from the previous run
    await this.registry.hydrate();
    const address = await this.app.listen({ port, host: '0.0.0.0' });
    this.logger.info({ address, port }, 'MCP Server started');
    return address;
  }

  async stop(): Promise<void> {
    await this.app.close();
    this.logger.info('MCP Server stopped');
  }
}
