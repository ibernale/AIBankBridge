/**
 * Generate a TypeScript SDK from an MCPToolSpec.
 * Produces a self-contained .ts file with typed functions for each tool.
 */

export interface SDKToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  supportedBanks: Array<{ bankId: string; bankName: string }>;
}

/**
 * Generate TypeScript SDK source code from a tool specification.
 */
export function generateSDK(spec: SDKToolSpec, baseUrl: string = 'http://localhost:4000'): string {
  const typeName = pascalCase(spec.name);
  const inputType = generateTypeFromSchema(spec.inputSchema, `${typeName}Input`);
  const outputType = generateTypeFromSchema(spec.outputSchema, `${typeName}Output`);

  return `/**
 * BankBridge SDK — ${spec.name}
 * ${spec.description}
 *
 * Generated automatically. Do not edit manually.
 * Supported banks: ${spec.supportedBanks.map(b => b.bankName).join(', ')}
 */

const BASE_URL = '${baseUrl}';

// --- Types ---

${inputType}

${outputType}

export interface ExecutionResult<T> {
  success: boolean;
  data: T;
  bankId: string;
  latencyMs: number;
  steps: Array<{
    stepOrder: number;
    endpointPath: string;
    method: string;
    statusCode: number;
    latencyMs: number;
    success: boolean;
    error?: string;
  }>;
}

// --- Client ---

export class ${typeName}Client {
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(apiKey: string, baseUrl: string = BASE_URL) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
  }

  /**
   * ${spec.description}
   * @param inputs - Tool input parameters
   * @param bankId - Target bank (optional, auto-selects healthiest if omitted)
   */
  async execute(inputs: ${typeName}Input, bankId?: string): Promise<ExecutionResult<${typeName}Output>> {
    const response = await fetch(\`\${this.baseUrl}/mcp/tools/${spec.name}/execute\`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': \`Bearer \${this.apiKey}\`,
      },
      body: JSON.stringify({ inputs, bankId }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Unknown error' }));
      throw new Error(\`${spec.name} execution failed (\${response.status}): \${error.error ?? 'Unknown'}\`);
    }

    return response.json() as Promise<ExecutionResult<${typeName}Output>>;
  }

  /**
   * Execute with real-time streaming progress via SSE.
   * @param inputs - Tool input parameters
   * @param onProgress - Callback for step progress events
   * @param bankId - Target bank (optional)
   */
  async executeStream(
    inputs: ${typeName}Input,
    onProgress: (event: { type: string; stepOrder: number; totalSteps: number; latencyMs?: number }) => void,
    bankId?: string,
  ): Promise<ExecutionResult<${typeName}Output>> {
    const response = await fetch(\`\${this.baseUrl}/mcp/tools/${spec.name}/execute/stream\`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': \`Bearer \${this.apiKey}\`,
      },
      body: JSON.stringify({ inputs, bankId }),
    });

    if (!response.ok) {
      throw new Error(\`Stream execution failed (\${response.status})\`);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let result: ExecutionResult<${typeName}Output> | null = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const text = decoder.decode(value, { stream: true });
      for (const line of text.split('\\n')) {
        if (line.startsWith('data: ')) {
          try {
            const event = JSON.parse(line.slice(6));
            if (event.type === 'execution:result') {
              result = event as ExecutionResult<${typeName}Output>;
            } else {
              onProgress(event);
            }
          } catch { /* ignore parse errors */ }
        }
      }
    }

    if (!result) throw new Error('No execution result received');
    return result;
  }

  /** List supported banks for this tool */
  get supportedBanks() {
    return ${JSON.stringify(spec.supportedBanks, null, 4)};
  }
}

// --- Quick helper ---

/**
 * Create a ${spec.name} client with an API key.
 * @example
 * const client = create${typeName}Client('bb_live_...');
 * const result = await client.execute({ ${getExampleArgs(spec.inputSchema)} });
 */
export function create${typeName}Client(apiKey: string, baseUrl?: string): ${typeName}Client {
  return new ${typeName}Client(apiKey, baseUrl);
}
`;
}

function pascalCase(s: string): string {
  return s.split(/[_-]/).map(w => w[0]!.toUpperCase() + w.slice(1)).join('');
}

function generateTypeFromSchema(schema: Record<string, unknown>, name: string): string {
  const properties = schema['properties'] as Record<string, Record<string, unknown>> | undefined;
  if (!properties) return `export type ${name} = Record<string, unknown>;`;

  const required = new Set((schema['required'] as string[]) ?? []);
  const fields = Object.entries(properties).map(([key, prop]) => {
    const tsType = mapType(prop['type'] as string, prop);
    const optional = required.has(key) ? '' : '?';
    const desc = prop['description'] ? `  /** ${prop['description']} */\n` : '';
    return `${desc}  ${key}${optional}: ${tsType};`;
  });

  return `export interface ${name} {\n${fields.join('\n')}\n}`;
}

function mapType(type: string | undefined, prop: Record<string, unknown>): string {
  switch (type) {
    case 'string': return 'string';
    case 'number': case 'integer': return 'number';
    case 'boolean': return 'boolean';
    case 'array': return 'unknown[]';
    case 'object': return 'Record<string, unknown>';
    default: return 'unknown';
  }
}

function getExampleArgs(schema: Record<string, unknown>): string {
  const required = (schema['required'] as string[]) ?? [];
  if (required.length === 0) return '';
  return required.map(f => `${f}: '...'`).join(', ');
}
