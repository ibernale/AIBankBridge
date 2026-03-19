/**
 * Converts OpenAPI specs from discovered banks into a unified GraphQL schema.
 * Maps REST endpoints to Query/Mutation fields with proper types.
 */

export interface BankOpenApiSpec {
  bankId: string;
  bankName: string;
  spec: Record<string, unknown>;
}

interface OpenApiProperty {
  type?: string;
  items?: Record<string, unknown>;
  properties?: Record<string, OpenApiProperty>;
  $ref?: string;
  description?: string;
}

interface OpenApiOperation {
  summary?: string;
  tags?: string[];
  operationId?: string;
  parameters?: Array<{ name: string; in: string; required?: boolean; schema?: { type?: string } }>;
  requestBody?: { content?: Record<string, { schema?: Record<string, unknown> }> };
  responses?: Record<string, { content?: Record<string, { schema?: Record<string, unknown> }> }>;
}

/**
 * Build GraphQL SDL (Schema Definition Language) from multiple bank OpenAPI specs.
 */
export function buildGraphQLSchema(banks: BankOpenApiSpec[]): string {
  const types = new Map<string, string>(); // typeName → SDL
  const queryFields: string[] = [];
  const mutationFields: string[] = [];

  // Common types
  types.set('BankInfo', `type BankInfo {\n  bankId: String!\n  bankName: String!\n}`);
  types.set('JSON', 'scalar JSON');

  for (const bank of banks) {
    const paths = (bank.spec['paths'] ?? {}) as Record<string, Record<string, OpenApiOperation>>;
    const schemas = ((bank.spec['components'] as Record<string, unknown>)?.['schemas'] ?? {}) as Record<string, Record<string, unknown>>;

    // Generate types from component schemas
    for (const [name, schema] of Object.entries(schemas)) {
      const typeName = sanitizeTypeName(name);
      if (!types.has(typeName)) {
        const fields = generateFields(schema['properties'] as Record<string, OpenApiProperty> | undefined);
        if (fields.length > 0) {
          types.set(typeName, `type ${typeName} {\n${fields.map(f => `  ${f}`).join('\n')}\n}`);
        }
      }
    }

    // Generate query/mutation fields from paths
    for (const [path, methods] of Object.entries(paths)) {
      for (const [method, operation] of Object.entries(methods)) {
        if (method.startsWith('x-') || method === 'parameters') continue;

        const fieldName = operation.operationId ?? generateFieldName(method, path);
        const args = generateArgs(operation, bank.bankId);
        const returnType = inferReturnType(operation, schemas);

        if (method === 'get') {
          queryFields.push(`  """${operation.summary ?? path}"""\n  ${fieldName}(${args}): ${returnType}`);
        } else if (method === 'post' || method === 'put' || method === 'patch') {
          mutationFields.push(`  """${operation.summary ?? path}"""\n  ${fieldName}(${args}): ${returnType}`);
        }
      }
    }
  }

  // Build final SDL
  const sdl: string[] = [];
  sdl.push(Array.from(types.values()).join('\n\n'));

  if (queryFields.length > 0) {
    sdl.push(`\ntype Query {\n  """List connected banks"""\n  banks: [BankInfo!]!\n${queryFields.join('\n')}\n}`);
  } else {
    sdl.push(`\ntype Query {\n  banks: [BankInfo!]!\n}`);
  }

  if (mutationFields.length > 0) {
    sdl.push(`\ntype Mutation {\n${mutationFields.join('\n')}\n}`);
  }

  return sdl.join('\n\n');
}

function sanitizeTypeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9]/g, '').replace(/^[0-9]/, '_$&');
}

function generateFieldName(method: string, path: string): string {
  const parts = path.split('/').filter(Boolean).map(p => p.replace(/[{}]/g, ''));
  const prefix = method === 'get' ? (parts.length === 1 ? 'list' : 'get') : method;
  return prefix + parts.map(p => p[0]!.toUpperCase() + p.slice(1)).join('');
}

function generateFields(properties: Record<string, OpenApiProperty> | undefined): string[] {
  if (!properties) return [];
  return Object.entries(properties).map(([name, prop]) => {
    const type = mapOpenApiTypeToGraphQL(prop.type, prop);
    return `${name}: ${type}`;
  });
}

function generateArgs(operation: OpenApiOperation, bankId: string): string {
  const args: string[] = [`bankId: String = "${bankId}"`];
  for (const param of operation.parameters ?? []) {
    const type = mapOpenApiTypeToGraphQL(param.schema?.type);
    const required = param.required ? '!' : '';
    args.push(`${param.name}: ${type}${required}`);
  }
  // Add input arg for request body
  if (operation.requestBody) {
    args.push('input: JSON');
  }
  return args.join(', ');
}

function inferReturnType(operation: OpenApiOperation, schemas: Record<string, Record<string, unknown>>): string {
  const response = operation.responses?.['200'] ?? operation.responses?.['201'];
  if (!response) return 'JSON';

  const content = response.content as Record<string, { schema?: Record<string, unknown> }> | undefined;
  const jsonSchema = content?.['application/json']?.schema;
  if (!jsonSchema) return 'JSON';

  // Check for $ref
  if (jsonSchema['$ref']) {
    const refName = (jsonSchema['$ref'] as string).split('/').pop() ?? 'JSON';
    return sanitizeTypeName(refName);
  }

  // Check for array type
  if (jsonSchema['type'] === 'array' && jsonSchema['items']) {
    const items = jsonSchema['items'] as Record<string, unknown>;
    if (items['$ref']) {
      const refName = (items['$ref'] as string).split('/').pop() ?? 'JSON';
      return `[${sanitizeTypeName(refName)}]`;
    }
    return '[JSON]';
  }

  return 'JSON';
}

function mapOpenApiTypeToGraphQL(type?: string, prop?: OpenApiProperty): string {
  switch (type) {
    case 'string': return 'String';
    case 'integer': case 'number': return prop?.type === 'integer' ? 'Int' : 'Float';
    case 'boolean': return 'Boolean';
    case 'array': return '[JSON]';
    case 'object': return 'JSON';
    default: return 'String';
  }
}
