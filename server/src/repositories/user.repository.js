import { prisma } from '../config/prisma.js';

export function findUserByEmail(email) {
  return prisma.user.findUnique({
    where: { email },
    select: {
      id: true, hospitalId: true, name: true, email: true, role: true, status: true, passwordHash: true,
      department: { select: { name: true } },
    },
  });
}

// PENDING users of ONE hospital whose email is verified. Never selects passwordHash.
export function findPendingUsers(hospitalId) {
  return prisma.user.findMany({
    where: { hospitalId, status: 'PENDING', requestedRole: { not: 'ADMIN' }, emailVerifiedAt: { not: null } },
    select: { id: true, name: true, email: true, requestedRole: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
}

// One atomic update: it only matches a PENDING, verified user of this hospital (never an admin).
// `assignment` is { role, departmentId } when approving, and empty when rejecting.
// `db` is a transaction when the caller wants the change and its audit entry saved together.
// Returns true if a user was changed. Missing, other-hospital and already-reviewed users all give false.
export async function reviewPendingUser({ userId, hospitalId, reviewerId, status, assignment = {} }, db = prisma) {
  const result = await db.user.updateMany({
    where: {
      id: userId,
      hospitalId,
      status: 'PENDING',
      requestedRole: { not: 'ADMIN' },
      emailVerifiedAt: { not: null },
    },
    data: { status, reviewedById: reviewerId, reviewedAt: new Date(), ...assignment },
  });
  return result.count === 1;
}

// Approved staff of ONE hospital, never admins. Used by the admin "staff" page.
export async function findStaffByHospital(hospitalId) {
  const users = await prisma.user.findMany({
    where: { hospitalId, status: 'APPROVED', role: { not: 'ADMIN' } },
    select: { id: true, name: true, email: true, role: true, department: { select: { name: true } } },
    orderBy: { name: 'asc' },
  });
  return users.map(({ department, ...u }) => ({ ...u, department: department?.name ?? null }));
}
