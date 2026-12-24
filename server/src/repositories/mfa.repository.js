import { prisma } from '../config/prisma.js';

const userForMfa = {
  id: true,
  hospitalId: true,
  name: true,
  email: true,
  role: true,
  status: true,
  mfaSecretEnc: true,
  mfaEnabledAt: true,
  department: { select: { name: true } },
};

// A new challenge replaces any older unused ones for this user.
export async function createChallenge({ userId, tokenHash, expiresAt }) {
  await prisma.$transaction([
    prisma.mfaChallenge.deleteMany({ where: { userId, usedAt: null } }),
    prisma.mfaChallenge.create({ data: { userId, tokenHash, expiresAt } }),
  ]);
}

// Only a challenge that is unused and not expired.
export function findUsableChallenge(tokenHash) {
  return prisma.mfaChallenge.findFirst({
    where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, pendingSecretEnc: true, user: { select: userForMfa } },
  });
}

export async function consumeChallenge(challengeId) {
  const result = await prisma.mfaChallenge.updateMany({
    where: { id: challengeId, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  return result.count === 1;
}

// Stores the offered secret on THIS challenge, only if it has none yet. Safe if two requests arrive together.
// It is never written to the user until the first valid code proves the app was set up.
export function setChallengePendingSecretIfNone(challengeId, pendingSecretEnc) {
  return prisma.mfaChallenge.updateMany({
    where: { id: challengeId, pendingSecretEnc: null, usedAt: null },
    data: { pendingSecretEnc },
  });
}

export async function findChallengePendingSecret(challengeId) {
  const row = await prisma.mfaChallenge.findUnique({ where: { id: challengeId }, select: { pendingSecretEnc: true } });
  return row?.pendingSecretEnc ?? null;
}

// Accepts a TOTP step only if it is newer than the last one used. This is what makes a code single-use.
export async function claimTotpStep(userId, step) {
  const result = await prisma.user.updateMany({
    where: {
      id: userId,
      mfaEnabledAt: { not: null },
      OR: [{ mfaLastStep: null }, { mfaLastStep: { lt: step } }],
    },
    data: { mfaLastStep: step },
  });
  return result.count === 1;
}

// Marks one unused recovery code as used. Returns false if it does not exist or was already used.
export async function claimRecoveryCode(userId, codeHash) {
  const result = await prisma.recoveryCode.updateMany({
    where: { userId, codeHash, usedAt: null },
    data: { usedAt: new Date() },
  });
  return result.count === 1;
}

// Turns MFA on with the secret the user just proved, stores the hashed recovery codes and uses up the
// challenge: all or nothing.
// Returns false if MFA was already on or the challenge was already used.
export async function enableMfa({ userId, secretEnc, step, challengeId, recoveryCodeHashes }) {
  try {
    await prisma.$transaction(async (tx) => {
      const enabled = await tx.user.updateMany({
        where: { id: userId, mfaEnabledAt: null },
        data: { mfaSecretEnc: secretEnc, mfaEnabledAt: new Date(), mfaLastStep: step },
      });
      const used = await tx.mfaChallenge.updateMany({
        where: { id: challengeId, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (enabled.count !== 1 || used.count !== 1) throw new Error('ROLLBACK');

      // Sessions that exist now were created with the password alone. The new session is created after this.
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });

      await tx.recoveryCode.createMany({
        data: recoveryCodeHashes.map((codeHash) => ({ userId, codeHash })),
      });
    });
    return true;
  } catch (err) {
    if (err.message === 'ROLLBACK') return false;
    throw err;
  }
}

// Switches MFA off for ONE user found with `where`, and in the same transaction: deletes the recovery codes
// and pending challenges, revokes every session and records who did it. Returns the user id, or null if
// no user matched. The caller decides who may be matched (that is the permission check).
export function resetMfa({ where, resetById, source }) {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findFirst({ where, select: { id: true } });
    if (!user) return null;

    await tx.user.update({
      where: { id: user.id },
      data: { mfaSecretEnc: null, mfaEnabledAt: null, mfaLastStep: null },
    });
    await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.mfaChallenge.deleteMany({ where: { userId: user.id } });
    await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.mfaReset.create({ data: { userId: user.id, resetById, source } });
    return user.id;
  });
}
