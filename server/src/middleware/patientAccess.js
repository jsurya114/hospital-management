import { AppError } from '../utils/AppError.js';
import { decideAccess } from '../services/access.service.js';

// Use after requireAuth: router.post('/:id/notes', guard('ADD_NOTE'), ...)
// Decides whether this request may go on. Anything that is not clearly allowed gets the same 403,
// so the answer never tells a caller whether a patient exists or why they were refused.
export function guard(action) {
  return async (req, _res, next) => {
    try {
      const purpose = req.get('X-Purpose') ?? null;
      const decision = await decideAccess({ user: req.user, action, purpose, patientId: req.params.id ?? null });
      if (!decision.allowed) {
        return next(new AppError(403, 'You do not have access to this patient', 'ACCESS_DENIED'));
      }
      req.access = { action, purpose, patient: decision.patient };
      next();
    } catch (err) {
      next(err); // an error while deciding is a failure, never an allow
    }
  };
}
