import { prisma } from '../config/prisma.js';

export function recordLoginAttempt({ email, userId, hospitalId, ipAddress, userAgent, success, failureReason }) {
  return prisma.loginAttempt.create({
    data: {
      email,
      userId: userId ?? null,
      hospitalId: hospitalId ?? null,
      ipAddress: ipAddress ?? null,
      userAgent: userAgent ? userAgent.slice(0, 255) : null,
      success,
      failureReason: failureReason ?? null,
    },
  });
}

// Failed password/email attempts for this email since `since`.
// LOCKED attempts are not counted, otherwise the lock would never expire.
export function countRecentFailures(email, since) {
  return prisma.loginAttempt.count({
    where: {
      email,
      success: false,
      failureReason: { not: 'LOCKED' },
      createdAt: { gte: since },
    },
  });
}
