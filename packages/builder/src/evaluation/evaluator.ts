import pino from 'pino';
import type { IntentAnalysis } from '../types.js';
import type { EvaluationReport } from './types.js';
import { MCPIntentAgent } from '../mcp-intent-agent.js';
import { INTENT_TEST_CASES } from '../__fixtures__/golden-dataset.js';

const logger = pino({ name: 'evaluator', level: process.env['LOG_LEVEL'] ?? 'info' });

/**
 * Evaluates IntentAgent accuracy against the golden dataset.
 */
export class AgentEvaluator {
  private readonly intentAgent = new MCPIntentAgent();

  /**
   * Run evaluation for the IntentAgent against all golden test cases.
   */
  evaluateIntentAgent(): EvaluationReport {
    const start = Date.now();
    const failures: EvaluationReport['failures'] = [];
    let passed = 0;
    let totalConfidence = 0;

    for (const testCase of INTENT_TEST_CASES) {
      const caseStart = Date.now();
      try {
        const result = this.intentAgent.analyzeIntent(testCase.input);
        const correct = result.toolName === testCase.expected.toolName
          && result.semanticConcept === testCase.expected.semanticConcept;

        if (correct) {
          passed++;
        } else {
          failures.push({
            caseId: testCase.expected.toolName,
            description: testCase.input,
            expected: testCase.expected,
            actual: { toolName: result.toolName, semanticConcept: result.semanticConcept },
          });
        }

        // Estimate confidence (template match = 0.8, no match = 0.5)
        totalConfidence += correct ? 0.8 : 0.5;
      } catch (error) {
        failures.push({
          caseId: testCase.expected.toolName,
          description: testCase.input,
          expected: testCase.expected,
          actual: null,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const totalCases = INTENT_TEST_CASES.length;
    const avgLatencyMs = (Date.now() - start) / totalCases;
    const accuracy = totalCases > 0 ? passed / totalCases : 0;
    const avgConfidence = totalCases > 0 ? totalConfidence / totalCases : 0;

    const report: EvaluationReport = {
      agentName: 'IntentAgent',
      timestamp: new Date().toISOString(),
      totalCases,
      passedCases: passed,
      failedCases: totalCases - passed,
      accuracy,
      avgLatencyMs,
      avgConfidence,
      failures,
    };

    logger.info({
      agent: report.agentName,
      accuracy: `${(accuracy * 100).toFixed(1)}%`,
      passed,
      failed: report.failedCases,
    }, 'Evaluation complete');

    return report;
  }

  /**
   * Run all evaluations and return combined report.
   */
  evaluateAll(): EvaluationReport[] {
    return [this.evaluateIntentAgent()];
  }

  /**
   * Check if evaluation passes minimum thresholds.
   */
  checkThresholds(reports: EvaluationReport[], minAccuracy: number = 0.8): {
    passed: boolean;
    failures: string[];
  } {
    const failures: string[] = [];

    for (const report of reports) {
      if (report.accuracy < minAccuracy) {
        failures.push(
          `${report.agentName}: accuracy ${(report.accuracy * 100).toFixed(1)}% < ${(minAccuracy * 100).toFixed(1)}% threshold`,
        );
      }
    }

    return { passed: failures.length === 0, failures };
  }
}
