import pino from 'pino';
import type {
  MCPToolSpec,
  BankExecutionPlan,
  ConnectorCode,
} from './types.js';

const logger = pino({
  name: 'connector-generator',
  level: process.env['LOG_LEVEL'] ?? 'info',
});

export class ConnectorGenerator {
  generate(toolSpec: MCPToolSpec): ConnectorCode[] {
    const connectors: ConnectorCode[] = [];

    for (const bankPlan of toolSpec.supportedBanks) {
      const code = this.generateForBank(toolSpec, bankPlan);
      connectors.push(code);
      logger.info({ bank: bankPlan.bankName, tool: toolSpec.name }, 'Connector generated');
    }

    return connectors;
  }

  private generateForBank(toolSpec: MCPToolSpec, plan: BankExecutionPlan): ConnectorCode {
    return {
      bankId: plan.bankId,
      toolName: toolSpec.name,
      orchestratorCode: this.generateOrchestrator(toolSpec, plan),
      fieldMapperCode: this.generateFieldMapper(plan),
      securityAdapterCode: this.generateSecurityAdapter(plan),
    };
  }

  private generateOrchestrator(toolSpec: MCPToolSpec, plan: BankExecutionPlan): string {
    const steps = plan.steps.map(step => {
      const inputMappingStr = JSON.stringify(step.inputMapping, null, 2);
      const outputMappingStr = JSON.stringify(step.outputMapping, null, 2);

      return `  // Step ${step.order}: ${step.description}
  {
    order: ${step.order},
    method: '${step.method}',
    path: '${step.endpointPath}',
    inputMapping: ${inputMappingStr},
    outputMapping: ${outputMappingStr},${step.dependsOn ? `\n    dependsOn: ${step.dependsOn},` : ''}
  }`;
    });

    return `// Auto-generated orchestrator for ${toolSpec.name} -> ${plan.bankName}
// Generated at: ${new Date().toISOString()}

import type { SecurityAdapter, SecurityCredentials, RequestContext } from '@bankbridge/security';
import { createSecurityAdapter } from '@bankbridge/security';
import { FieldMapper } from './field-mapper.js';

interface StepDefinition {
  order: number;
  method: string;
  path: string;
  inputMapping: Record<string, string>;
  outputMapping: Record<string, string>;
  dependsOn?: number;
}

const BASE_URL = '${plan.securityConfig.tokenUrl?.replace(/\/oauth\/token|\/auth\/token/, '') ?? `http://localhost:${3100 + plan.steps.length}`}';
const SECURITY_TYPE = '${plan.securityConfig.type}';

const steps: StepDefinition[] = [
${steps.join(',\n')}
];

const fieldMapper = new FieldMapper();

export async function execute(
  inputs: Record<string, unknown>,
  credentials: SecurityCredentials,
): Promise<{ success: boolean; data: unknown; steps: Array<{ order: number; latencyMs: number; success: boolean }> }> {
  const adapter = createSecurityAdapter(SECURITY_TYPE as any);
  const stepResults: Array<{ order: number; latencyMs: number; success: boolean }> = [];
  let lastStepOutput: Record<string, unknown> = {};

  for (const step of steps) {
    const start = Date.now();
    try {
      // Map canonical inputs to bank-specific fields
      const mappedInputs = fieldMapper.mapInput(
        { ...inputs, ...lastStepOutput },
        step.inputMapping,
      );

      // Build URL with path parameters
      let url = BASE_URL + step.path;
      for (const [key, value] of Object.entries(mappedInputs)) {
        if (url.includes(\`{\${key}}\`)) {
          url = url.replace(\`{\${key}}\`, String(value));
          delete mappedInputs[key];
        }
      }

      // Get auth headers
      const requestContext: RequestContext = {
        method: step.method,
        path: new URL(url).pathname,
        body: step.method !== 'GET' ? JSON.stringify(mappedInputs) : undefined,
      };
      const authHeaders = await adapter.getHeaders(credentials, requestContext);

      // Build request
      const fetchOptions: RequestInit = {
        method: step.method,
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
      };

      if (step.method !== 'GET' && Object.keys(mappedInputs).length > 0) {
        fetchOptions.body = JSON.stringify(mappedInputs);
      } else if (step.method === 'GET' && Object.keys(mappedInputs).length > 0) {
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(mappedInputs)) {
          params.set(k, String(v));
        }
        url += '?' + params.toString();
      }

      // Execute
      const response = await fetch(url, fetchOptions);
      const responseData = await response.json() as Record<string, unknown>;
      const latencyMs = Date.now() - start;

      if (!response.ok) {
        stepResults.push({ order: step.order, latencyMs, success: false });
        return { success: false, data: responseData, steps: stepResults };
      }

      // Map response to canonical fields
      lastStepOutput = fieldMapper.mapOutput(responseData, step.outputMapping);
      stepResults.push({ order: step.order, latencyMs, success: true });

    } catch (error) {
      stepResults.push({ order: step.order, latencyMs: Date.now() - start, success: false });
      return { success: false, data: { error: (error as Error).message }, steps: stepResults };
    }
  }

  return { success: true, data: lastStepOutput, steps: stepResults };
}
`;
  }

  private generateFieldMapper(plan: BankExecutionPlan): string {
    const mappingRules = plan.fieldMappings.map(m => {
      return `  {
    canonicalField: '${m.canonicalField}',
    bankField: '${m.bankField}',
    direction: '${m.direction}',
    transformation: ${JSON.stringify(m.transformation)},
  }`;
    });

    return `// Auto-generated field mapper for ${plan.bankName}
// Generated at: ${new Date().toISOString()}

interface MappingRule {
  canonicalField: string;
  bankField: string;
  direction: 'input' | 'output' | 'both';
  transformation: { type: string; [key: string]: unknown };
}

const rules: MappingRule[] = [
${mappingRules.join(',\n')}
];

export class FieldMapper {
  mapInput(
    canonicalInputs: Record<string, unknown>,
    stepMapping: Record<string, string>,
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const [canonical, bankField] of Object.entries(stepMapping)) {
      const value = canonicalInputs[canonical];
      if (value === undefined) continue;

      const rule = rules.find(r =>
        r.canonicalField === canonical && (r.direction === 'input' || r.direction === 'both')
      );

      result[bankField] = rule ? this.applyTransformation(value, rule.transformation) : value;
    }

    return result;
  }

  mapOutput(
    bankResponse: Record<string, unknown>,
    stepMapping: Record<string, string>,
  ): Record<string, unknown> {
    // Handle wrapped responses
    let data = bankResponse;
    if (stepMapping['_unwrap']) {
      data = (bankResponse[stepMapping['_unwrap']] as Record<string, unknown>) ?? bankResponse;
    }

    const result: Record<string, unknown> = {};
    for (const [bankField, canonical] of Object.entries(stepMapping)) {
      if (bankField === '_unwrap') continue;
      const value = data[bankField];
      if (value === undefined) continue;

      const rule = rules.find(r =>
        r.bankField === bankField && (r.direction === 'output' || r.direction === 'both')
      );

      result[canonical] = rule ? this.reverseTransformation(value, rule.transformation) : value;
    }

    // Include unmapped fields from data
    for (const [key, value] of Object.entries(data)) {
      if (!result[key] && !Object.keys(stepMapping).includes(key)) {
        result[key] = value;
      }
    }

    return result;
  }

  private applyTransformation(value: unknown, transformation: { type: string; [key: string]: unknown }): unknown {
    switch (transformation['type']) {
      case 'multiply':
        return Math.round((value as number) * (transformation['factor'] as number));
      case 'divide':
        return (value as number) / (transformation['factor'] as number);
      case 'number_format':
        if (transformation['to'] === 'european') {
          return this.toEuropean(value as number);
        }
        return value;
      case 'date_format':
        if (transformation['to'] === 'DD/MM/YYYY') {
          return this.toEuropeanDate(value as string);
        }
        return value;
      case 'uppercase':
        return String(value).toUpperCase();
      case 'lowercase':
        return String(value).toLowerCase();
      default:
        return value;
    }
  }

  private reverseTransformation(value: unknown, transformation: { type: string; [key: string]: unknown }): unknown {
    switch (transformation['type']) {
      case 'multiply':
        return (value as number) / (transformation['factor'] as number);
      case 'divide':
        return (value as number) * (transformation['factor'] as number);
      case 'number_format':
        if (transformation['from'] === 'european') {
          return this.fromEuropean(value as string);
        }
        return value;
      case 'date_format':
        if (transformation['from'] === 'DD/MM/YYYY') {
          return this.fromEuropeanDate(value as string);
        }
        return value;
      default:
        return value;
    }
  }

  private toEuropean(num: number): string {
    const [whole, dec] = num.toFixed(2).split('.');
    const formatted = whole!.replace(/\\B(?=(\\d{3})+(?!\\d))/g, '.');
    return \`\${formatted},\${dec}\`;
  }

  private fromEuropean(str: string): number {
    return parseFloat(str.replace(/\\./g, '').replace(',', '.'));
  }

  private toEuropeanDate(iso: string): string {
    const d = new Date(iso);
    return \`\${String(d.getDate()).padStart(2, '0')}/\${String(d.getMonth() + 1).padStart(2, '0')}/\${d.getFullYear()}\`;
  }

  private fromEuropeanDate(ddmmyyyy: string): string {
    const [dd, mm, yyyy] = ddmmyyyy.split('/');
    return \`\${yyyy}-\${mm}-\${dd}\`;
  }
}
`;
  }

  private generateSecurityAdapter(plan: BankExecutionPlan): string {
    return `// Auto-generated security adapter for ${plan.bankName}
// Security type: ${plan.securityConfig.type}
// Generated at: ${new Date().toISOString()}

import { createSecurityAdapter } from '@bankbridge/security';
import type { SecurityCredentials } from '@bankbridge/security';

export const SECURITY_TYPE = '${plan.securityConfig.type}';
${plan.securityConfig.tokenUrl ? `export const TOKEN_URL = '${plan.securityConfig.tokenUrl}';` : ''}

export function getAdapter() {
  return createSecurityAdapter('${plan.securityConfig.type}' as any);
}

export function getDefaultCredentials(): SecurityCredentials {
  return {
    ${plan.securityConfig.tokenUrl ? `tokenUrl: '${plan.securityConfig.tokenUrl}',` : ''}
    // Credentials should be provided via environment variables
  };
}
`;
  }
}
