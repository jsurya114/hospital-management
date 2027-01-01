import { performAudited } from './adminAction.service.js';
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


export function listPendingRegistrations(adminHospitalId) {
  return findPendingUsers(adminHospitalId);
}

export function listDepartments(adminHospitalId) {
  return findDepartmentsByHospital(adminHospitalId);
}

export function approveRegistration({ admin, ip, userId, role, departmentId }) {
  return performAudited({ admin, ip, action: 'APPROVE_REGISTRATION' }, async (tx) => {
    const target = { targetUserId: userId };
    // The department must belong to the admin's own hospital. Another hospital's id looks like a missing one.
    const department = await findDepartmentInHospital(departmentId, admin.hospitalId, tx);
    if (!department) return { ...target, reason: 'DEPARTMENT_NOT_FOUND' };
    if (department.kind !== DEPARTMENT_KIND_FOR_ROLE[role]) return { ...target, reason: 'ROLE_DEPARTMENT_MISMATCH' };
    const detail = `role=${role}; department=${department.name}`;
    return review(tx, { admin, userId, status: 'APPROVED', assignment: { role, departmentId }, detail });
  });
}

export function rejectRegistration({ admin, ip, userId }) {
  return performAudited({ admin, ip, action: 'REJECT_REGISTRATION' }, (tx) => review(tx, { admin, userId, status: 'REJECTED' }));
}

async function review(tx, { admin, userId, status, assignment, detail }) {
  const changed = await reviewPendingUser(
    {
      userId,
      hospitalId: admin.hospitalId, // from the logged-in admin, never from the request
      reviewerId: admin.id,
      status,
      assignment,
    },
    tx,
  );
  // One outcome for every "no": unknown id, other hospital, or not pending.
  if (!changed) return { targetUserId: userId, reason: 'REGISTRATION_NOT_FOUND' };
  return { targetUserId: userId, reason: 'DONE', detail, value: { id: userId, status } };
}

export function listStaff(adminHospitalId) {
  return findStaffByHospital(adminHospitalId);
}
