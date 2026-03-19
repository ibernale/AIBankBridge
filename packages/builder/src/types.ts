export interface MCPToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  supportedBanks: BankExecutionPlan[];
}

export interface BankExecutionPlan {
  bankId: string;
  bankName: string;
  steps: ExecutionStep[];
  fieldMappings: FieldMappingRule[];
  securityConfig: SecurityTranslation;
}

export interface ExecutionStep {
  order: number;
  endpointPath: string;
  method: string;
  description: string;
  inputMapping: Record<string, string>; // canonical field -> bank field
  outputMapping: Record<string, string>; // bank field -> canonical field
  dependsOn?: number; // step order that must complete first
  condition?: string; // condition for this step to execute
}

export interface FieldMappingRule {
  canonicalField: string;
  bankField: string;
  direction: 'input' | 'output' | 'both';
  transformation: FieldTransformation;
}

export type FieldTransformation =
  | { type: 'direct' }
  | { type: 'rename' }
  | { type: 'multiply'; factor: number }
  | { type: 'divide'; factor: number }
  | { type: 'date_format'; from: string; to: string }
  | { type: 'number_format'; from: string; to: string }
  | { type: 'uppercase' }
  | { type: 'lowercase' }
  | { type: 'template'; template: string }
  | { type: 'custom'; fn: string };

export interface SecurityTranslation {
  type: string;
  credentials: Record<string, string>;
  tokenUrl?: string;
  refreshStrategy?: 'auto' | 'manual';
}

export interface ConnectorCode {
  bankId: string;
  toolName: string;
  orchestratorCode: string;
  fieldMapperCode: string;
  securityAdapterCode: string;
}

export interface ConnectorPattern {
  id: string;
  patternType: 'field_mapping' | 'orchestration' | 'error_handling' | 'security';
  sourceContext: Record<string, unknown>;
  patternData: Record<string, unknown>;
  confidence: number;
  usageCount: number;
}

export interface IntentAnalysis {
  toolName: string;
  toolDescription: string;
  semanticConcept: string;
  requiredCapabilities: string[];
  suggestedInputFields: InputFieldSpec[];
  suggestedOutputFields: OutputFieldSpec[];
}

export interface InputFieldSpec {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

export interface OutputFieldSpec {
  name: string;
  type: string;
  description: string;
}
