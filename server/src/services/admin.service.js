import { AppError } from '../utils/AppError.js';
import { findPendingUsers, reviewPendingUser } from '../repositories/user.repository.js';

export function listPendingRegistrations(adminHospitalId) {
  return findPendingUsers(adminHospitalId);
}

// newStatus is 'APPROVED' or 'REJECTED'.
export async function reviewRegistration({ admin, userId, newStatus }) {
  const changed = await reviewPendingUser({
    userId,
    hospitalId: admin.hospitalId, // from the logged-in admin, never from the request
    reviewerId: admin.id,
    status: newStatus,
  });
  // One error for every "no": unknown id, other hospital, not pending, or an admin account.
  if (!changed) throw new AppError(404, 'Registration not found', 'NOT_FOUND');
  return { id: userId, status: newStatus };
}
