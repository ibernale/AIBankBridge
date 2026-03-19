/**
 * SSRF protection for the Discovery Agent.
 * Validates URLs before fetching to prevent access to internal networks,
 * cloud metadata endpoints, and localhost services.
 */

const BLOCKED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
  'metadata.google.internal',
  'metadata.goog',
]);

const PRIVATE_IP_RANGES = [
  { start: parseIP('10.0.0.0'), end: parseIP('10.255.255.255') },       // 10.0.0.0/8
  { start: parseIP('172.16.0.0'), end: parseIP('172.31.255.255') },     // 172.16.0.0/12
  { start: parseIP('192.168.0.0'), end: parseIP('192.168.255.255') },   // 192.168.0.0/16
  { start: parseIP('169.254.0.0'), end: parseIP('169.254.255.255') },   // Link-local
  { start: parseIP('100.64.0.0'), end: parseIP('100.127.255.255') },    // Shared address space
  { start: parseIP('0.0.0.0'), end: parseIP('0.255.255.255') },         // "This" network
];

function parseIP(ip: string): number {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(p => p === undefined || isNaN(p))) return 0;
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

function isPrivateIP(ip: string): boolean {
  // Handle IPv6 loopback
  if (ip === '::1' || ip === '[::1]') return true;

  const numeric = parseIP(ip);
  if (numeric === 0) return true;

  return PRIVATE_IP_RANGES.some(range => numeric >= range.start && numeric <= range.end);
}

export class SSRFError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SSRFError';
  }
}

export function validateUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SSRFError(`Invalid URL: ${rawUrl}`);
  }

  // Only allow http and https
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SSRFError(`Blocked protocol: ${url.protocol} (only http/https allowed)`);
  }

  // Block known internal hostnames
  const hostname = url.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(hostname)) {
    throw new SSRFError(`Blocked hostname: ${hostname}`);
  }

  // Block AWS/GCP/Azure metadata endpoints
  if (hostname === '169.254.169.254' || hostname.endsWith('.internal')) {
    throw new SSRFError(`Blocked metadata endpoint: ${hostname}`);
  }

  // Check if hostname is an IP address and if it's private
  const ipMatch = hostname.match(/^(\d{1,3}\.){3}\d{1,3}$/);
  if (ipMatch && isPrivateIP(hostname)) {
    throw new SSRFError(`Blocked private IP: ${hostname}`);
  }

  // Block non-standard ports commonly used for internal services
  // Allow: 80, 443, 3000-3999 (dev), 4000-4999 (dev), 8000-8999, 9000-9999
  const port = url.port ? parseInt(url.port) : (url.protocol === 'https:' ? 443 : 80);
  const allowedPortRanges = [
    [80, 80], [443, 443], [3000, 3999], [4000, 4999], [8000, 8999], [9000, 9999],
  ];
  const portAllowed = allowedPortRanges.some(([min, max]) => port >= min! && port <= max!);

  if (!portAllowed) {
    throw new SSRFError(`Blocked port: ${port}`);
  }

  return url;
}

/**
 * For development/testing, allow localhost connections to mock banks.
 * This should be disabled in production via ALLOW_LOCALHOST=false.
 */
export function validateUrlWithDevMode(rawUrl: string): URL {
  const allowLocalhost = process.env['ALLOW_LOCALHOST'] === 'true' ||
    process.env['NODE_ENV'] === 'development' ||
    process.env['NODE_ENV'] === undefined;

  if (allowLocalhost) {
    // In dev mode, just validate URL format
    try {
      return new URL(rawUrl);
    } catch {
      throw new SSRFError(`Invalid URL: ${rawUrl}`);
    }
  }

  return validateUrl(rawUrl);
}
