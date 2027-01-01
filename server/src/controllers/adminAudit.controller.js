import { getAuditLog, verifyAuditLog } from '../services/audit.service.js';

export async function list(req, res, next) {
  try {
    res.json({ entries: await getAuditLog(req.user, req.validatedQuery) });
  } catch (err) {
    next(err);
  }
}

export async function verify(req, res, next) {
  try {
    res.json(await verifyAuditLog(req.user));
  } catch (err) {
    next(err);
  }
}
