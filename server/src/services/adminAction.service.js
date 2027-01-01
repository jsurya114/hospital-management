import { AppError } from '../utils/AppError.js';
import { runAudited } from '../repositories/audit.repository.js';

// What the client is told for each reason an admin action can be refused. The reason itself goes to the audit log.
const REFUSALS = {
  DEPARTMENT_NOT_FOUND: [404, 'Department not found', 'NOT_FOUND'],
  REGISTRATION_NOT_FOUND: [404, 'Registration not found', 'NOT_FOUND'],
  PATIENT_NOT_FOUND: [404, 'Patient not found', 'NOT_FOUND'],
  STAFF_NOT_FOUND: [404, 'Staff member not found', 'NOT_FOUND'],
  ASSIGNMENT_NOT_FOUND: [404, 'Assignment not found', 'NOT_FOUND'],
  DEPARTMENT_NOT_CLINICAL: [400, 'A patient must belong to a clinical department', 'DEPARTMENT_NOT_CLINICAL'],
  ROLE_DEPARTMENT_MISMATCH: [400, 'This role does not belong in that kind of department', 'ROLE_DEPARTMENT_MISMATCH'],
  DEPARTMENT_MISMATCH: [400, 'Staff can only be assigned to patients in their own department', 'DEPARTMENT_MISMATCH'],
  PATIENT_DISCHARGED: [409, 'This patient has been discharged', 'PATIENT_DISCHARGED'],
  ALREADY_ASSIGNED: [409, 'Already assigned to this patient', 'ALREADY_ASSIGNED'],
};

// Runs one admin action together with its audit entry (see runAudited). If the entry cannot be saved, the action
// is not done and the caller gets 503. A refused action is recorded too, then reported to the caller as an error.
// `work(tx)` returns { reason: 'DONE' | <refusal reason>, value, patientId, targetUserId, detail }.
export async function performAudited({ admin, ip, action }, work) {
  const outcome = await runAudited({ admin, action, ip }, work);
  if (outcome.reason !== 'DONE') {
    const [status, message, code] = REFUSALS[outcome.reason] ?? [409, 'The action could not be done', 'REFUSED'];
    throw new AppError(status, message, code);
  }
  return outcome.value;
}
