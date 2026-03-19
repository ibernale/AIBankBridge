import pino from 'pino';
import { MCPServer } from './mcp-server.js';
import { TaskQueue } from './task-queue.js';
import { IntentAgent, DiscoveryAgentLLM, BuilderAgent } from '@bankbridge/builder';
import { GuardrailPipeline, RateLimiter, RedisRateLimiter } from '@bankbridge/security';
import { MetricsCollector, SLOTracker, initTracing, shutdownTracing } from '@bankbridge/monitoring';
import * as db from './db.js';

const isProduction = process.env['NODE_ENV'] === 'production';

const logger = pino({
  name: 'bankbridge-runtime',
  level: process.env['LOG_LEVEL'] ?? (isProduction ? 'info' : 'debug'),
  // Use JSON in production for Cloud Logging, pino-pretty for development
  ...(isProduction ? {} : {
    transport: {
      target: 'pino-pretty',
      options: { colorize: true },
    },
  }),
});

const port = parseInt(process.env['PORT'] ?? '4000', 10);

async function main(): Promise<void> {
  // Initialize OpenTelemetry tracing (must be first — instruments HTTP/pg before they load)
  initTracing('bankbridge-runtime');

  // Initialize observability — metrics collector + SLO tracker
  const metricsCollector = new MetricsCollector(logger);
  const sloTracker = new SLOTracker();

  const server = new MCPServer({ logger, metricsCollector, sloTracker });

  // Register default agents for the 'default' tenant
  const agentRegistry = server.agents;
  await agentRegistry.registerAgent('default', new DiscoveryAgentLLM(), 'LLM-enhanced bank API discovery');
  await agentRegistry.registerAgent('default', new IntentAgent(), 'Intent analysis from natural language');
  await agentRegistry.registerAgent('default', new BuilderAgent(), 'LLM-powered connector builder');
  logger.info('Default agents registered');

  // Initialize Guardrails & Rate Limiter
  // Use Redis-backed rate limiter when REDIS_URL is available for cross-instance
  // coordination. Falls back to in-memory RateLimiter transparently.
  const guardrails = new GuardrailPipeline();
  const redisLimiter = new RedisRateLimiter();
  const redisConnected = await redisLimiter.connect();
  const rateLimiter: RateLimiter | RedisRateLimiter = redisConnected ? redisLimiter : new RateLimiter();
  logger.info({ backend: redisConnected ? 'redis' : 'in-memory' }, 'Rate limiter initialized');

  // Attach rate limiter to Fastify
  server.fastify.addHook('onRequest', async (request, reply) => {
    // Skip health/public endpoints
    if (request.url === '/health' || request.url === '/mcp/health') return;
    const tenantId = (request.headers['x-tenant-id'] as string) ?? 'default';
    const result = rateLimiter.check(tenantId, request.url);
    if (!result.allowed) {
      reply.header('Retry-After', '60');
      reply.header('X-RateLimit-Limit', String(result.limit));
      reply.header('X-RateLimit-Remaining', '0');
      return reply.status(429).send({ error: 'Rate limit exceeded', retryAfter: 60 });
    }
    reply.header('X-RateLimit-Limit', String(result.limit));
    reply.header('X-RateLimit-Remaining', String(result.remaining));
  });

  // Initialize Knowledge Base (optional — requires pgvector in PostgreSQL)
  let knowledgeBase: import('@bankbridge/builder').KnowledgeBase | undefined;
  try {
    const { KBStore, RAGContextBuilder, EmbeddingService } = await import('@bankbridge/knowledge');
    const store = new KBStore();
    knowledgeBase = new RAGContextBuilder(store, new EmbeddingService());
    logger.info('Knowledge Base initialized');
  } catch (err) {
    logger.warn({ err }, 'Knowledge Base not available — agents will run without RAG context');
  }

  // Initialize task queue (connects to Redis)
  let taskQueue: TaskQueue | null = null;
  try {
    taskQueue = new TaskQueue(agentRegistry, knowledgeBase, guardrails);
    const connected = await taskQueue.connect();
    if (connected) {
      logger.info('Task queue connected to Redis');
    } else {
      logger.warn('Task queue not available — async tasks will be queued in DB only');
      taskQueue = null;
    }
  } catch (err) {
    logger.warn({ err }, 'Redis not available — running without task queue');
    taskQueue = null;
  }

  // Periodic metrics flush to PostgreSQL (every 60 seconds)
  const metricsFlushInterval = setInterval(async () => {
    try {
      const inserted = await metricsCollector.flushToDb(db.insertMetrics);
      if (inserted > 0) {
        logger.debug({ inserted }, 'Metrics flushed to DB');
      }
    } catch (err) {
      logger.warn({ err }, 'Metrics flush failed — will retry next cycle');
    }
  }, 60_000);

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutdown signal received');
    clearInterval(metricsFlushInterval);
    // Final flush before shutdown
    try {
      await metricsCollector.flushToDb(db.insertMetrics);
    } catch { /* best effort */ }
    if (taskQueue) {
      await taskQueue.shutdown();
    }
    if (redisConnected) {
      await (rateLimiter as RedisRateLimiter).disconnect();
    }
    await shutdownTracing();
    await server.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  try {
    const address = await server.start(port);
    logger.info({ address }, 'BankBridge MCP Runtime is running');
    logger.info('Available endpoints:');
    logger.info('  GET  /mcp/tools                    - List all MCP tools');
    logger.info('  POST /mcp/tools/:toolName/execute  - Execute a tool');
    logger.info('  GET  /mcp/tools/:toolName/health   - Tool health per bank');
    logger.info('  GET  /mcp/health                   - Overall server health');
    logger.info('  POST /mcp/connectors/register      - Register a connector');
    logger.info('  GET  /mcp/metrics                  - View metrics');
    logger.info('  --- Phase 2: Agent Infrastructure ---');
    logger.info('  POST /api/agents                   - Register agent');
    logger.info('  GET  /api/agents                   - List agents');
    logger.info('  POST /api/tasks                    - Submit async task');
    logger.info('  GET  /api/tasks                    - List tasks');
    logger.info('  GET  /api/llm-usage                - LLM cost tracking');
    logger.info('  GET  /mcp/events/tasks             - SSE task stream');
    logger.info('  --- Phase 3: Knowledge Base ---');
    logger.info('  POST /api/knowledge/index           - Index bank endpoints');
    logger.info('  GET  /api/knowledge/search          - Search knowledge base');
    logger.info('  GET  /api/knowledge/stats           - KB statistics');
  } catch (error) {
    logger.fatal({ error }, 'Failed to start server');
    process.exit(1);
  }
}

main().catch((error) => {
  logger.fatal({ error }, 'Unhandled error');
  process.exit(1);
});
