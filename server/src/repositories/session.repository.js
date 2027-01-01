import { prisma } from '../config/prisma.js';

export function createSession({ userId, refreshTokenHash, expiresAt, ipAddress, userAgent }) {
  return prisma.session.create({
    data: {
      userId,
      refreshTokenHash,
      expiresAt,
      ipAddress: ipAddress ?? null,
      userAgent: userAgent ? userAgent.slice(0, 255) : null,
    },
    select: { id: true },
  });
}

// Finds the session whose CURRENT refresh token has this hash.
export function findSessionByTokenHash(tokenHash) {
  return prisma.session.findUnique({
    where: { refreshTokenHash: tokenHash },
    select: {
      id: true,
      expiresAt: true,
      revokedAt: true,
      user: {
        select: {
          id: true, hospitalId: true, name: true, email: true, role: true, status: true,
          department: { select: { name: true } },
        },
      },
    },
  });
}

// If this hash belongs to an OLD (already replaced) token, returns its session id.
export async function findSessionIdByOldTokenHash(tokenHash) {
  const row = await prisma.refreshTokenHistory.findUnique({
    where: { tokenHash },
    select: { sessionId: true },
  });
  return row?.sessionId ?? null;
}

// Replaces the current hash and records the old one in history, in ONE transaction.
// Returns true if this request won; if two requests rotate the same token at once, only one gets true.
export function rotateSessionToken({ sessionId, oldHash, newHash, ipAddress }) {
  return prisma.$transaction(async (tx) => {
    const result = await tx.session.updateMany({
      where: { id: sessionId, refreshTokenHash: oldHash, revokedAt: null },
      data: { refreshTokenHash: newHash, lastUsedAt: new Date(), ipAddress: ipAddress ?? null },
    });
    if (result.count !== 1) return false;

    await tx.refreshTokenHistory.create({ data: { sessionId, tokenHash: oldHash } });
    return true;
  });
}

export function revokeSession(sessionId) {
  return prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// Used on every authenticated request. Role, hospital and status come from the database,
// never only from the token, so changes (rejection, role change) apply immediately.
export function findSessionWithUser(sessionId) {
  return prisma.session.findUnique({
    where: { id: sessionId },
    select: {
      userId: true,
      revokedAt: true,
      expiresAt: true,
      user: {
        select: {
          id: true, hospitalId: true, name: true, email: true, role: true, status: true, departmentId: true,
          department: { select: { name: true } },
        },
      },
    },
  });
}
