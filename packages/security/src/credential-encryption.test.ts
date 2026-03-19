import { describe, it, expect } from 'vitest';
import { CredentialEncryption, generateEncryptionKey } from './credential-encryption.js';

const TEST_KEY = 'a'.repeat(64); // 32 bytes of 0xaa

describe('CredentialEncryption', () => {
  it('encrypts and decrypts a string', () => {
    const enc = new CredentialEncryption(TEST_KEY);
    const plaintext = 'my-secret-api-key-12345';
    const encrypted = enc.encrypt(plaintext);
    expect(encrypted).not.toBe(plaintext);
    expect(enc.decrypt(encrypted)).toBe(plaintext);
  });

  it('encrypts and decrypts JSON objects', () => {
    const enc = new CredentialEncryption(TEST_KEY);
    const credentials = {
      clientId: 'nordic-client',
      clientSecret: 'nordic-secret-key-2024',
      tokenUrl: 'http://localhost:3101/oauth/token',
    };
    const encrypted = enc.encryptJSON(credentials);
    const decrypted = enc.decryptJSON<typeof credentials>(encrypted);
    expect(decrypted).toEqual(credentials);
  });

  it('produces different ciphertext for same plaintext (random IV)', () => {
    const enc = new CredentialEncryption(TEST_KEY);
    const plaintext = 'test-data';
    const encrypted1 = enc.encrypt(plaintext);
    const encrypted2 = enc.encrypt(plaintext);
    expect(encrypted1).not.toBe(encrypted2);
    // But both decrypt to the same value
    expect(enc.decrypt(encrypted1)).toBe(plaintext);
    expect(enc.decrypt(encrypted2)).toBe(plaintext);
  });

  it('detects tampering (GCM auth tag)', () => {
    const enc = new CredentialEncryption(TEST_KEY);
    const encrypted = enc.encrypt('sensitive-data');
    // Tamper with the ciphertext
    const buf = Buffer.from(encrypted, 'base64');
    buf[20] = (buf[20]! ^ 0xff);
    const tampered = buf.toString('base64');
    expect(() => enc.decrypt(tampered)).toThrow();
  });

  it('rejects invalid encrypted data (too short)', () => {
    const enc = new CredentialEncryption(TEST_KEY);
    expect(() => enc.decrypt('dG9vc2hvcnQ=')).toThrow('too short');
  });

  it('rejects key that is not 64 hex chars', () => {
    expect(() => new CredentialEncryption('short')).toThrow('64 hex characters');
  });

  it('handles empty string encryption', () => {
    const enc = new CredentialEncryption(TEST_KEY);
    // Empty string has 0-length ciphertext but still has IV and tag
    const encrypted = enc.encrypt('');
    expect(enc.decrypt(encrypted)).toBe('');
  });

  it('handles unicode content', () => {
    const enc = new CredentialEncryption(TEST_KEY);
    const text = 'Contraseña: s3cr3t! 日本語テスト';
    expect(enc.decrypt(enc.encrypt(text))).toBe(text);
  });

  it('fails with wrong key', () => {
    const enc1 = new CredentialEncryption(TEST_KEY);
    const enc2 = new CredentialEncryption('b'.repeat(64));
    const encrypted = enc1.encrypt('secret');
    expect(() => enc2.decrypt(encrypted)).toThrow();
  });
});

describe('generateEncryptionKey', () => {
  it('generates a 64-char hex string', () => {
    const key = generateEncryptionKey();
    expect(key).toHaveLength(64);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
  });

  it('generates unique keys', () => {
    const key1 = generateEncryptionKey();
    const key2 = generateEncryptionKey();
    expect(key1).not.toBe(key2);
  });
});
