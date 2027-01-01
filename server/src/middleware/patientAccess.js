import { z } from 'zod';
import { AppError } from '../utils/AppError.js';
import { decideAccess } from '../services/access.service.js';
import { recordRequest } from '../services/audit.service.js';

const isUuid = (v) => z.string().uuid().safeParse(v).success;

// Use after requireAuth: router.post('/:id/notes', guard('ADD_NOTE'), ...)
//
// 1. decides whether the request may go on (deny by default),
// 2. writes the decision, allowed or denied, to the audit log,
// 3. only then lets it through or refuses it.
//
// If step 2 fails the request is refused, even if step 1 said yes: no access without a record.
// Every refusal is the same 403, so the answer never tells a caller whether a patient exists or why.
export function guard(action) {
  return async (req, _res, next) => {
    const purposeSent = req.get('X-Purpose') ?? null;
    // The database treats UUID letters in either case as the same id, so keep one spelling (lower case) for the
    // decision, the log and the hash. A malformed id is logged as "no patient".
    const patientId = isUuid(req.params.id) ? req.params.id.toLowerCase() : null;

    let decision;
    try {
      decision = await decideAccess({ user: req.user, action, purpose: purposeSent, patientId });
    } catch {
      decision = { allowed: false, reason: 'DECISION_ERROR', patient: null }; // an error while deciding is a refusal
    }

    try {
      await recordRequest({ req, action, purpose: purposeSent, patientId, allowed: decision.allowed, reason: decision.reason });
    } catch (err) {
      console.error('Audit write failed:', err.name); // name only: never the request or its data
      return next(new AppError(503, 'The request could not be recorded, so it was refused', 'AUDIT_UNAVAILABLE'));
    }

    if (!decision.allowed) return next(new AppError(403, 'You do not have access to this patient', 'ACCESS_DENIED'));
    req.access = { action, purpose: purposeSent, patient: decision.patient };
    next();
  };
}

// For admin routes that read the audit log itself: viewing the log is recorded too.
export function recordAdminAction(action) {
  return async (req, _res, next) => {
    try {
      await recordRequest({ req, action, purpose: null, patientId: null, allowed: true, reason: 'ALLOWED' });
      next();
    } catch (err) {
      console.error('Audit write failed:', err.name);
      next(new AppError(503, 'The request could not be recorded, so it was refused', 'AUDIT_UNAVAILABLE'));
    }
  };
}
