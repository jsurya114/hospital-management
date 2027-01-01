import { AppError } from '../utils/AppError.js';
import { findDepartmentInHospital } from '../repositories/department.repository.js';
import {
  createPatient, listPatients, findPatientWithAssignments, findAssignableStaff, findPatientDepartment,
  assignStaff, endAssignment, dischargePatient,
} from '../repositories/patient.repository.js';

const notFound = (what) => new AppError(404, `${what} not found`, 'NOT_FOUND');

export async function registerPatient({ admin, data }) {
  // hospitalId always comes from the logged-in admin. Another hospital's department looks like a missing one.
  const department = await findDepartmentInHospital(data.departmentId, admin.hospitalId);
  if (!department) throw notFound('Department');
  if (department.kind !== 'CLINICAL') {
    throw new AppError(400, 'A patient must belong to a clinical department', 'DEPARTMENT_NOT_CLINICAL');
  }
  return createPatient({ hospitalId: admin.hospitalId, createdById: admin.id, data });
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

export async function assignToPatient({ admin, patientId, userId }) {
  const result = await assignStaff({ hospitalId: admin.hospitalId, patientId, userId, adminId: admin.id });
  switch (result) {
    case 'NO_PATIENT': throw notFound('Patient');
    case 'NO_USER': throw notFound('Staff member'); // unknown, other hospital, not approved, or not a doctor/nurse
    case 'DISCHARGED': throw new AppError(409, 'This patient has been discharged', 'PATIENT_DISCHARGED');
    case 'WRONG_DEPARTMENT':
      throw new AppError(400, "Staff can only be assigned to patients in their own department", 'DEPARTMENT_MISMATCH');
    case 'ALREADY': throw new AppError(409, 'Already assigned to this patient', 'ALREADY_ASSIGNED');
    default: return result;
  }
}

export async function removeAssignment({ admin, patientId, assignmentId }) {
  const ended = await endAssignment({ hospitalId: admin.hospitalId, patientId, assignmentId, adminId: admin.id });
  if (!ended) throw notFound('Assignment');
}

export async function discharge({ admin, patientId }) {
  const done = await dischargePatient({ hospitalId: admin.hospitalId, patientId });
  if (!done) {
    // Tell "no such patient" apart from "already discharged", without leaking other hospitals.
    const patient = await findPatientDepartment(admin.hospitalId, patientId);
    if (!patient) throw notFound('Patient');
    throw new AppError(409, 'This patient has already been discharged', 'PATIENT_DISCHARGED');
  }
}
