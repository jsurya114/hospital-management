import { AppError } from '../utils/AppError.js';
import * as repo from '../repositories/clinical.repository.js';

const notFound = (what) => new AppError(404, `${what} not found`, 'NOT_FOUND');
const conflict = (message, code) => new AppError(409, message, code);

// These run only AFTER the access guard allowed the request. hospitalId always comes from the logged-in user.

export const patientsFor = async (user) => {
  const { departmentId } = user;
  return repo.listPatientsFor({ user, departmentId });
};

export async function recordFor(user, patientId) {
  const record = await repo.findRecord({ role: user.role, hospitalId: user.hospitalId, patientId });
  if (!record) throw notFound('Patient');
  return record;
}

const NOTE_KIND = { DOCTOR: 'DOCTOR', NURSE: 'CARE' };
export const addNote = (user, patientId, { body }) =>
  repo.addNote({ hospitalId: user.hospitalId, patientId, authorId: user.id, kind: NOTE_KIND[user.role], body });

export const addVital = (user, patientId, values) =>
  repo.addVital({ hospitalId: user.hospitalId, patientId, recordedById: user.id, ...values });

export const addPrescription = (user, patientId, values) =>
  repo.addPrescription({ hospitalId: user.hospitalId, patientId, prescribedById: user.id, ...values });

export const addLabOrder = (user, patientId, { test }) =>
  repo.addLabOrder({ hospitalId: user.hospitalId, patientId, orderedById: user.id, test });

export async function dispense(user, patientId, prescriptionId) {
  const outcome = await repo.dispensePrescription({ hospitalId: user.hospitalId, patientId, prescriptionId });
  if (outcome === 'NOT_FOUND') throw notFound('Prescription');
  if (outcome === 'NOT_PENDING') throw conflict('This prescription was already handled', 'PRESCRIPTION_NOT_PENDING');
}

export async function addResult(user, patientId, orderId, values) {
  const result = await repo.addLabResult({ hospitalId: user.hospitalId, patientId, orderId, enteredById: user.id, values });
  if (result === 'NOT_FOUND') throw notFound('Lab order');
  if (result === 'NOT_ORDERED') throw conflict('This lab order already has a result', 'LAB_ORDER_NOT_OPEN');
  return result;
}
