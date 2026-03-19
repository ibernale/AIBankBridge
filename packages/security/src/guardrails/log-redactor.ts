const SENSITIVE_FIELDS = new Set([
  'password', 'secret', 'token', 'apikey', 'api_key', 'apiKey',
  'credential', 'credentials', 'authorization', 'auth',
  'ssn', 'iban', 'cardnumber', 'card_number', 'cardNumber',
  'accountnumber', 'account_number', 'accountNumber',
  'clientsecret', 'client_secret', 'clientSecret',
  'privatekey', 'private_key', 'privateKey',
  'refreshtoken', 'refresh_token', 'refreshToken',
  'accesstoken', 'access_token', 'accessToken',
  'encryptionkey', 'encryption_key', 'encryptionKey',
]);

/**
 * Deep-clone an object and mask sensitive field values.
 * Use before logging or storing in audit trails.
 */
export function redactForLogging(data: unknown): unknown {
  if (data === null || data === undefined) return data;
  if (typeof data !== 'object') return data;

  if (Array.isArray(data)) {
    return data.map(item => redactForLogging(item));
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (SENSITIVE_FIELDS.has(key.toLowerCase())) {
      result[key] = typeof value === 'string' ? `[REDACTED:${value.length}chars]` : '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      result[key] = redactForLogging(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}
