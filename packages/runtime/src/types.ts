export type ConnectorStatus = 'active' | 'inactive' | 'error';

export interface ConnectorRegistryEntry {
  id: string;
  toolName: string;
  bankId: string;
  bankName: string;
  status: ConnectorStatus;
  version: string;
  lastDeployed: string;
  healthStatus: {
    healthy: boolean;
    lastCheck: string;
    latencyMs: number;
    errorRate: number;
    consecutiveFailures: number;
  };
}

export interface ToolExecutionRequest {
  toolName: string;
  bankId?: string; // auto-select if omitted
  inputs: Record<string, unknown>;
  correlationId: string;
}

export interface StepResult {
  stepOrder: number;
  endpointPath: string;
  method: string;
  statusCode: number;
  latencyMs: number;
  success: boolean;
  error?: string;
}

export interface ToolExecutionResult {
  success: boolean;
  data: Record<string, unknown>;
  bankId: string;
  latencyMs: number;
  steps: StepResult[];
}

export type EnvironmentName = 'dev' | 'preprod' | 'prod';

export interface EnvironmentConfig {
  name: EnvironmentName;
  dbSchema: string;
  redisNamespace: string;
  mcpPort: number;
  bankCredentials: Record<string, BankCredentialSet>;
}

export interface BankCredentialSet {
  bankId: string;
  credentials: Record<string, string>;
}
