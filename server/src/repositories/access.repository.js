import { prisma } from '../config/prisma.js';

// Everything the access decision needs, read fresh from the database on every request.
export async function loadAccessFacts({ user, patientId }) {
  const [dbUser, patient] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { hospitalId: true, departmentId: true, department: { select: { kind: true } } },
    }),
    patientId
      ? prisma.patient.findFirst({
          where: { id: patientId, hospitalId: user.hospitalId }, // another hospital's patient is simply "not found"
          select: { id: true, departmentId: true, status: true },
        })
      : null,
  ]);

  const facts = { userDepartmentId: dbUser?.departmentId ?? null, userDepartmentKind: dbUser?.department?.kind ?? null, patient };
  if (!patient) return facts;

  const [assigned, pendingPrescription, openLabOrder] = await Promise.all([
    prisma.patientAssignment.count({ where: { patientId, userId: user.id, endedAt: null } }),
    prisma.prescription.count({ where: { patientId, status: 'PENDING' } }),
    prisma.labOrder.count({ where: { patientId, status: 'ORDERED' } }),
  ]);
  return { ...facts, assigned: assigned > 0, hasPendingPrescription: pendingPrescription > 0, hasOpenLabOrder: openLabOrder > 0 };
}
