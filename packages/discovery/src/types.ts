export interface DiscoveryRequest {
  bankName: string;
  apiManagerUrl: string;
  credentials?: Record<string, string>;
}

export interface DiscoveredEndpoint {
  path: string;
  method: string;
  summary: string;
  description: string;
  parameters: EndpointParameter[];
  requestBodySchema: Record<string, unknown> | null;
  responseSchema: Record<string, unknown> | null;
  securitySchemes: string[];
  tags: string[];
  semanticCategory: string;
}

export interface EndpointParameter {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie';
  required: boolean;
  type: string;
  description: string;
}

export interface DetectedSecurity {
  type: string;
  details: Record<string, unknown>;
}

export interface BankEndpointInventory {
  bankId: string;
  bankName: string;
  baseUrl: string;
  specFormat: 'openapi3' | 'swagger2' | 'graphql' | 'unknown';
  securitySchemes: DetectedSecurity[];
  endpoints: DiscoveredEndpoint[];
  discoveredAt: string;
  endpointCount: number;
  categories: string[];
}

export interface DiscoveryProgress {
  phase: 'fetching_spec' | 'parsing_spec' | 'detecting_security' | 'categorizing' | 'building_graph' | 'complete' | 'error';
  message: string;
  progress: number; // 0-100
  timestamp: string;
}

export type ProgressCallback = (event: DiscoveryProgress) => void;
