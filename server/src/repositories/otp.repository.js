import { prisma } from '../config/prisma.js';

const challengeSelect = {
  id: true,
  codeHash: true,
  codeSentAt: true,
  attempts: true,
  resendCount: true,
  expiresAt: true,
  usedAt: true,
  user: {
    select: {
      id: true, hospitalId: true, name: true, email: true, role: true, status: true,
      department: { select: { name: true } },
    },
  },
};

// A new challenge replaces any older unused ones for this user.
export async function createChallenge({ id, userId, tokenHash, codeHash, codeSentAt, expiresAt }) {
  await prisma.$transaction([
    prisma.loginChallenge.deleteMany({ where: { userId, usedAt: null } }),
    prisma.loginChallenge.create({ data: { id, userId, tokenHash, codeHash, codeSentAt, expiresAt } }),
  ]);
}

export function findChallenge(tokenHash) {
  return prisma.loginChallenge.findUnique({ where: { tokenHash }, select: challengeSelect });
}

export function deleteChallenge(id) {
  return prisma.loginChallenge.deleteMany({ where: { id } });
}

// Takes one of the limited tries BEFORE the code is compared, so parallel guesses cannot exceed the limit.
// Returns the number of tries used including this one, or null if none were left.
export async function takeTry(id, maxTries) {
  const result = await prisma.loginChallenge.updateMany({
    where: { id, usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: maxTries } },
    data: { attempts: { increment: 1 } },
  });
  if (result.count !== 1) return null;
  const row = await prisma.loginChallenge.findUnique({ where: { id }, select: { attempts: true } });
  return row.attempts;
}

// Uses the challenge up, but only if it still holds the code that was just checked (a resend in between
// would have replaced it) and only once: of two parallel correct requests, exactly one wins.
export async function consumeChallenge(id, codeHash) {
  const result = await prisma.loginChallenge.updateMany({
    where: { id, codeHash, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  return result.count === 1;
}

// Swaps in a new code, which cancels the old one. Tries are NOT reset.
// All limits are checked inside the update, so two parallel resends cannot both pass.
export async function replaceCode({ id, codeHash, now, expiresAt, cooldownBefore, maxResends, maxTries }) {
  const result = await prisma.loginChallenge.updateMany({
    where: {
      id,
      usedAt: null,
      expiresAt: { gt: now },
      attempts: { lt: maxTries },
      resendCount: { lt: maxResends },
      codeSentAt: { lte: cooldownBefore },
    },
    data: { codeHash, codeSentAt: now, expiresAt, resendCount: { increment: 1 } },
  });
  return result.count === 1;
}

// ---------- Events (no codes, ever) ----------

export function recordOtpEvent({ userId, challengeId, type, ipAddress, userAgent }) {
  return prisma.otpEvent.create({
    data: {
      userId: userId ?? null,
      challengeId: challengeId ?? null,
      type,
      ipAddress: ipAddress ?? null,
      userAgent: userAgent ? userAgent.slice(0, 255) : null,
    },
  });
}

export function countRecentSends(userId, since) {
  return prisma.otpEvent.count({ where: { userId, type: { in: ['SENT', 'RESENT'] }, createdAt: { gte: since } } });
}
