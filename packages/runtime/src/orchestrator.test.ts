import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Orchestrator } from './orchestrator.js';
import type { StepProgressEvent } from './orchestrator.js';
import type { BankExecutionPlan } from '@bankbridge/builder';
import type { SecurityCredentials } from '@bankbridge/security';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const CREDS: SecurityCredentials = {
  apiKey: 'test-key',
  clientId: 'cid',
  clientSecret: 'csec',
};

function makePlan(overrides: Partial<BankExecutionPlan> = {}): BankExecutionPlan {
  return {
    bankId: 'test-bank',
    bankName: 'Test Bank',
    fieldMappings: [],
    securityConfig: { type: 'api_key', credentials: {} },
    steps: [
      {
        order: 1,
        endpointPath: 'https://api.testbank.com/accounts',
        method: 'GET',
        description: 'List accounts',
        inputMapping: {},
        outputMapping: { accounts: 'accounts' },
      },
    ],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Helpers: mock fetch
// ---------------------------------------------------------------------------

function mockFetchOk(data: unknown, status = 200) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : `HTTP ${status}`,
    json: vi.fn().mockResolvedValue(data),
  });
}

function mockFetchFail(status = 500) {
  return vi.fn().mockResolvedValue({
    ok: false,
    status,
    statusText: `HTTP ${status}`,
    json: vi.fn().mockResolvedValue({ error: 'server error' }),
  });
}

// ---------------------------------------------------------------------------
// Basic execution
// ---------------------------------------------------------------------------

describe('Orchestrator.execute — basic', () => {
  let orch: Orchestrator;

  beforeEach(() => {
    orch = new Orchestrator();
  });

  it('returns success when HTTP call succeeds', async () => {
    vi.stubGlobal('fetch', mockFetchOk({ accounts: [{ id: 'a1' }] }));
    const result = await orch.execute(makePlan(), {}, CREDS);
    expect(result.success).toBe(true);
    expect(result.bankId).toBe('test-bank');
    vi.unstubAllGlobals();
  });

  it('returns failure when HTTP call returns 4xx (no retry)', async () => {
    const fetchMock = mockFetchFail(404);
    vi.stubGlobal('fetch', fetchMock);
    const result = await orch.execute(makePlan(), {}, CREDS);
    expect(result.success).toBe(false);
    expect(result.steps![0]!.statusCode).toBe(404);
    // 4xx → no retries, fetch called exactly once
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('retries up to 2 times on 5xx then returns failure', async () => {
    const fetchMock = mockFetchFail(503);
    vi.stubGlobal('fetch', fetchMock);
    const result = await orch.execute(makePlan(), {}, CREDS);
    expect(result.success).toBe(false);
    // 1 initial + 2 retries = 3 total calls
    expect(fetchMock).toHaveBeenCalledTimes(3);
    vi.unstubAllGlobals();
  });

  it('succeeds on second attempt (retry recovery)', async () => {
    let callCount = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount < 2) {
        return { ok: false, status: 503, statusText: 'Service Unavailable', json: async () => ({}) };
      }
      return { ok: true, status: 200, statusText: 'OK', json: async () => ({ accounts: [] }) };
    }));
    const result = await orch.execute(makePlan(), {}, CREDS);
    expect(result.success).toBe(true);
    expect(callCount).toBe(2);
    vi.unstubAllGlobals();
  });

  it('accepts correlationId as string (backward compat)', async () => {
    vi.stubGlobal('fetch', mockFetchOk({ ok: true }));
    const result = await orch.execute(makePlan(), {}, CREDS, 'cid-abc');
    expect(result.success).toBe(true);
    vi.unstubAllGlobals();
  });
});

// ---------------------------------------------------------------------------
// Streaming — onStepProgress callback
// ---------------------------------------------------------------------------

