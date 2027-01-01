import { prisma } from '../config/prisma.js';

export function findDepartmentsByHospital(hospitalId) {
  return prisma.department.findMany({
    where: { hospitalId },
    select: { id: true, name: true, kind: true },
    orderBy: { name: 'asc' },
  });
}

// Matches only if the department belongs to this hospital.
export function findDepartmentInHospital(departmentId, hospitalId, db = prisma) {
  return db.department.findFirst({
    where: { id: departmentId, hospitalId },
    select: { id: true, name: true, kind: true },
  });
}
