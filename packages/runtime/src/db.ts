import pg from 'pg';
import pino from 'pino';

const logger = pino({ name: 'db', level: process.env['LOG_LEVEL'] ?? 'info' });

if (!process.env['DATABASE_URL']) {
  logger.warn('DATABASE_URL not set — database operations will fail. See .env.example for configuration.');
}

// Exported so other modules (e.g. ConnectorRegistry) can obtain a client
// directly for RLS-scoped operations without going through the query helpers.
export const pool = new pg.Pool({
  connectionString: process.env['DATABASE_URL'],
  max: 20,
  idleTimeoutMillis: 30000,
});

pool.on('error', (err) => {
  logger.error({ err }, 'Unexpected pool error');
});

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<pg.QueryResult<T>> {
  const start = Date.now();
  const result = await pool.query<T>(text, params);
  logger.debug({ query: text.slice(0, 80), rows: result.rowCount, ms: Date.now() - start }, 'DB query');
  return result;
}

/**
 * Execute a query within a tenant-scoped context.
 * Sets `app.current_tenant_id` on the connection for Row-Level Security (RLS).
 * All tenant-scoped queries SHOULD use this function to enforce RLS.
 */
export async function tenantQuery<T extends pg.QueryResultRow = pg.QueryResultRow>(
  tenantId: string,
  text: string,
  params?: unknown[],
): Promise<pg.QueryResult<T>> {
  const client = await pool.connect();
  try {
    // Set tenant context for RLS policies
    await client.query('SET app.current_tenant_id = $1', [tenantId]);
    const start = Date.now();
    const result = await client.query<T>(text, params);
    logger.debug({ tenantId, query: text.slice(0, 80), rows: result.rowCount, ms: Date.now() - start }, 'Tenant DB query');
    return result;
  } finally {
    // Reset tenant context before returning connection to pool
    await client.query('RESET app.current_tenant_id').catch(() => {});
    client.release();
  }
}

// --- Banks ---

export interface DBBank {
  id: string;
  name: string;
  base_url: string;
  security_type: string;
  security_config: Record<string, unknown>;
  status: string;
  discovered_at: string;
}

export async function upsertBank(bank: {
  id: string;
  name: string;
  baseUrl: string;
  securityType: string;
  endpointCount: number;
  categories: string[];
  endpoints: unknown[];
}): Promise<void> {
  await query(
    `INSERT INTO banks (id, name, base_url, security_type, security_config, status, discovered_at)
     VALUES ($1, $2, $3, $4, $5, 'active', NOW())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       base_url = EXCLUDED.base_url,
       security_type = EXCLUDED.security_type,
       security_config = EXCLUDED.security_config,
       updated_at = NOW()`,
    [bank.id, bank.name, bank.baseUrl, bank.securityType, JSON.stringify({
      endpointCount: bank.endpointCount,
      categories: bank.categories,
      endpoints: bank.endpoints,
    })],
  );
}

export async function getAllBanks(): Promise<DBBank[]> {
  const result = await query<DBBank>('SELECT * FROM banks WHERE status = $1 ORDER BY name', ['active']);
  return result.rows;
}

export async function deleteBank(id: string): Promise<void> {
  await query('DELETE FROM banks WHERE id = $1', [id]);
}

// --- Connectors ---

export interface DBConnector {
  id: string;
  tool_name: string;
  description: string;
  banks: string[];
  field_count: number;
  status: string;
  environment: string;
  version: number;
  deployed_at: string;
  mapping_data: Record<string, unknown>;
  deployment_config: Record<string, unknown>;
}

export async function upsertConnector(conn: {
  id: string;
  toolName: string;
  description: string;
  banks: string[];
  fieldCount: number;
  status: string;
  environment: string;
  version: number;
  deployedAt: string;
  mappingData: Record<string, unknown>;
  deploymentConfig: Record<string, unknown>;
}): Promise<void> {
  // Store in mcp_tools + connectors tables
  // First ensure the mcp_tool exists
  await query(
    `INSERT INTO mcp_tools (id, name, description, input_schema, version, status)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (name) DO UPDATE SET
       description = EXCLUDED.description,
       version = EXCLUDED.version,
       updated_at = NOW()`,
    [conn.id, conn.toolName, conn.description, JSON.stringify(conn.mappingData), conn.version, conn.status],
  );

  // Store connector detail in audit_log for now (connectors table needs bank_id FK)
  await query(
    `INSERT INTO audit_log (event_type, entity_type, entity_id, environment, details)
     VALUES ('connector_deployed', 'connector', $1, $2, $3)`,
    [conn.id, conn.environment, JSON.stringify({
      toolName: conn.toolName,
      banks: conn.banks,
      fieldCount: conn.fieldCount,
      status: conn.status,
      version: conn.version,
      deployedAt: conn.deployedAt,
      deploymentConfig: conn.deploymentConfig,
    })],
  );
}

