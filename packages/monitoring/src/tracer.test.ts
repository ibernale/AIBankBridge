import { describe, it, expect } from 'vitest';
import { Tracer } from './tracer.js';

describe('Tracer', () => {
  const tracer = new Tracer();

  it('creates a root span with generated traceId', () => {
    const span = tracer.startSpan('http.request');
    expect(span.traceId).toBeTruthy();
    expect(span.spanId).toBeTruthy();
    expect(span.parentSpanId).toBeUndefined();
    expect(span.operation).toBe('http.request');
    expect(span.startTime).toBeGreaterThan(0);
  });

  it('creates a span with provided traceId', () => {
    const span = tracer.startSpan('test', { traceId: 'trace-123' });
    expect(span.traceId).toBe('trace-123');
  });

  it('ends a span with status and duration', () => {
    const span = tracer.startSpan('test');
    const ended = tracer.endSpan(span, 'ok', { result: 'success' });

    expect(ended.endTime).toBeGreaterThanOrEqual(ended.startTime);
    expect(ended.status).toBe('ok');
    expect(ended.attributes['result']).toBe('success');
  });

  it('creates child spans with parent reference', () => {
    const parent = tracer.startSpan('parent');
    const child = tracer.childSpan(parent, 'child', { step: 1 });

    expect(child.traceId).toBe(parent.traceId);
    expect(child.parentSpanId).toBe(parent.spanId);
    expect(child.operation).toBe('child');
    expect(child.attributes['step']).toBe(1);
  });

  it('supports error status', () => {
    const span = tracer.startSpan('failing-op');
    const ended = tracer.endSpan(span, 'error', { errorMessage: 'timeout' });

    expect(ended.status).toBe('error');
    expect(ended.attributes['errorMessage']).toBe('timeout');
  });

  it('preserves attributes from startSpan', () => {
    const span = tracer.startSpan('op', { attributes: { bankId: 'b1', toolName: 'list_accounts' } });
    expect(span.attributes['bankId']).toBe('b1');

    tracer.endSpan(span, 'ok', { latencyMs: 150 });
    expect(span.attributes['bankId']).toBe('b1');
    expect(span.attributes['latencyMs']).toBe(150);
  });
});