describe('Orchestrator.execute — streaming / onStepProgress', () => {
  let orch: Orchestrator;

  beforeEach(() => {
    orch = new Orchestrator();
  });

  it('emits step:start before executing each step', async () => {
    vi.stubGlobal('fetch', mockFetchOk({ accounts: [] }));
    const events: StepProgressEvent[] = [];
    await orch.execute(makePlan(), {}, CREDS, { onStepProgress: e => events.push(e) });

    const starts = events.filter(e => e.type === 'step:start');
    expect(starts).toHaveLength(1);
    expect(starts[0]!.stepOrder).toBe(1);
    expect(starts[0]!.bankId).toBe('test-bank');
    vi.unstubAllGlobals();
  });

  it('emits step:complete on successful step', async () => {
    vi.stubGlobal('fetch', mockFetchOk({ accounts: [] }));
    const events: StepProgressEvent[] = [];
    await orch.execute(makePlan(), {}, CREDS, { onStepProgress: e => events.push(e) });

    const complete = events.find(e => e.type === 'step:complete');
    expect(complete).toBeDefined();
    expect(complete!.success).toBe(true);
    expect(complete!.latencyMs).toBeGreaterThanOrEqual(0);
    vi.unstubAllGlobals();
  });

  it('emits step:error on failed step (4xx)', async () => {
    vi.stubGlobal('fetch', mockFetchFail(422));
    const events: StepProgressEvent[] = [];
    await orch.execute(makePlan(), {}, CREDS, { onStepProgress: e => events.push(e) });

    const errEvt = events.find(e => e.type === 'step:error');
    expect(errEvt).toBeDefined();
    expect(errEvt!.success).toBe(false);
    vi.unstubAllGlobals();
  });

  it('emits step:retry for each retry attempt on 5xx', async () => {
    vi.stubGlobal('fetch', mockFetchFail(502));
    const events: StepProgressEvent[] = [];
    await orch.execute(makePlan(), {}, CREDS, { onStepProgress: e => events.push(e) });

    const retries = events.filter(e => e.type === 'step:retry');
    expect(retries).toHaveLength(2); // MAX_RETRIES = 2
    expect(retries[0]!.retryAttempt).toBe(1);
    expect(retries[1]!.retryAttempt).toBe(2);
    vi.unstubAllGlobals();
  });

  it('emits execution:complete at the end of a successful run', async () => {
    vi.stubGlobal('fetch', mockFetchOk({ result: 'ok' }));
    const events: StepProgressEvent[] = [];
    await orch.execute(makePlan(), {}, CREDS, { onStepProgress: e => events.push(e) });

    const done = events.at(-1)!;
    expect(done.type).toBe('execution:complete');
    expect(done.success).toBe(true);
    vi.unstubAllGlobals();
  });

  it('events arrive in order: start → complete → execution:complete', async () => {
    vi.stubGlobal('fetch', mockFetchOk({ data: 1 }));
    const types: StepProgressEvent['type'][] = [];
    await orch.execute(makePlan(), {}, CREDS, { onStepProgress: e => types.push(e.type) });

    expect(types).toEqual(['step:start', 'step:complete', 'execution:complete']);
    vi.unstubAllGlobals();
  });

  it('no onStepProgress: executes without errors (backward compat)', async () => {
    vi.stubGlobal('fetch', mockFetchOk({ data: 1 }));
    const result = await orch.execute(makePlan(), {}, CREDS);
    expect(result.success).toBe(true);
    vi.unstubAllGlobals();
  });

  it('emits events for each step in a multi-step plan', async () => {
    vi.stubGlobal('fetch', mockFetchOk({ id: 'u1', balance: 100 }));
    const multiPlan = makePlan({
      steps: [
        { order: 1, endpointPath: 'https://bank.com/auth', method: 'POST', description: 'Auth', inputMapping: {}, outputMapping: { id: 'userId' } },
        { order: 2, endpointPath: 'https://bank.com/balance', method: 'GET', description: 'Balance', inputMapping: {}, outputMapping: { balance: 'amount' } },
      ],
    });
    const types: StepProgressEvent['type'][] = [];
    await orch.execute(multiPlan, {}, CREDS, { onStepProgress: e => types.push(e.type) });

    expect(types.filter(t => t === 'step:start')).toHaveLength(2);
    expect(types.filter(t => t === 'step:complete')).toHaveLength(2);
    expect(types.at(-1)).toBe('execution:complete');
    vi.unstubAllGlobals();
  });
});

// ---------------------------------------------------------------------------
// Condition evaluation
// ---------------------------------------------------------------------------

describe('Orchestrator — step conditions', () => {
  let orch: Orchestrator;

  beforeEach(() => {
    orch = new Orchestrator();
  });

  it('skips step when condition is not met (prior step result missing field)', async () => {
    vi.stubGlobal('fetch', mockFetchOk({ status: 'pending' }));
    const plan = makePlan({
      steps: [
        { order: 1, endpointPath: 'https://bank.com/pay', method: 'POST', description: 'Pay', inputMapping: {}, outputMapping: { status: 'status' } },
        { order: 2, endpointPath: 'https://bank.com/confirm', method: 'POST', description: 'Confirm', inputMapping: {}, outputMapping: {}, condition: "data.status === 'requires_confirmation'" },
      ],
    });
    const events: StepProgressEvent[] = [];
    const result = await orch.execute(plan, {}, CREDS, { onStepProgress: e => events.push(e) });
    // Step 2 should be skipped (status is 'pending', not 'requires_confirmation')
    const starts = events.filter(e => e.type === 'step:start');
    expect(starts).toHaveLength(1); // only step 1 started
    expect(result.success).toBe(true);
    vi.unstubAllGlobals();
  });

  it('skips step when dependency step failed', async () => {
    vi.stubGlobal('fetch', mockFetchFail(400));
    const plan = makePlan({
      steps: [
        { order: 1, endpointPath: 'https://bank.com/auth', method: 'POST', description: 'Auth', inputMapping: {}, outputMapping: {} },
        { order: 2, endpointPath: 'https://bank.com/data', method: 'GET', description: 'Data', inputMapping: {}, outputMapping: {}, dependsOn: 1 },
      ],
    });
    const result = await orch.execute(plan, {}, CREDS);
    // Step 1 fails (400), step 2 is skipped, overall fails
    expect(result.success).toBe(false);
    vi.unstubAllGlobals();
  });
});
