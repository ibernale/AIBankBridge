export interface EvaluationCase<TInput, TExpected> {
  id: string;
  description: string;
  input: TInput;
  expected: TExpected;
}

export interface FieldAccuracyMetrics {
  totalFields: number;
  correctFields: number;
  accuracy: number;
}

export interface EvaluationReport {
  agentName: string;
  timestamp: string;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  accuracy: number;
  avgLatencyMs: number;
  avgConfidence: number;
  fieldAccuracy?: FieldAccuracyMetrics;
  failures: Array<{
    caseId: string;
    description: string;
    expected: unknown;
    actual: unknown;
    error?: string;
  }>;
}
