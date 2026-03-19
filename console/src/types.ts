export interface EndpointParam {
  name: string
  in: string
  required: boolean
  type: string
  description: string
}

export interface EndpointInfo {
  method: string
  path: string
  summary: string
  description: string
  category: string
  security: string
  parameters: EndpointParam[]
  requestBody: Record<string, unknown> | null
  responseSchema: Record<string, unknown> | null
  tags: string[]
}

export type ConnectorStatus = 'active' | 'paused' | 'testing' | 'canary'
export type Environment = 'dev' | 'preprod' | 'prod'
export type DeployStrategy = 'full' | 'canary' | 'ab' | 'blue-green'

export interface DeploymentConfig {
  strategy: DeployStrategy
  canaryPercent: number
  abSplitPercent: number
  rateLimitPerMin: number
  rateLimitPerBank: Record<string, number>
}

export interface DeployedConnector {
  id: string
  toolName: string
  description: string
  banks: string[]
  fieldCount: number
  status: ConnectorStatus
  environment: Environment
  version: number
  deployedAt: string
  mappingData: Record<string, unknown>
  deploymentConfig: DeploymentConfig
}

export interface BankInfo {
  id: string
  name: string
  url: string
  status: 'discovered' | 'discovering' | 'error'
  endpointCount: number
  securityType: string
  categories: string[]
  endpoints: EndpointInfo[]
}
