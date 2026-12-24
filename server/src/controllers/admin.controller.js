import { listPendingRegistrations, reviewRegistration } from '../services/admin.service.js';

export async function listRegistrations(req, res, next) {
  try {
    const registrations = await listPendingRegistrations(req.user.hospitalId);
    res.json({ registrations });
  } catch (err) {
    next(err);
  }
}

const reviewWith = (newStatus) => async (req, res, next) => {
  try {
    const result = await reviewRegistration({ admin: req.user, userId: req.params.id, newStatus });
    res.json(result);
  } catch (err) {
    next(err);
  }
};

export const approveRegistration = reviewWith('APPROVED');
export const rejectRegistration = reviewWith('REJECTED');
