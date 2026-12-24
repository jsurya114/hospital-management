import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const ISSUER = 'hospital-platform';
const AUDIENCE = 'hospital-platform-api';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// The access token carries only what the middleware needs. sid links it to a Session so it can be revoked.
export function signAccessToken({ userId, role, hospitalId, sessionId }) {
  if (!userId || !role || !hospitalId || !sessionId) {
    throw new Error('signAccessToken: userId, role, hospitalId and sessionId are required');
  }
  return jwt.sign({ role, hospitalId, sid: sessionId }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
}

// Throws if the token is expired, tampered with, or signed with another algorithm.
export function verifyAccessToken(token) {
  const claims = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
    issuer: ISSUER,
    audience: AUDIENCE,
  });
  if (!claims.sub || !claims.role || !claims.hospitalId || !claims.sid) {
    throw new Error('Access token is missing required claims');
  }
  return claims;
}

// Random 256-bit value (refresh tokens, registration links). Only its hash is stored in the database.
export function generateRandomToken() {
  return crypto.randomBytes(32).toString('base64url');
}

// Safe for high-entropy random tokens (no salt or slow hash needed).
export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}
