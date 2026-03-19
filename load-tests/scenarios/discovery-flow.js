import http from 'k6/http';
import { check, sleep, group } from 'k6';

/**
 * Discovery flow: List banks -> Fetch OpenAPI spec -> Verify endpoints.
 * Simulates a typical user discovering bank APIs through BankBridge.
 * Usage: k6 run load-tests/scenarios/discovery-flow.js
 */

const RUNTIME_URL = __ENV.RUNTIME_URL || 'http://localhost:4000';
const BANK_PORTS = [3101, 3102, 3103, 3104, 3105, 3106, 3107, 3108, 3109, 3110];
const HEADERS = { 'Content-Type': 'application/json', 'X-Tenant-ID': 'load-test' };

export const options = {
  stages: [
    { duration: '15s', target: 10 },
    { duration: '60s', target: 10 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<2000'],  // P95 < 2s (discovery involves spec parsing)
    http_req_failed: ['rate<0.05'],      // Error rate < 5%
    'group_duration{group:::Discovery Flow}': ['p(95)<5000'],
  },
};

export default function () {
  group('Discovery Flow', function () {
    // Step 1: List existing banks
    const banksRes = http.get(`${RUNTIME_URL}/api/banks`, { headers: HEADERS });
    check(banksRes, {
      'list banks 200': (r) => r.status === 200,
    });

    // Step 2: Fetch a random bank's OpenAPI spec
    const port = BANK_PORTS[Math.floor(Math.random() * BANK_PORTS.length)];
    const specRes = http.get(`http://localhost:${port}/openapi.json`);
    check(specRes, {
      'openapi spec 200': (r) => r.status === 200,
      'spec has info.title': (r) => {
        try { return JSON.parse(r.body).info.title !== undefined; } catch { return false; }
      },
    });

    // Step 3: Check MCP tools available
    const toolsRes = http.get(`${RUNTIME_URL}/mcp/tools`, { headers: HEADERS });
    check(toolsRes, {
      'tools list 200': (r) => r.status === 200,
    });

    // Step 4: Check bank health
    const healthRes = http.get(`http://localhost:${port}/health`);
    check(healthRes, {
      'bank health ok': (r) => r.status === 200,
    });
  });

  sleep(2);
}
