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

// Reserves an attempt slot BEFORE the password is checked, so parallel requests cannot
// all slip under the limit. Returns the attempt id, or null if the email is locked.
// The advisory lock makes "count, then insert" one step per email (other emails are not blocked).
// The row starts as a failure (IN_PROGRESS) and counts towards the limit straight away.
export function reserveLoginAttempt({ email, ipAddress, userAgent, since, maxFailures }) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${email}))`;

    // LOCKED rows are not counted, otherwise the lock would never expire.
    const failures = await tx.loginAttempt.count({
      where: { email, success: false, failureReason: { not: 'LOCKED' }, createdAt: { gte: since } },
    });
    if (failures >= maxFailures) return null;

    const attempt = await tx.loginAttempt.create({
      data: {
        email,
        ipAddress: ipAddress ?? null,
        userAgent: userAgent ? userAgent.slice(0, 255) : null,
        success: false,
        failureReason: 'IN_PROGRESS',
      },
      select: { id: true },
    });
    return attempt.id;
  });
}

// Fills in the real result once the password has been checked.
export function finishLoginAttempt(id, { userId, hospitalId, success, failureReason }) {
  return prisma.loginAttempt.update({
    where: { id },
    data: {
      userId: userId ?? null,
      hospitalId: hospitalId ?? null,
      success,
      failureReason: failureReason ?? null,
    },
  });
}
