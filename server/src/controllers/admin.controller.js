import {
  listPendingRegistrations,
  listDepartments,
  approveRegistration,
  rejectRegistration,
  listStaff,
  resetStaffMfa,
} from '../services/admin.service.js';

export async function listRegistrations(req, res, next) {
  try {
    res.json({ registrations: await listPendingRegistrations(req.user.hospitalId) });
  } catch (err) {
    next(err);
  }
}

export async function getDepartments(req, res, next) {
  try {
    res.json({ departments: await listDepartments(req.user.hospitalId) });
  } catch (err) {
    next(err);
  }
}

export async function approve(req, res, next) {
  try {
    const { role, departmentId } = req.body;
    res.json(await approveRegistration({ admin: req.user, userId: req.params.id, role, departmentId }));
  } catch (err) {
    next(err);
  }
}

export async function reject(req, res, next) {
  try {
    res.json(await rejectRegistration({ admin: req.user, userId: req.params.id }));
  } catch (err) {
    next(err);
  }
}

export async function getStaff(req, res, next) {
  try {
    res.json({ staff: await listStaff(req.user.hospitalId) });
  } catch (err) {
    next(err);
  }
}

export async function resetMfaForUser(req, res, next) {
  try {
    res.json(await resetStaffMfa({ admin: req.user, userId: req.params.id }));
  } catch (err) {
    next(err);
  }
}
