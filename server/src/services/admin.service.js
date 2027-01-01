import { AppError } from '../utils/AppError.js';
import { findPendingUsers, reviewPendingUser, findStaffByHospital } from '../repositories/user.repository.js';
import { findDepartmentsByHospital, findDepartmentInHospital } from '../repositories/department.repository.js';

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
