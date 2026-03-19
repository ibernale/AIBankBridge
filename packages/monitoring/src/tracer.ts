import { v4 as uuidv4 } from 'uuid';
import pino from 'pino';
import { trace, context, SpanStatusCode, type Tracer as OTELTracer, type Span as OTELSpan } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';

const logger = pino({ name: 'tracer', level: process.env['LOG_LEVEL'] ?? 'info' });

// --- BankBridge span types (backward compatible) ---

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
  /** @internal OpenTelemetry span reference */
  _otelSpan?: OTELSpan;
}

let sdk: NodeSDK | null = null;
let otelTracer: OTELTracer | null = null;

/**
 * Initialize OpenTelemetry tracing for the service.
 * Call once at application startup, before any other initialization.
 *
 * @param serviceName - Name of the service (e.g. 'bankbridge-runtime')
 * @param exporterUrl - OTLP endpoint URL (default: OTEL_EXPORTER_OTLP_ENDPOINT or http://localhost:4318)
 */
export function initTracing(
  serviceName: string,
  exporterUrl?: string,
): void {
  if (sdk) {
    logger.warn('Tracing already initialized — skipping');
    return;
  }

  const url = exporterUrl ?? process.env['OTEL_EXPORTER_OTLP_ENDPOINT'] ?? 'http://localhost:4318';

  try {
    sdk = new NodeSDK({
      serviceName,
      traceExporter: new OTLPTraceExporter({ url: `${url}/v1/traces` }),
      instrumentations: [new HttpInstrumentation()],
    });

    sdk.start();
    otelTracer = trace.getTracer(serviceName, '1.0.0');
    logger.info({ serviceName, exporterUrl: url }, 'OpenTelemetry tracing initialized');
  } catch (err) {
    logger.warn({ err }, 'OpenTelemetry initialization failed — falling back to log-only tracing');
    otelTracer = null;
  }
}

/**
 * Gracefully shutdown the OpenTelemetry SDK.
 * Call during application shutdown to flush pending spans.
 */
export async function shutdownTracing(): Promise<void> {
  if (sdk) {
    try {
      await sdk.shutdown();
      logger.info('OpenTelemetry tracing shut down');
    } catch (err) {
      logger.warn({ err }, 'OpenTelemetry shutdown error');
    }
    sdk = null;
    otelTracer = null;
  }
}

/**
 * OpenTelemetry-backed request tracer.
 * Maintains backward-compatible Span interface while delegating to OTEL when available.
 * Falls back to structured Pino logging when OTEL is not initialized.
 */
export class Tracer {
  /**
   * Start a new span. Uses OpenTelemetry when available, otherwise creates a local span.
   */
  startSpan(operation: string, opts?: {
    traceId?: string;
    parentSpanId?: string;
    attributes?: Record<string, unknown>;
  }): Span {
    const span: Span = {
      traceId: opts?.traceId ?? uuidv4(),
      spanId: uuidv4().slice(0, 16),
      parentSpanId: opts?.parentSpanId,
      operation,
      startTime: Date.now(),
      attributes: opts?.attributes ?? {},
    };

    // Create OTEL span if tracer is initialized
    if (otelTracer) {
      const otelSpan = otelTracer.startSpan(operation, {
        attributes: opts?.attributes as Record<string, string | number | boolean> | undefined,
      });
      span._otelSpan = otelSpan;

      // Use OTEL-generated IDs when available
      const otelCtx = otelSpan.spanContext();
      span.traceId = otelCtx.traceId;
      span.spanId = otelCtx.spanId;
    }

    return span;
  }

  /**
   * End a span — reports to OTEL and logs via Pino.
   */
  endSpan(span: Span, status: SpanStatus = 'ok', attributes?: Record<string, unknown>): Span {
    span.endTime = Date.now();
    span.status = status;
    if (attributes) {
      Object.assign(span.attributes, attributes);
    }

    const durationMs = span.endTime - span.startTime;

    // End OTEL span if present
    if (span._otelSpan) {
      if (attributes) {
        for (const [key, val] of Object.entries(attributes)) {
          if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
            span._otelSpan.setAttribute(key, val);
          }
        }
      }
      span._otelSpan.setStatus({
        code: status === 'ok' ? SpanStatusCode.OK : SpanStatusCode.ERROR,
        message: status !== 'ok' ? String(attributes?.['errorMessage'] ?? status) : undefined,
      });
      span._otelSpan.end();
    }

    // Always log via Pino for local observability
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
