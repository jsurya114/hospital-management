import { prisma } from '../config/prisma.js';

export function createUser({ hospitalId, name, email, passwordHash, role }) {
  // status is not a parameter on purpose: new users always start as PENDING (the schema default).
  return prisma.user.create({
    data: { hospitalId, name, email, passwordHash, role },
    select: { id: true },
  });
}

export function findUserByEmail(email) {
  return prisma.user.findUnique({
    where: { email },
    select: { id: true, hospitalId: true, name: true, email: true, role: true, status: true, passwordHash: true },
  });
}

// PENDING users of ONE hospital. Never selects passwordHash.
export function findPendingUsers(hospitalId) {
  return prisma.user.findMany({
    where: { hospitalId, status: 'PENDING', role: { not: 'ADMIN' } },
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