export async function getAllConnectors(): Promise<DBConnector[]> {
  const result = await query(
    `SELECT id, name as tool_name, description, input_schema as mapping_data, version, status
     FROM mcp_tools ORDER BY name`,
  );
  return result.rows as unknown as DBConnector[];
}

// --- Audit Log ---

export async function addAuditEvent(event: {
  type: string;
  entityType: string;
  entityId: string;
  environment?: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  await query(
    `INSERT INTO audit_log (event_type, entity_type, entity_id, environment, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [event.type, event.entityType, event.entityId, event.environment ?? 'dev', JSON.stringify(event.details ?? {})],
  );
}

// --- Agent Definitions ---

export interface DBAgentDefinition {
  id: string;
  tenant_id: string;
  agent_type: string;
  name: string;
  description: string | null;
  config: Record<string, unknown>;
  llm_model: string;
  confidence_threshold: number;
  status: string;
  created_at: string;
  updated_at: string;
}

export async function upsertAgentDefinition(agent: {
  id: string;
  tenantId: string;
  agentType: string;
  name: string;
  description?: string;
  config?: Record<string, unknown>;
  llmModel?: string;
  confidenceThreshold?: number;
}): Promise<void> {
  await query(
    `INSERT INTO agent_definitions (id, tenant_id, agent_type, name, description, config, llm_model, confidence_threshold)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (tenant_id, agent_type, name) DO UPDATE SET
       description = EXCLUDED.description,
       config = EXCLUDED.config,
       llm_model = EXCLUDED.llm_model,
       confidence_threshold = EXCLUDED.confidence_threshold,
       updated_at = NOW()`,
    [
      agent.id, agent.tenantId, agent.agentType, agent.name,
      agent.description ?? null,
      JSON.stringify(agent.config ?? {}),
      agent.llmModel ?? 'claude-sonnet-4-20250514',
      agent.confidenceThreshold ?? 0.7,
    ],
  );
}

export async function getAgentDefinitions(tenantId: string = 'default'): Promise<DBAgentDefinition[]> {
  const result = await query<DBAgentDefinition>(
    'SELECT * FROM agent_definitions WHERE tenant_id = $1 AND status = $2 ORDER BY agent_type, name',
    [tenantId, 'active'],
  );
  return result.rows;
}

export async function getAgentDefinition(id: string): Promise<DBAgentDefinition | null> {
  const result = await query<DBAgentDefinition>(
    'SELECT * FROM agent_definitions WHERE id = $1',
    [id],
  );
  return result.rows[0] ?? null;
}

// --- Task Executions ---

export interface DBTaskExecution {
  id: string;
  tenant_id: string;
  agent_id: string | null;
  task_type: string;
  status: string;
  input_data: Record<string, unknown>;
  output_data: Record<string, unknown> | null;
  error_message: string | null;
  progress: number;
  attempts: number;
  max_attempts: number;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export async function createTaskExecution(task: {
  id: string;
  tenantId: string;
  agentId?: string;
  taskType: string;
  inputData: Record<string, unknown>;
  maxAttempts?: number;
}): Promise<void> {
  await query(
    `INSERT INTO task_executions (id, tenant_id, agent_id, task_type, input_data, max_attempts)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [task.id, task.tenantId, task.agentId ?? null, task.taskType, JSON.stringify(task.inputData), task.maxAttempts ?? 3],
  );
}

export async function updateTaskExecution(id: string, update: {
  status?: string;
  outputData?: Record<string, unknown>;
  errorMessage?: string;
  progress?: number;
  attempts?: number;
}): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (update.status !== undefined) {
    sets.push(`status = $${idx++}`);
    params.push(update.status);
    if (update.status === 'active') {
      sets.push(`started_at = COALESCE(started_at, NOW())`);
    } else if (update.status === 'completed' || update.status === 'failed') {
      sets.push(`completed_at = NOW()`);
    }
  }
  if (update.outputData !== undefined) {
    sets.push(`output_data = $${idx++}`);
    params.push(JSON.stringify(update.outputData));
  }
  if (update.errorMessage !== undefined) {
    sets.push(`error_message = $${idx++}`);
    params.push(update.errorMessage);
  }
  if (update.progress !== undefined) {
    sets.push(`progress = $${idx++}`);
    params.push(update.progress);
  }
  if (update.attempts !== undefined) {
    sets.push(`attempts = $${idx++}`);
    params.push(update.attempts);
  }

  if (sets.length === 0) return;

  params.push(id);
  await query(
    `UPDATE task_executions SET ${sets.join(', ')} WHERE id = $${idx}`,
    params,
  );
}

