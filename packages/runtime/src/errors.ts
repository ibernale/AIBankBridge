/**
 * BankBridge error taxonomy.
 * All errors extend BankBridgeError for consistent handling, logging, and HTTP mapping.
 */

export class BankBridgeError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;

  constructor(message: string, code: string, statusCode: number, details?: Record<string, unknown>) {
    super(message);
    this.name = 'BankBridgeError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }

  toJSON(): Record<string, unknown> {
    return {
      error: this.name,
      code: this.code,
      message: this.message,
      statusCode: this.statusCode,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

// --- Authentication & Security ---

export class BankAuthError extends BankBridgeError {
  constructor(bankId: string, reason: string, details?: Record<string, unknown>) {
    super(`Authentication failed for bank '${bankId}': ${reason}`, 'BANK_AUTH_ERROR', 401, { bankId, ...details });
    this.name = 'BankAuthError';
  }
}

export class TokenExpiredError extends BankBridgeError {
  constructor(bankId: string) {
    super(`Token expired for bank '${bankId}'`, 'TOKEN_EXPIRED', 401, { bankId });
    this.name = 'TokenExpiredError';
  }
}

// --- Connector Errors ---

export class ConnectorNotFoundError extends BankBridgeError {
  constructor(toolName: string, bankId?: string) {
    const msg = bankId
      ? `No connector for tool '${toolName}' with bank '${bankId}'`
      : `No connectors registered for tool '${toolName}'`;
    super(msg, 'CONNECTOR_NOT_FOUND', 404, { toolName, bankId });
    this.name = 'ConnectorNotFoundError';
  }
}

export class ConnectorUnavailableError extends BankBridgeError {
  constructor(toolName: string, bankId: string, status: string) {
    super(`Connector for '${toolName}' bank '${bankId}' is ${status}`, 'CONNECTOR_UNAVAILABLE', 503, { toolName, bankId, status });
    this.name = 'ConnectorUnavailableError';
  }
}

// --- Execution Errors ---

export class OrchestrationError extends BankBridgeError {
  constructor(toolName: string, bankId: string, step: number, reason: string) {
    super(`Orchestration failed at step ${step} for '${toolName}' (${bankId}): ${reason}`, 'ORCHESTRATION_ERROR', 502, { toolName, bankId, step });
    this.name = 'OrchestrationError';
  }
}

export class FieldMappingError extends BankBridgeError {
  constructor(field: string, reason: string, details?: Record<string, unknown>) {
    super(`Field mapping error for '${field}': ${reason}`, 'FIELD_MAPPING_ERROR', 422, { field, ...details });
    this.name = 'FieldMappingError';
  }
}

export class BankApiError extends BankBridgeError {
  constructor(bankId: string, endpoint: string, httpStatus: number, bankMessage?: string) {
    super(`Bank API error from '${bankId}' at ${endpoint}: HTTP ${httpStatus}`, 'BANK_API_ERROR', 502, { bankId, endpoint, httpStatus, bankMessage });
    this.name = 'BankApiError';
  }
}

export class ConnectorTimeoutError extends BankBridgeError {
  constructor(toolName: string, bankId: string, timeoutMs: number) {
    super(`Connector timed out after ${timeoutMs}ms for '${toolName}' (${bankId})`, 'CONNECTOR_TIMEOUT', 504, { toolName, bankId, timeoutMs });
    this.name = 'ConnectorTimeoutError';
  }
}

// --- Discovery Errors ---

export class DiscoveryError extends BankBridgeError {
  constructor(bankName: string, reason: string) {
    super(`Discovery failed for '${bankName}': ${reason}`, 'DISCOVERY_ERROR', 500, { bankName });
    this.name = 'DiscoveryError';
  }
}

export class SSRFBlockedError extends BankBridgeError {
  constructor(url: string) {
    super(`SSRF blocked: ${url}`, 'SSRF_BLOCKED', 400, { url });
    this.name = 'SSRFBlockedError';
  }
}

// --- Validation ---

export class ValidationError extends BankBridgeError {
  constructor(details: Array<{ path: string; message: string }>) {
    super('Request validation failed', 'VALIDATION_ERROR', 400, { validationErrors: details });
    this.name = 'ValidationError';
  }
}

/**
 * Helper to check if an error is a BankBridgeError
 */
export function isBankBridgeError(error: unknown): error is BankBridgeError {
  return error instanceof BankBridgeError;
}
