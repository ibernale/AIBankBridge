import { describe, it, expect, beforeEach } from 'vitest';
import { SLOTracker } from './slo-tracker.js';

describe('SLOTracker', () => {
  let tracker: SLOTracker;

  beforeEach(() => {
    tracker = new SLOTracker({ availabilityTarget: 0.99, latencyP95TargetMs: 2000, windowMinutes: 60 });
  });

  it('returns perfect SLO with no data', () => {
    const slo = tracker.getSLO();
    expect(slo.availability).toBe(1);
    expect(slo.errorBudgetRemaining).toBe(1);
    expect(slo.totalRequests).toBe(0);
  });

  it('calculates availability correctly', () => {
    for (let i = 0; i < 90; i++) tracker.record(true, 100);
    for (let i = 0; i < 10; i++) tracker.record(false, 100);

    const slo = tracker.getSLO();
    expect(slo.availability).toBe(0.9);
    expect(slo.totalRequests).toBe(100);
    expect(slo.successCount).toBe(90);
    expect(slo.errorCount).toBe(10);
  });

  it('calculates P95 latency', () => {
    // 95 requests at 100ms, 5 at 5000ms
    for (let i = 0; i < 95; i++) tracker.record(true, 100);
    for (let i = 0; i < 5; i++) tracker.record(true, 5000);

    const slo = tracker.getSLO();
    expect(slo.latencyP95Ms).toBeGreaterThanOrEqual(100);
  });

  it('calculates error budget correctly', () => {
    // 99% target, 100 requests, 1 error = 1% error rate
    // Allowed: 1%, Actual: 1%, Budget consumed: 100%
    for (let i = 0; i < 99; i++) tracker.record(true, 100);
    tracker.record(false, 100);

    const slo = tracker.getSLO();
    expect(slo.errorBudgetRemaining).toBeCloseTo(0, 1);
  });

  it('has full budget with no errors', () => {
    for (let i = 0; i < 100; i++) tracker.record(true, 100);

    const slo = tracker.getSLO();
    expect(slo.errorBudgetRemaining).toBe(1);
  });

  it('tracks latency target compliance', () => {
    for (let i = 0; i < 80; i++) tracker.record(true, 500);   // within target
    for (let i = 0; i < 20; i++) tracker.record(true, 3000);  // over target

    const slo = tracker.getSLO();
    expect(slo.withinLatencyTarget).toBe(80);
  });

  it('clears state', () => {
    for (let i = 0; i < 50; i++) tracker.record(true, 100);
    tracker.clear();

    const slo = tracker.getSLO();
    expect(slo.totalRequests).toBe(0);
  });
});
