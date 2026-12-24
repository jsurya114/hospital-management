import { prisma } from '../config/prisma.js';

// Creates the link unless one was already created for this email since `since` (the cooldown).
// Returns true if a link was created. The advisory lock makes "check, then create" one step per email,
// so parallel requests cannot all pass the cooldown check. Older unused and expired links are removed.
export function createLinkIfAllowed({ email, tokenHash, expiresAt, since }) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${email}))`;

    const recent = await tx.registrationToken.findFirst({
      where: { email, createdAt: { gte: since } },
      select: { id: true },
    });
    if (recent) return false;

    await tx.registrationToken.deleteMany({
      where: { OR: [{ email, usedAt: null }, { expiresAt: { lt: new Date() } }] },
    });
    await tx.registrationToken.create({ data: { email, tokenHash, expiresAt } });
    return true;
  });
}

// Only returns a link that is unused and not expired.
export function findUsableToken(tokenHash) {
  return prisma.registrationToken.findFirst({
    where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, email: true },
  });
}

// In ONE transaction: mark the link used (only if still unused), then create the PENDING user.
// If creating the user fails, the link stays unused. Returns false if the link was already used.
export function useTokenAndCreateUser({ tokenId, hospitalId, name, email, passwordHash, role }) {
  return prisma.$transaction(async (tx) => {
    const used = await tx.registrationToken.updateMany({
      where: { id: tokenId, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (used.count !== 1) return false;

    // status is not set on purpose: new users are always PENDING (the schema default).
    // The chosen role is only a request. The real role is assigned by the admin on approval.
    await tx.user.create({
      data: { hospitalId, name, email, passwordHash, requestedRole: role, emailVerifiedAt: new Date() },
    });
    return true;
  });
}
