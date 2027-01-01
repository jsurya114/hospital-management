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

// One attempt, inside the caller's transaction. A clash of the random record number is a Prisma P2002 error:
// the service repeats the whole transaction (an error would poison this one).
export async function createPatient(tx, { hospitalId, createdById, data }) {
  const patient = await tx.patient.create({
    data: { ...data, dateOfBirth: new Date(`${data.dateOfBirth}T00:00:00Z`), hospitalId, createdById, mrn: newMrn() },
    select: PATIENT_SELECT,
  });
  return shape(patient);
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

// Runs inside the caller's transaction. Returns { assignment } or { refused: 'REASON' }.
export async function assignStaff(tx, { hospitalId, patientId, userId, adminId }) {
  await lockPatient(tx, patientId);
  const patient = await tx.patient.findFirst({ where: { id: patientId, hospitalId } });
  if (!patient) return { refused: 'PATIENT_NOT_FOUND' };
  if (patient.status !== 'ADMITTED') return { refused: 'PATIENT_DISCHARGED' };

  const user = await tx.user.findFirst({
    where: { id: userId, hospitalId, status: 'APPROVED', role: { in: ['DOCTOR', 'NURSE'] } },
    select: { id: true, departmentId: true },
  });
  if (!user) return { refused: 'STAFF_NOT_FOUND' };
  if (user.departmentId !== patient.departmentId) return { refused: 'DEPARTMENT_MISMATCH' };

  const already = await tx.patientAssignment.findFirst({ where: { patientId, userId, endedAt: null } });
  if (already) return { refused: 'ALREADY_ASSIGNED' };

  const assignment = await tx.patientAssignment.create({
    data: { hospitalId, patientId, userId, assignedById: adminId },
    select: { id: true, createdAt: true, user: { select: { id: true, name: true, role: true } } },
  });
  return { assignment };
}

// Ends an active assignment of this hospital's patient. Returns { userId } of the staff member, or null.
export async function endAssignment(tx, { hospitalId, patientId, assignmentId, adminId }) {
  const row = await tx.patientAssignment.findFirst({
    where: { id: assignmentId, patientId, hospitalId, endedAt: null },
    select: { userId: true },
  });
  if (!row) return null;
  const r = await tx.patientAssignment.updateMany({
    where: { id: assignmentId, patientId, hospitalId, endedAt: null },
    data: { endedAt: new Date(), endedById: adminId },
  });
  return r.count === 1 ? { userId: row.userId } : null;
}

// Discharges and ends every active assignment, inside the caller's transaction.
// Returns 'DONE', 'PATIENT_NOT_FOUND' or 'PATIENT_DISCHARGED'.
export async function dischargePatient(tx, { hospitalId, patientId }) {
  await lockPatient(tx, patientId);
  const now = new Date();
  const r = await tx.patient.updateMany({
    where: { id: patientId, hospitalId, status: 'ADMITTED' },
    data: { status: 'DISCHARGED', dischargedAt: now },
  });
  if (r.count !== 1) {
    const exists = await tx.patient.findFirst({ where: { id: patientId, hospitalId }, select: { id: true } });
    return exists ? 'PATIENT_DISCHARGED' : 'PATIENT_NOT_FOUND';
  }
  await tx.patientAssignment.updateMany({ where: { patientId, endedAt: null }, data: { endedAt: now } });
  return 'DONE';
}
