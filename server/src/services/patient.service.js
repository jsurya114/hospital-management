import { AppError } from '../utils/AppError.js';
import { performAudited } from './adminAction.service.js';
import { findDepartmentInHospital } from '../repositories/department.repository.js';
import {
  createPatient, listPatients, findPatientWithAssignments, findAssignableStaff, findPatientDepartment,
  assignStaff, endAssignment, dischargePatient,
} from '../repositories/patient.repository.js';

const notFound = (what) => new AppError(404, `${what} not found`, 'NOT_FOUND');

// A clash of the random record number (Prisma P2002) repeats the whole transaction, including its audit entry.
export async function registerPatient({ admin, ip, data }) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await performAudited({ admin, ip, action: 'CREATE_PATIENT' }, async (tx) => {
        // hospitalId always comes from the logged-in admin. Another hospital's department looks like a missing one.
        const department = await findDepartmentInHospital(data.departmentId, admin.hospitalId, tx);
        if (!department) return { reason: 'DEPARTMENT_NOT_FOUND' };
        if (department.kind !== 'CLINICAL') return { reason: 'DEPARTMENT_NOT_CLINICAL' };
        const patient = await createPatient(tx, { hospitalId: admin.hospitalId, createdById: admin.id, data });
        return { reason: 'DONE', value: patient, patientId: patient.id, detail: `department=${department.name}` };
      });
    } catch (err) {
      if (err.code !== 'P2002') throw err;
    }
  }
  throw new Error('Could not create a unique MRN');
}

export const getPatients = (admin) => listPatients(admin.hospitalId);

export async function getPatient({ admin, patientId }) {
  const patient = await findPatientWithAssignments(admin.hospitalId, patientId);
  if (!patient) throw notFound('Patient');
  return patient;
}

export async function getAssignableStaff({ admin, patientId }) {
  const patient = await findPatientDepartment(admin.hospitalId, patientId);
  if (!patient) throw notFound('Patient');
  return findAssignableStaff(admin.hospitalId, patient);
}

export function assignToPatient({ admin, ip, patientId, userId }) {
  return performAudited({ admin, ip, action: 'ASSIGN_STAFF' }, async (tx) => {
    const base = { patientId, targetUserId: userId };
    const result = await assignStaff(tx, { hospitalId: admin.hospitalId, patientId, userId, adminId: admin.id });
    if (result.refused) return { ...base, reason: result.refused };
    return { ...base, reason: 'DONE', value: result.assignment };
  });
}

export function removeAssignment({ admin, ip, patientId, assignmentId }) {
  return performAudited({ admin, ip, action: 'UNASSIGN_STAFF' }, async (tx) => {
    const ended = await endAssignment(tx, { hospitalId: admin.hospitalId, patientId, assignmentId, adminId: admin.id });
    if (!ended) return { patientId, reason: 'ASSIGNMENT_NOT_FOUND', detail: `assignment=${assignmentId}` };
    return { patientId, targetUserId: ended.userId, reason: 'DONE', detail: `assignment=${assignmentId}` };
  });
}

export function discharge({ admin, ip, patientId }) {
  return performAudited({ admin, ip, action: 'DISCHARGE_PATIENT' }, async (tx) => {
    const reason = await dischargePatient(tx, { hospitalId: admin.hospitalId, patientId });
    return { patientId, reason };
  });
}
