import { v4 as uuidv4 } from 'uuid';
import pino from 'pino';

const logger = pino({ name: 'tracer', level: process.env['LOG_LEVEL'] ?? 'info' });

export type SpanStatus = 'ok' | 'error' | 'timeout';

export interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  operation: string;
  startTime: number;
  endTime?: number;
  status?: SpanStatus;
  attributes: Record<string, unknown>;
}

/**
 * Lightweight request tracer using structured Pino log events.
 * Not OTEL-compatible but structured to migrate later.
 */
export class Tracer {
  /**
   * Start a new span. If no traceId provided, generates one (root span).
   */
  startSpan(operation: string, opts?: {
    traceId?: string;
    parentSpanId?: string;
    attributes?: Record<string, unknown>;
  }): Span {
    return {
      traceId: opts?.traceId ?? uuidv4(),
      spanId: uuidv4().slice(0, 16),
      parentSpanId: opts?.parentSpanId,
      operation,
      startTime: Date.now(),
      attributes: opts?.attributes ?? {},
    };
  }

  /**
   * End a span and log it.
   */
  endSpan(span: Span, status: SpanStatus = 'ok', attributes?: Record<string, unknown>): Span {
    span.endTime = Date.now();
    span.status = status;
    if (attributes) {
      Object.assign(span.attributes, attributes);
    }

    const durationMs = span.endTime - span.startTime;

    logger.info({
      trace: {
        traceId: span.traceId,
        spanId: span.spanId,
        parentSpanId: span.parentSpanId,
        operation: span.operation,
        durationMs,
        status,
      },
      ...span.attributes,
    }, `span:${span.operation}`);

    return span;
  }

  /**
   * Create a child span from a parent.
   */
  childSpan(parent: Span, operation: string, attributes?: Record<string, unknown>): Span {
    return this.startSpan(operation, {
      traceId: parent.traceId,
      parentSpanId: parent.spanId,
      attributes,
    });
  }
}

/** Singleton tracer */
export const tracer = new Tracer();
