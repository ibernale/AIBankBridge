import { describe, it, expect, vi, afterEach } from 'vitest';
import { validateUrl, validateUrlWithDevMode, SSRFError } from './url-validator.js';

describe('validateUrl', () => {
  it('allows valid HTTPS URLs', () => {
    const result = validateUrl('https://api.bank.com/openapi.json');
    expect(result).toBeInstanceOf(URL);
    expect(result.hostname).toBe('api.bank.com');
  });

  it('allows valid HTTP URLs', () => {
    const result = validateUrl('http://api.bank.com/spec.yaml');
    expect(result).toBeInstanceOf(URL);
    expect(result.protocol).toBe('http:');
  });

  it('blocks localhost', () => {
    expect(() => validateUrl('https://localhost/api')).toThrow(SSRFError);
  });

  it('blocks 127.0.0.1', () => {
    expect(() => validateUrl('https://127.0.0.1/api')).toThrow(SSRFError);
  });

  it('blocks 0.0.0.0', () => {
    expect(() => validateUrl('https://0.0.0.0/api')).toThrow(SSRFError);
  });

  it('blocks ::1', () => {
    expect(() => validateUrl('https://[::1]/api')).toThrow(SSRFError);
  });

  it('blocks 169.254.169.254 (AWS metadata)', () => {
    expect(() => validateUrl('http://169.254.169.254/latest/meta-data/')).toThrow(SSRFError);
  });

  it('blocks 10.0.0.1 (private range)', () => {
    expect(() => validateUrl('https://10.0.0.1/api')).toThrow(SSRFError);
  });

  it('blocks 172.16.0.1 (private range)', () => {
    expect(() => validateUrl('https://172.16.0.1/api')).toThrow(SSRFError);
  });

  it('blocks 192.168.1.1 (private range)', () => {
    expect(() => validateUrl('https://192.168.1.1/api')).toThrow(SSRFError);
  });

  it('blocks ftp:// protocol', () => {
    expect(() => validateUrl('ftp://files.bank.com/spec.yaml')).toThrow(SSRFError);
  });

  it('blocks file:// protocol', () => {
    expect(() => validateUrl('file:///etc/passwd')).toThrow(SSRFError);
  });

  it('throws SSRFError with correct name', () => {
    try {
      validateUrl('https://localhost/api');
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(SSRFError);
      expect((err as SSRFError).name).toBe('SSRFError');
    }
  });

  it('blocks metadata.google.internal', () => {
    expect(() => validateUrl('http://metadata.google.internal/computeMetadata/v1/')).toThrow(SSRFError);
  });

  it('blocks invalid URLs', () => {
    expect(() => validateUrl('not-a-url')).toThrow(SSRFError);
  });

  it('blocks blocked ports', () => {
    expect(() => validateUrl('https://api.bank.com:22/api')).toThrow(SSRFError);
  });

  it('allows standard HTTPS port 443', () => {
    const result = validateUrl('https://api.bank.com:443/api');
    expect(result).toBeInstanceOf(URL);
  });

  it('allows dev port ranges (3000-3999)', () => {
    const result = validateUrl('https://api.bank.com:3000/api');
    expect(result).toBeInstanceOf(URL);
  });

  it('allows port range 8000-8999', () => {
    const result = validateUrl('https://api.bank.com:8080/api');
    expect(result).toBeInstanceOf(URL);
  });

  it('blocks hostnames ending in .internal', () => {
    expect(() => validateUrl('http://some-service.internal/api')).toThrow(SSRFError);
  });
});

describe('validateUrlWithDevMode', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('allows localhost when NODE_ENV=development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ALLOW_LOCALHOST', '');

    const result = validateUrlWithDevMode('http://localhost:3000/api');
    expect(result).toBeInstanceOf(URL);
    expect(result.hostname).toBe('localhost');
  });

  it('blocks localhost when ALLOW_LOCALHOST=false and NODE_ENV=production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOW_LOCALHOST', 'false');

    expect(() => validateUrlWithDevMode('http://localhost:3000/api')).toThrow(SSRFError);
  });

  it('allows localhost when ALLOW_LOCALHOST=true regardless of NODE_ENV', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOW_LOCALHOST', 'true');

    const result = validateUrlWithDevMode('http://localhost:3000/api');
    expect(result).toBeInstanceOf(URL);
  });

  it('still rejects invalid URLs in dev mode', () => {
    vi.stubEnv('NODE_ENV', 'development');

    expect(() => validateUrlWithDevMode('not-a-url')).toThrow(SSRFError);
  });
});
