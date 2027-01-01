import { prisma } from '../config/prisma.js';

// The ONLY place clinical data is read. Each role has its own explicit list of fields:
// a field that is not listed here can never be returned to that role.

const IDENTITY = { id: true, mrn: true, name: true, dateOfBirth: true, sex: true, status: true, department: { select: { name: true } } };
const ADMISSION_AND_CONTACT = {
  id: true, mrn: true, name: true, phone: true, address: true, emergencyContactName: true, emergencyContactPhone: true,
  status: true, admittedAt: true, dischargedAt: true, department: { select: { name: true } },
};

const ALLERGY = { select: { id: true, substance: true, reaction: true, severity: true }, orderBy: { createdAt: 'asc' } };
const VITALS = {
  select: { id: true, heartRate: true, bpSystolic: true, bpDiastolic: true, tempC: true, spo2: true, recordedAt: true },
  orderBy: { recordedAt: 'desc' }, take: 20,
};
const NOTE = { id: true, kind: true, body: true, createdAt: true };
const RX = { id: true, drug: true, dose: true, route: true, frequency: true, status: true, createdAt: true, dispensedAt: true };
const MEDICATION = { id: true, drug: true, dose: true, route: true, frequency: true, status: true };
const LAB_ORDER = {
  select: {
    id: true, test: true, status: true, createdAt: true, completedAt: true,
    results: { select: { id: true, value: true, unit: true, referenceRange: true, createdAt: true } },
  },
  orderBy: { createdAt: 'desc' },
};

const VIEW_BY_ROLE = {
  DOCTOR: {
    ...IDENTITY,
    allergies: ALLERGY, vitals: VITALS,
    notes: { select: NOTE, orderBy: { createdAt: 'desc' } }, // doctor notes and care notes
    prescriptions: { select: RX, orderBy: { createdAt: 'desc' } },
    labOrders: LAB_ORDER,
  },
  NURSE: {
    ...IDENTITY,
    vitals: VITALS,
    notes: { where: { kind: 'CARE' }, select: NOTE, orderBy: { createdAt: 'desc' } }, // care notes only
    prescriptions: { select: MEDICATION, orderBy: { createdAt: 'desc' } }, // shown as "medications"
  },
  PHARMACIST: {
    ...IDENTITY,
    allergies: ALLERGY,
    prescriptions: { select: RX, orderBy: { createdAt: 'desc' } },
  },
  LAB_CHEMIST: { ...IDENTITY, labOrders: LAB_ORDER },
  RECEPTIONIST: ADMISSION_AND_CONTACT, // no medical data at all
};

export async function findRecord({ role, hospitalId, patientId }) {
  const select = VIEW_BY_ROLE[role];
  if (!select) return null; // a role without a view gets nothing
  const p = await prisma.patient.findFirst({ where: { id: patientId, hospitalId }, select });
  if (!p) return null;
  const { prescriptions, dateOfBirth, ...rest } = p;
  const record = { ...rest };
  if (dateOfBirth) record.dateOfBirth = dateOfBirth.toISOString().slice(0, 10);
  if (prescriptions) record[role === 'NURSE' ? 'medications' : 'prescriptions'] = prescriptions;
  return record;
}

// Patients this user may see, by the same relationship rule the access decision uses.
export function listPatientsFor({ user, departmentId }) {
  // An undefined value would mean "no filter" to Prisma, so a missing department can never reach the query.
  if (['DOCTOR', 'NURSE'].includes(user.role) && !departmentId) return [];
  const base = { hospitalId: user.hospitalId, status: 'ADMITTED' };
  const where = {
    DOCTOR: { ...base, departmentId, assignments: { some: { userId: user.id, endedAt: null } } },
    NURSE: { ...base, departmentId, assignments: { some: { userId: user.id, endedAt: null } } },
    PHARMACIST: { ...base, prescriptions: { some: { status: 'PENDING' } } },
    LAB_CHEMIST: { ...base, labOrders: { some: { status: 'ORDERED' } } },
    RECEPTIONIST: base,
  }[user.role];
  if (!where) return [];
  return prisma.patient.findMany({
    where,
    select: { id: true, mrn: true, name: true, department: { select: { name: true } } },
    orderBy: { name: 'asc' },
  });
}

export const addNote = ({ hospitalId, patientId, authorId, kind, body }) =>
  prisma.note.create({ data: { hospitalId, patientId, authorId, kind, body }, select: NOTE });

export const addVital = ({ hospitalId, patientId, recordedById, ...values }) =>
  prisma.vital.create({
    data: { hospitalId, patientId, recordedById, ...values },
    select: VITALS.select,
  });

export const addPrescription = ({ hospitalId, patientId, prescribedById, ...values }) =>
  prisma.prescription.create({ data: { hospitalId, patientId, prescribedById, ...values }, select: RX });

export const addLabOrder = ({ hospitalId, patientId, orderedById, test }) =>
  prisma.labOrder.create({ data: { hospitalId, patientId, orderedById, test }, select: { id: true, test: true, status: true, createdAt: true } });

// One atomic update: only a PENDING prescription of this patient and hospital changes.
// Returns 'DONE', 'NOT_FOUND' or 'NOT_PENDING'.
export async function dispensePrescription({ hospitalId, patientId, prescriptionId }) {
  const r = await prisma.prescription.updateMany({
    where: { id: prescriptionId, patientId, hospitalId, status: 'PENDING' },
    data: { status: 'DISPENSED', dispensedAt: new Date() },
  });
  if (r.count === 1) return 'DONE';
  const exists = await prisma.prescription.findFirst({ where: { id: prescriptionId, patientId, hospitalId }, select: { id: true } });
  return exists ? 'NOT_PENDING' : 'NOT_FOUND';
}

// Completing the order and saving the result happen together, so an order is never COMPLETED without a result.
export function addLabResult({ hospitalId, patientId, orderId, enteredById, values }) {
  return prisma.$transaction(async (tx) => {
    const r = await tx.labOrder.updateMany({
      where: { id: orderId, patientId, hospitalId, status: 'ORDERED' },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    if (r.count !== 1) {
      const exists = await tx.labOrder.findFirst({ where: { id: orderId, patientId, hospitalId }, select: { id: true } });
      return exists ? 'NOT_ORDERED' : 'NOT_FOUND';
    }
    return tx.labResult.create({
      data: { hospitalId, labOrderId: orderId, enteredById, ...values },
      select: { id: true, value: true, unit: true, referenceRange: true, createdAt: true },
    });
  });
}
