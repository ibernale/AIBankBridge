export interface BankNode {
  id: string;
  name: string;
  baseUrl: string;
  securityType: string;
}

export interface EndpointNode {
  id: string;
  bankId: string;
  path: string;
  method: string;
  summary: string;
  description: string;
  semanticCategory: string; // accounts, payments, cards, loans, customer
  tags: string[];
}

export interface FieldNode {
  id: string;
  endpointId: string;
  name: string;
  type: string;
  location: 'path' | 'query' | 'body' | 'response';
  required: boolean;
}

export interface SecuritySchemeNode {
  id: string;
  bankId: string;
  type: string;
  config: Record<string, unknown>;
}

export interface SemanticLink {
  sourceEndpointId: string;
  targetEndpointId: string;
  similarityScore: number;
  mappingType: 'equivalent' | 'partial' | 'composed'; // composed = 1:N mapping
}

export interface FieldMapping {
  sourceFieldId: string;
  targetFieldId: string;
  transformationType: 'direct' | 'rename' | 'type_coerce' | 'format_convert' | 'computed';
  transformationConfig?: Record<string, unknown>;
}
