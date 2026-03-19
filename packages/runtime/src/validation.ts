import { z } from 'zod';
import type { FastifyRequest, FastifyReply } from 'fastify';

/**
 * Zod schemas for all MCP server API request validation.
 * Every endpoint input is validated before processing.
 */

// --- Tool execution ---
export const executeBodySchema = z.object({
  bankId: z.string().uuid().optional(),
  inputs: z.record(z.string(), z.unknown()),
});

// --- Connector registration ---
const executionStepSchema = z.object({
  order: z.number().int().positive(),
  endpointPath: z.string().min(1),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  description: z.string().optional().default(''),
  inputMapping: z.record(z.string(), z.string()),
  outputMapping: z.record(z.string(), z.string()),
  dependsOn: z.number().int().positive().optional(),
  condition: z.string().optional(),
});

const fieldMappingRuleSchema = z.object({
  canonicalField: z.string().min(1),
  bankField: z.string().min(1),
  direction: z.enum(['input', 'output', 'both']),
  transformation: z.object({
    type: z.string().min(1),
  }).passthrough(),
});

const securityTranslationSchema = z.object({
  type: z.string().min(1),
  credentials: z.record(z.string(), z.string()),
  tokenUrl: z.string().url().optional(),
  refreshStrategy: z.enum(['auto', 'manual']).optional(),
});

const bankExecutionPlanSchema = z.object({
  bankId: z.string().min(1),
  bankName: z.string().min(1),
  steps: z.array(executionStepSchema).min(1),
  fieldMappings: z.array(fieldMappingRuleSchema),
  securityConfig: securityTranslationSchema,
});

const connectorRegistryEntrySchema = z.object({
  id: z.string().min(1),
  toolName: z.string().min(1).max(100).regex(/^[a-z][a-z0-9_]*$/, 'Tool name must be lowercase alphanumeric with underscores'),
  bankId: z.string().min(1),
  bankName: z.string().min(1),
  status: z.enum(['active', 'inactive', 'error', 'testing']),
  version: z.number().int().positive(),
  lastDeployed: z.string(),
  healthStatus: z.enum(['healthy', 'degraded', 'unhealthy']).optional().default('healthy'),
});

const securityCredentialsSchema = z.object({
  clientId: z.string().optional(),
  clientSecret: z.string().optional(),
  username: z.string().optional(),
  password: z.string().optional(),
  apiKey: z.string().optional(),
  apiKeyHeader: z.string().optional(),
  apiKeyLocation: z.enum(['header', 'query']).optional(),
  jwtSecret: z.string().optional(),
  certDN: z.string().optional(),
  hmacSecret: z.string().optional(),
  tokenUrl: z.string().url().optional(),
  scopes: z.array(z.string()).optional(),
}).refine(
  (creds) => {
    // At least one credential field must be provided
    return Object.values(creds).some(v => v !== undefined);
  },
  { message: 'At least one credential field must be provided' },
);

export const registerBodySchema = z.object({
  entry: connectorRegistryEntrySchema,
  plan: bankExecutionPlanSchema,
  credentials: securityCredentialsSchema,
});

// --- Discovery request ---
export const discoveryRequestSchema = z.object({
  bankName: z.string().min(1).max(100),
  apiManagerUrl: z.string().url(),
  credentials: z.record(z.string(), z.string()).optional(),
});

// --- Validation helper ---

export type ValidatedExecuteBody = z.infer<typeof executeBodySchema>;
export type ValidatedRegisterBody = z.infer<typeof registerBodySchema>;
export type ValidatedDiscoveryRequest = z.infer<typeof discoveryRequestSchema>;

/**
 * Fastify preValidation hook factory for Zod body schemas.
 * Returns a 400 with detailed validation errors if the body doesn't match.
 */
export function validateBody<T>(schema: z.ZodSchema<T>) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const result = schema.safeParse(request.body);
    if (!result.success) {
      return reply.status(400).send({
        error: 'Validation Error',
        details: result.error.issues.map(issue => ({
          path: issue.path.join('.'),
          message: issue.message,
          code: issue.code,
        })),
      });
    }
    // Replace body with validated/coerced data
    (request as { body: T }).body = result.data;
  };
}
