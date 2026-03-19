import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import pino from 'pino';

const logger = pino({ name: 'credential-encryption', level: process.env['LOG_LEVEL'] ?? 'info' });

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;
const KEY_LENGTH = 32;

/**
 * AES-256-GCM encryption for sensitive credential storage.
 *
 * The encryption key must be provided via BANKBRIDGE_ENCRYPTION_KEY env var
 * as a 64-character hex string (32 bytes).
 *
 * Encrypted format: base64(iv + ciphertext + authTag)
 * - iv: 16 bytes
 * - ciphertext: variable
 * - authTag: 16 bytes (GCM authentication tag)
 */
export class CredentialEncryption {
  private readonly key: Buffer;

  constructor(hexKey?: string) {
    const keyHex = hexKey ?? process.env['BANKBRIDGE_ENCRYPTION_KEY'];
    if (!keyHex) {
      throw new Error(
        'BANKBRIDGE_ENCRYPTION_KEY not set. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
      );
    }
    if (keyHex.length !== 64) {
      throw new Error('BANKBRIDGE_ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)');
    }
    this.key = Buffer.from(keyHex, 'hex');
    if (this.key.length !== KEY_LENGTH) {
      throw new Error('Invalid encryption key');
    }
  }

  /**
   * Encrypt a plaintext string. Returns a base64-encoded string containing
   * the IV, ciphertext, and GCM auth tag.
   */
  encrypt(plaintext: string): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);

    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);

    const authTag = cipher.getAuthTag();

    // Format: iv + ciphertext + authTag
    const combined = Buffer.concat([iv, encrypted, authTag]);
    return combined.toString('base64');
  }

  /**
   * Decrypt a base64-encoded encrypted string.
   * Verifies the GCM auth tag to ensure integrity.
   */
  decrypt(encryptedBase64: string): string {
    const combined = Buffer.from(encryptedBase64, 'base64');

    if (combined.length < IV_LENGTH + TAG_LENGTH) {
      throw new Error('Invalid encrypted data: too short');
    }

    const iv = combined.subarray(0, IV_LENGTH);
    const authTag = combined.subarray(combined.length - TAG_LENGTH);
    const ciphertext = combined.subarray(IV_LENGTH, combined.length - TAG_LENGTH);

    const decipher = createDecipheriv(ALGORITHM, this.key, iv);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);

    return decrypted.toString('utf8');
  }

  /**
   * Encrypt a JSON object (e.g., SecurityCredentials).
   */
  encryptJSON(data: Record<string, unknown>): string {
    return this.encrypt(JSON.stringify(data));
  }

  /**
   * Decrypt a JSON object.
   */
  decryptJSON<T = Record<string, unknown>>(encryptedBase64: string): T {
    const json = this.decrypt(encryptedBase64);
    return JSON.parse(json) as T;
  }
}

/**
 * Lazy singleton — only created when first used, fails gracefully
 * if encryption key is not set.
 */
let _instance: CredentialEncryption | null = null;

export function getEncryption(): CredentialEncryption {
  if (!_instance) {
    _instance = new CredentialEncryption();
  }
  return _instance;
}

/**
 * Check if encryption is available (key is configured).
 */
export function isEncryptionAvailable(): boolean {
  try {
    getEncryption();
    return true;
  } catch {
    return false;
  }
}

/**
 * Generate a new random encryption key (for setup).
 */
export function generateEncryptionKey(): string {
  return randomBytes(KEY_LENGTH).toString('hex');
}
