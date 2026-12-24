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

// Matches the current token hash OR the previous one (the previous one means "token reuse").
export function findSessionByTokenHash(tokenHash) {
  return prisma.session.findFirst({
    where: { OR: [{ refreshTokenHash: tokenHash }, { previousRefreshTokenHash: tokenHash }] },
    select: {
      id: true,
      refreshTokenHash: true,
      previousRefreshTokenHash: true,
      expiresAt: true,
      revokedAt: true,
      user: { select: { id: true, hospitalId: true, name: true, email: true, role: true, status: true } },
    },
  });
}

// Swaps in the new hash only if the old one is still current. Returns true if it won.
// If two requests rotate the same token at once, only one gets true.
export async function rotateSessionToken({ sessionId, oldHash, newHash, ipAddress }) {
  const result = await prisma.session.updateMany({
    where: { id: sessionId, refreshTokenHash: oldHash, revokedAt: null },
    data: {
      refreshTokenHash: newHash,
      previousRefreshTokenHash: oldHash,
      lastUsedAt: new Date(),
      ipAddress: ipAddress ?? null,
    },
  });
  return result.count === 1;
}

export function revokeSession(sessionId) {
  return prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
