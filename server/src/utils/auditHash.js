import crypto from 'node:crypto';
import { env } from '../config/env.js';

export const GENESIS_HASH = '0'.repeat(64);

// The fields that are sealed, in a fixed order. A JSON array cannot be confused by a value that contains a separator.
// Ids are sealed in lower case, which is how the database returns them, so the hash is the same when written and when checked.
const id = (v) => (v == null ? null : String(v).toLowerCase());

function sealedFields(e) {
  return JSON.stringify([
    id(e.hospitalId), e.seq, e.prevHash, new Date(e.createdAt).toISOString(), id(e.userId), e.userRole,
    id(e.patientId), e.action, e.purpose ?? null, e.result, e.reason, e.ipAddress ?? null,
    // Added later, and only present when set, so entries written before they existed keep their original seal.
    ...(e.targetUserId ? [['target', id(e.targetUserId)]] : []),
    ...(e.detail ? [['detail', e.detail]] : []),
  ]);
}

// HMAC-SHA256 with a key that is not in the database: changing a row and recomputing the chain needs the key.
export function computeEntryHash(entry) {
  return crypto.createHmac('sha256', env.AUDIT_HMAC_KEY).update(sealedFields(entry)).digest('hex');
}
