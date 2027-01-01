import crypto from 'node:crypto';
import { env } from '../config/env.js';

export const GENESIS_HASH = '0'.repeat(64);

// The fields that are sealed, in a fixed order. A JSON array cannot be confused by a value that contains a separator.
function sealedFields(e) {
  return JSON.stringify([
    e.hospitalId, e.seq, e.prevHash, new Date(e.createdAt).toISOString(), e.userId, e.userRole,
    e.patientId ?? null, e.action, e.purpose ?? null, e.result, e.reason, e.ipAddress ?? null,
  ]);
}

// HMAC-SHA256 with a key that is not in the database: changing a row and recomputing the chain needs the key.
export function computeEntryHash(entry) {
  return crypto.createHmac('sha256', env.AUDIT_HMAC_KEY).update(sealedFields(entry)).digest('hex');
}
