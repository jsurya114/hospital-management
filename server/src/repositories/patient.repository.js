import { Prisma } from '@prisma/client';
import crypto from 'node:crypto';
import { prisma } from '../config/prisma.js';

// Demographics and admission only. No clinical table is ever selected in this file.
const PATIENT_SELECT = {
  id: true, mrn: true, name: true, dateOfBirth: true, sex: true, phone: true, address: true,
  emergencyContactName: true, emergencyContactPhone: true,
  status: true, admittedAt: true, dischargedAt: true,
  department: { select: { id: true, name: true } },
};

const ACTIVE = { endedAt: null };

function shape(p) {
  return { ...p, dateOfBirth: p.dateOfBirth.toISOString().slice(0, 10) };
}

const newMrn = () => `MRN-${crypto.randomInt(10_000_000, 100_000_000)}`;

export async function createPatient({ hospitalId, createdById, data }) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const patient = await prisma.patient.create({
        data: { ...data, dateOfBirth: new Date(`${data.dateOfBirth}T00:00:00Z`), hospitalId, createdById, mrn: newMrn() },
        select: PATIENT_SELECT,
      });
      return shape(patient);
    } catch (err) {
      const duplicateMrn = err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
      if (!duplicateMrn) throw err; // only a clash of the random number is retried
    }
  }
  throw new Error('Could not create a unique MRN');
}

export async function listPatients(hospitalId) {
  const rows = await prisma.patient.findMany({
    where: { hospitalId },
    select: { ...PATIENT_SELECT, _count: { select: { assignments: { where: ACTIVE } } } },
    orderBy: [{ status: 'asc' }, { admittedAt: 'desc' }],
  });
  return rows.map(({ _count, ...p }) => ({ ...shape(p), activeAssignments: _count.assignments }));
}

// One patient of this hospital with the staff currently assigned.
export async function findPatientWithAssignments(hospitalId, patientId) {
  const p = await prisma.patient.findFirst({
    where: { id: patientId, hospitalId },
    select: {
      ...PATIENT_SELECT,
      assignments: {
        where: ACTIVE,
        select: { id: true, createdAt: true, user: { select: { id: true, name: true, role: true } } },
        orderBy: { createdAt: 'asc' },
      },
    },
  });
  if (!p) return null;
  const { assignments, ...rest } = p;
  return { ...shape(rest), assignments };
}

// Doctors and nurses of the patient's own department that are not assigned yet.
export function findAssignableStaff(hospitalId, patient) {
  return prisma.user.findMany({
    where: {
      hospitalId,
      status: 'APPROVED',
      role: { in: ['DOCTOR', 'NURSE'] },
      departmentId: patient.departmentId,
      assignments: { none: { patientId: patient.id, endedAt: null } },
    },
    select: { id: true, name: true, role: true },
    orderBy: { name: 'asc' },
  });
}

export function findPatientDepartment(hospitalId, patientId) {
  return prisma.patient.findFirst({ where: { id: patientId, hospitalId }, select: { id: true, departmentId: true } });
}

// Locks the patient row until the transaction ends, so a discharge and an assignment cannot interleave.
const lockPatient = (tx, patientId) => tx.$queryRaw`SELECT id FROM "Patient" WHERE id = ${patientId}::uuid FOR UPDATE`;

// Returns the new assignment, or a string that says why not.
export function assignStaff({ hospitalId, patientId, userId, adminId }) {
  return prisma.$transaction(async (tx) => {
    await lockPatient(tx, patientId);
    const patient = await tx.patient.findFirst({ where: { id: patientId, hospitalId } });
    if (!patient) return 'NO_PATIENT';
    if (patient.status !== 'ADMITTED') return 'DISCHARGED';

    const user = await tx.user.findFirst({
      where: { id: userId, hospitalId, status: 'APPROVED', role: { in: ['DOCTOR', 'NURSE'] } },
      select: { id: true, departmentId: true },
    });
    if (!user) return 'NO_USER';
    if (user.departmentId !== patient.departmentId) return 'WRONG_DEPARTMENT';

    const already = await tx.patientAssignment.findFirst({ where: { patientId, userId, endedAt: null } });
    if (already) return 'ALREADY';

    return tx.patientAssignment.create({
      data: { hospitalId, patientId, userId, assignedById: adminId },
      select: { id: true, createdAt: true, user: { select: { id: true, name: true, role: true } } },
    });
  });
}

// True if an active assignment of this hospital's patient was ended.
export async function endAssignment({ hospitalId, patientId, assignmentId, adminId }) {
  const r = await prisma.patientAssignment.updateMany({
    where: { id: assignmentId, patientId, hospitalId, endedAt: null },
    data: { endedAt: new Date(), endedById: adminId },
  });
  return r.count === 1;
}

// Discharges and ends every active assignment in one transaction. Returns false if nothing matched.
export function dischargePatient({ hospitalId, patientId }) {
  return prisma.$transaction(async (tx) => {
    await lockPatient(tx, patientId);
    const now = new Date();
    const r = await tx.patient.updateMany({
      where: { id: patientId, hospitalId, status: 'ADMITTED' },
      data: { status: 'DISCHARGED', dischargedAt: now },
    });
    if (r.count !== 1) return false;
    await tx.patientAssignment.updateMany({ where: { patientId, endedAt: null }, data: { endedAt: now } });
    return true;
  });
}
