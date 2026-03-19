import http from 'k6/http';
import { check, sleep } from 'k6';

/**
 * Smoke test: Health endpoints for all mock banks + MCP runtime.
 * Usage: k6 run load-tests/scenarios/health-check.js
 */

const RUNTIME_URL = __ENV.RUNTIME_URL || 'http://localhost:4000';
const BANK_PORTS = [3101, 3102, 3103, 3104, 3105, 3106, 3107, 3108, 3109, 3110];

export const options = {
  stages: [
    { duration: '10s', target: 5 },   // ramp up
    { duration: '30s', target: 5 },   // sustain
    { duration: '5s', target: 0 },    // ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],   // P95 < 500ms
    http_req_failed: ['rate<0.01'],     // Error rate < 1%
  },
};

export default function () {
  // Check MCP runtime health
  const runtimeRes = http.get(`${RUNTIME_URL}/health`);
  check(runtimeRes, {
    'runtime health 200': (r) => r.status === 200,
    'runtime health < 200ms': (r) => r.timings.duration < 200,
  });

  // Check MCP tools endpoint
  const toolsRes = http.get(`${RUNTIME_URL}/mcp/tools`);
  check(toolsRes, {
    'tools endpoint 200': (r) => r.status === 200,
  });

  // Check a random mock bank health
  const port = BANK_PORTS[Math.floor(Math.random() * BANK_PORTS.length)];
  const bankRes = http.get(`http://localhost:${port}/health`);
  check(bankRes, {
    'bank health 200': (r) => r.status === 200,
  });

  sleep(1);
}
