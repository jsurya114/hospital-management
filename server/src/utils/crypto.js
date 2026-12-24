import crypto from 'node:crypto';
import { env } from '../config/env.js';

const KEY = Buffer.from(env.MFA_ENCRYPTION_KEY, 'base64');

// AES-256-GCM: encrypts AND detects tampering. A fresh random IV is used every time.
// `context` (the user id) is authenticated too, so a secret copied to another user's row fails to decrypt.
// Stored as "v1:iv:authTag:ciphertext" (base64 parts).
export function encryptSecret(plainText, context) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join(':');
}

export function decryptSecret(stored, context) {
  const [version, iv, tag, data] = stored.split(':');
  if (version !== 'v1') throw new Error('Unknown secret format');
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64'));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}
