import { prisma } from '../config/prisma.js';

export function findUserByEmail(email) {
  return prisma.user.findUnique({
    where: { email },
    select: { id: true, hospitalId: true, name: true, email: true, role: true, status: true, passwordHash: true },
  });
}

// PENDING users of ONE hospital whose email is verified. Never selects passwordHash.
export function findPendingUsers(hospitalId) {
  return prisma.user.findMany({
    where: { hospitalId, status: 'PENDING', role: { not: 'ADMIN' }, emailVerifiedAt: { not: null } },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
}

// One atomic update: it only matches a PENDING, non-admin user of this hospital.
// Returns true if a user was changed. Missing, other-hospital, already-reviewed and admin users all give false.
export async function reviewPendingUser({ userId, hospitalId, reviewerId, status }) {
  const result = await prisma.user.updateMany({
    where: { id: userId, hospitalId, status: 'PENDING', role: { not: 'ADMIN' } },
    data: { status, reviewedById: reviewerId, reviewedAt: new Date() },
  });
  return result.count === 1;
}
