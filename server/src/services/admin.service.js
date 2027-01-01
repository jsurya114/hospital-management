import { AppError } from '../utils/AppError.js';
import { findPendingUsers, reviewPendingUser, findStaffByHospital } from '../repositories/user.repository.js';
import { findDepartmentsByHospital, findDepartmentInHospital } from '../repositories/department.repository.js';

// The kind of department each role must belong to.
export const DEPARTMENT_KIND_FOR_ROLE = {
  DOCTOR: 'CLINICAL',
  NURSE: 'CLINICAL',
  PHARMACIST: 'PHARMACY',
  LAB_CHEMIST: 'LABORATORY',
  RECEPTIONIST: 'RECEPTION',
};

const notFound = (what) => new AppError(404, `${what} not found`, 'NOT_FOUND');

export function listPendingRegistrations(adminHospitalId) {
  return findPendingUsers(adminHospitalId);
}

export function listDepartments(adminHospitalId) {
  return findDepartmentsByHospital(adminHospitalId);
}

export async function approveRegistration({ admin, userId, role, departmentId }) {
  // The department must belong to the admin's own hospital. Another hospital's id looks like a missing one.
  const department = await findDepartmentInHospital(departmentId, admin.hospitalId);
  if (!department) throw notFound('Department');
  if (department.kind !== DEPARTMENT_KIND_FOR_ROLE[role]) {
    throw new AppError(400, 'This role does not belong in that kind of department', 'ROLE_DEPARTMENT_MISMATCH');
  }

  return review({ admin, userId, status: 'APPROVED', assignment: { role, departmentId } });
}

export function rejectRegistration({ admin, userId }) {
  return review({ admin, userId, status: 'REJECTED' });
}

async function review({ admin, userId, status, assignment }) {
  const changed = await reviewPendingUser({
    userId,
    hospitalId: admin.hospitalId, // from the logged-in admin, never from the request
    reviewerId: admin.id,
    status,
    assignment,
  });
  // One error for every "no": unknown id, other hospital, or not pending.
  if (!changed) throw notFound('Registration');
  return { id: userId, status };
}

export function listStaff(adminHospitalId) {
  return findStaffByHospital(adminHospitalId);
}
