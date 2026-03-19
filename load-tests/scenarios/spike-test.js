import http from 'k6/http';
import { check, sleep } from 'k6';

/**
 * Spike test: Rapid ramp from 10 to 200 VUs to test autoscaling and rate limiting.
 * Usage: k6 run load-tests/scenarios/spike-test.js
 */

const RUNTIME_URL = __ENV.RUNTIME_URL || 'http://localhost:4000';
const HEADERS = { 'Content-Type': 'application/json', 'X-Tenant-ID': 'spike-test' };

export const options = {
  stages: [
    { duration: '10s', target: 10 },   // warm up
    { duration: '5s', target: 200 },    // spike!
    { duration: '60s', target: 200 },   // sustain spike
    { duration: '10s', target: 10 },    // cool down
    { duration: '15s', target: 0 },     // ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<3000'],   // P95 < 3s even under load
    http_req_failed: ['rate<0.10'],       // Allow up to 10% errors (rate limiting expected)
  },
};

export default function () {
  // Mix of endpoints to simulate real traffic patterns
  const endpoints = [
    { url: `${RUNTIME_URL}/health`, weight: 30 },
    { url: `${RUNTIME_URL}/mcp/tools`, weight: 25 },
    { url: `${RUNTIME_URL}/mcp/health`, weight: 20 },
    { url: `${RUNTIME_URL}/api/observability/slo`, weight: 15 },
    { url: `${RUNTIME_URL}/api/banks`, weight: 10 },
  ];

  // Weighted random selection
  const totalWeight = endpoints.reduce((sum, e) => sum + e.weight, 0);
  let random = Math.random() * totalWeight;
  let selected = endpoints[0];
  for (const ep of endpoints) {
    random -= ep.weight;
    if (random <= 0) { selected = ep; break; }
  }

  const res = http.get(selected.url, { headers: HEADERS });
  check(res, {
    'status is 200 or 429': (r) => r.status === 200 || r.status === 429,
  });

  // Under spike load, check that rate limiting works
  if (res.status === 429) {
    check(res, {
      'rate limit has Retry-After': (r) => r.headers['Retry-After'] !== undefined,
    });
  }

  sleep(0.1); // Minimal sleep to maximize request rate
}
