/**
 * Creates GraphQL resolvers that map fields to MCP tool execution.
 * Each resolver calls the orchestrator to execute the appropriate bank API.
 */

export interface ToolExecutor {
  execute(toolName: string, bankId: string, inputs: Record<string, unknown>): Promise<{ success: boolean; data: Record<string, unknown> }>;
}

export interface BankInfo {
  bankId: string;
  bankName: string;
}

interface OpenApiOperation {
  operationId?: string;
  summary?: string;
  parameters?: Array<{ name: string; in: string }>;
  requestBody?: Record<string, unknown>;
}

/**
 * Build GraphQL resolvers from bank OpenAPI specs.
 * Each resolver calls the executor to run the MCP tool against the specified bank.
 */
export function buildResolvers(
  banks: BankInfo[],
  specs: Array<{ bankId: string; spec: Record<string, unknown> }>,
  executor: ToolExecutor,
): Record<string, Record<string, unknown>> {
  const queryResolvers: Record<string, unknown> = {};
  const mutationResolvers: Record<string, unknown> = {};

  // banks query
  queryResolvers['banks'] = () => banks;

  for (const { bankId, spec } of specs) {
    const paths = (spec['paths'] ?? {}) as Record<string, Record<string, OpenApiOperation>>;

    for (const [path, methods] of Object.entries(paths)) {
      for (const [method, operation] of Object.entries(methods)) {
        if (method.startsWith('x-') || method === 'parameters') continue;

        const fieldName = operation.operationId ?? generateFieldName(method, path);

        // Map the tool name from the operation's tags or path
        const toolName = inferToolName(operation, path);

        const resolver = async (_parent: unknown, args: Record<string, unknown>) => {
          const targetBankId = (args['bankId'] as string) ?? bankId;
          const inputs = { ...args };
          delete inputs['bankId'];
          delete inputs['input'];

          // Merge input object if present
          if (args['input']) {
            Object.assign(inputs, args['input'] as Record<string, unknown>);
          }

          try {
            const result = await executor.execute(toolName, targetBankId, inputs);
            return result.data;
          } catch (err) {
            throw new Error(`Failed to execute ${toolName} on ${targetBankId}: ${err instanceof Error ? err.message : 'unknown error'}`);
          }
        };

        if (method === 'get') {
          // Only register once (first bank wins, bankId arg allows overriding)
          if (!queryResolvers[fieldName]) {
            queryResolvers[fieldName] = resolver;
          }
        } else {
          if (!mutationResolvers[fieldName]) {
            mutationResolvers[fieldName] = resolver;
          }
        }
      }
    }
  }

  const resolvers: Record<string, Record<string, unknown>> = {
    Query: queryResolvers,
  };

  if (Object.keys(mutationResolvers).length > 0) {
    resolvers['Mutation'] = mutationResolvers;
  }

  return resolvers;
}

function generateFieldName(method: string, path: string): string {
  const parts = path.split('/').filter(Boolean).map(p => p.replace(/[{}]/g, ''));
  const prefix = method === 'get' ? (parts.length === 1 ? 'list' : 'get') : method;
  return prefix + parts.map(p => p[0]!.toUpperCase() + p.slice(1)).join('');
}

function inferToolName(operation: OpenApiOperation, path: string): string {
  // Prefer operationId as tool name
  if (operation.operationId) return operation.operationId;

  // Derive from path: /api/v1/accounts → list_accounts
  const segments = path.split('/').filter(s => s && !s.startsWith('{') && !['api', 'v1', 'v2'].includes(s));
  return segments.join('_');
}