export async function getTaskExecutions(tenantId: string = 'default', filters?: {
  status?: string;
  taskType?: string;
  limit?: number;
}): Promise<DBTaskExecution[]> {
  const conditions = ['tenant_id = $1'];
  const params: unknown[] = [tenantId];
  let idx = 2;

  if (filters?.status) {
    conditions.push(`status = $${idx++}`);
    params.push(filters.status);
  }
  if (filters?.taskType) {
    conditions.push(`task_type = $${idx++}`);
    params.push(filters.taskType);
  }

  const limit = filters?.limit ?? 50;
  const result = await query<DBTaskExecution>(
    `SELECT * FROM task_executions WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT ${limit}`,
    params,
  );
  return result.rows;
}

export async function getTaskExecution(id: string): Promise<DBTaskExecution | null> {
  const result = await query<DBTaskExecution>(
    'SELECT * FROM task_executions WHERE id = $1',
    [id],
  );
  return result.rows[0] ?? null;
}

// --- LLM Usage ---

export async function recordLLMUsage(usage: {
  tenantId: string;
  agentId?: string;
  taskId?: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
}): Promise<void> {
  await query(
    `INSERT INTO llm_usage (tenant_id, agent_id, task_id, model, input_tokens, output_tokens, cost_usd, latency_ms)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      usage.tenantId, usage.agentId ?? null, usage.taskId ?? null,
      usage.model, usage.inputTokens, usage.outputTokens, usage.costUsd, usage.latencyMs,
    ],
  );
}

export async function getLLMUsageSummary(tenantId: string = 'default'): Promise<{
  totalCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  byModel: Record<string, { calls: number; costUsd: number }>;
}> {
  const result = await query(
    `SELECT model, COUNT(*)::int as calls, SUM(input_tokens)::int as input_tokens,
            SUM(output_tokens)::int as output_tokens, SUM(cost_usd)::real as cost_usd
     FROM llm_usage WHERE tenant_id = $1
     GROUP BY model`,
    [tenantId],
  );

  const byModel: Record<string, { calls: number; costUsd: number }> = {};
  let totalCalls = 0, totalInputTokens = 0, totalOutputTokens = 0, totalCostUsd = 0;

  for (const row of result.rows as Array<{ model: string; calls: number; input_tokens: number; output_tokens: number; cost_usd: number }>) {
    byModel[row.model] = { calls: row.calls, costUsd: row.cost_usd };
    totalCalls += row.calls;
    totalInputTokens += row.input_tokens;
    totalOutputTokens += row.output_tokens;
    totalCostUsd += row.cost_usd;
  }

  return { totalCalls, totalInputTokens, totalOutputTokens, totalCostUsd, byModel };
}

// --- Connector Patterns (Learning Agent persistence) ---

export interface DBConnectorPattern {
  id: string;
  tenant_id: string;
  pattern_type: string;
  source_context: Record<string, unknown>;
  pattern_data: Record<string, unknown>;
  confidence: number;
  usage_count: number;
  last_used_at: string | null;
  created_at: string;
}

export async function upsertConnectorPattern(pattern: {
  id: string;
  tenantId: string;
  patternType: string;
  sourceContext: Record<string, unknown>;
  patternData: Record<string, unknown>;
  confidence: number;
  usageCount: number;
}): Promise<void> {
  await query(
    `INSERT INTO connector_patterns (id, tenant_id, pattern_type, source_context, pattern_data, confidence, usage_count, last_used_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (id) DO UPDATE SET
       pattern_data = EXCLUDED.pattern_data,
       confidence = EXCLUDED.confidence,
       usage_count = EXCLUDED.usage_count,
       last_used_at = NOW()`,
    [pattern.id, pattern.tenantId, pattern.patternType,
     JSON.stringify(pattern.sourceContext), JSON.stringify(pattern.patternData),
     pattern.confidence, pattern.usageCount],
  );
}

export async function getConnectorPatterns(tenantId: string, patternType?: string): Promise<DBConnectorPattern[]> {
  const conditions = ['tenant_id = $1'];
  const params: unknown[] = [tenantId];

  if (patternType) {
    conditions.push('pattern_type = $2');
    params.push(patternType);
  }

  const result = await query<DBConnectorPattern>(
    `SELECT * FROM connector_patterns WHERE ${conditions.join(' AND ')} ORDER BY confidence DESC`,
    params,
  );
  return result.rows;
}

// --- Metrics Persistence ---

export async function insertMetrics(batch: Array<{
  mcpToolId: string;
  bankId: string;
  environment: string;
  requestCount: number;
  successCount: number;
  errorCount: number;
  latencyP50: number;
  latencyP95: number;
  latencyP99: number;
  tokenRefreshCount: number;
  securityFailureCount: number;
  fieldMappingErrorCount: number;
  tenantId?: string;
}>): Promise<number> {
  let inserted = 0;
  for (const m of batch) {
    await query(
      `INSERT INTO metrics (mcp_tool_id, bank_id, environment, request_count, success_count, error_count,
       latency_p50, latency_p95, latency_p99, token_refresh_count, security_failure_count, field_mapping_error_count, tenant_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [m.mcpToolId, m.bankId, m.environment, m.requestCount, m.successCount, m.errorCount,
       m.latencyP50, m.latencyP95, m.latencyP99, m.tokenRefreshCount, m.securityFailureCount,
       m.fieldMappingErrorCount, m.tenantId ?? 'default'],
    );
    inserted++;
  }
  return inserted;
}

export async function getMetricsSummary(tenantId: string = 'default', filters?: {
  toolId?: string;
  bankId?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
}): Promise<Array<Record<string, unknown>>> {
  const conditions = ['tenant_id = $1'];
  const params: unknown[] = [tenantId];
  let idx = 2;

  if (filters?.toolId) {
    conditions.push(`mcp_tool_id = $${idx++}`);
    params.push(filters.toolId);
  }
  if (filters?.bankId) {
    conditions.push(`bank_id = $${idx++}`);
    params.push(filters.bankId);
  }
  if (filters?.fromDate) {
    conditions.push(`timestamp >= $${idx++}`);
    params.push(filters.fromDate);
  }
  if (filters?.toDate) {
    conditions.push(`timestamp <= $${idx++}`);
    params.push(filters.toDate);
  }

  const limit = filters?.limit ?? 100;
  const result = await query(
    `SELECT * FROM metrics WHERE ${conditions.join(' AND ')} ORDER BY timestamp DESC LIMIT ${limit}`,
    params,
  );
  return result.rows as Array<Record<string, unknown>>;
}

// --- Alert Rules Persistence ---

export interface DBAlertRule {
  id: string;
  name: string;
  mcp_tool_id: string | null;
  bank_id: string | null;
  metric_name: string;
  threshold: number;
  comparison: string;
  window_minutes: number;
  enabled: boolean;
  notification_channel: string;
  created_at: string;
}

export async function getAlertRules(): Promise<DBAlertRule[]> {
  const result = await query<DBAlertRule>('SELECT * FROM alert_rules ORDER BY name');
  return result.rows;
}

export async function upsertAlertRule(rule: {
  id: string;
  name: string;
  mcpToolId?: string;
  bankId?: string;
  metricName: string;
  threshold: number;
  comparison: string;
  windowMinutes: number;
  enabled: boolean;
  notificationChannel?: string;
}): Promise<void> {
  await query(
    `INSERT INTO alert_rules (id, name, mcp_tool_id, bank_id, metric_name, threshold, comparison, window_minutes, enabled, notification_channel)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       mcp_tool_id = EXCLUDED.mcp_tool_id,
       bank_id = EXCLUDED.bank_id,
       metric_name = EXCLUDED.metric_name,
       threshold = EXCLUDED.threshold,
       comparison = EXCLUDED.comparison,
       window_minutes = EXCLUDED.window_minutes,
       enabled = EXCLUDED.enabled,
       notification_channel = EXCLUDED.notification_channel`,
    [rule.id, rule.name, rule.mcpToolId ?? null, rule.bankId ?? null,
     rule.metricName, rule.threshold, rule.comparison, rule.windowMinutes,
     rule.enabled, rule.notificationChannel ?? 'default'],
  );
}

export async function deleteAlertRule(id: string): Promise<boolean> {
  const result = await query('DELETE FROM alert_rules WHERE id = $1', [id]);
  return (result.rowCount ?? 0) > 0;
}

// --- Health check ---

export async function checkHealth(): Promise<boolean> {
  try {
    await query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

export async function close(): Promise<void> {
  await pool.end();
}
