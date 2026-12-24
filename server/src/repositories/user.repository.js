import { prisma } from '../config/prisma.js';

export function createUser({ hospitalId, name, email, passwordHash, role }) {
  // status is not a parameter on purpose: new users always start as PENDING (the schema default).
  return prisma.user.create({
    data: { hospitalId, name, email, passwordHash, role },
    select: { id: true },
  });
}
