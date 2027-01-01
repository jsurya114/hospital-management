import { PURPOSES } from '../config/access.js';
import { appendEntry, listEntries, verifyChain } from '../repositories/audit.repository.js';

// Writes one audit entry for a request. It THROWS if the entry cannot be saved: callers must then refuse the request.
// `purpose` is stored only when it is one of the known purposes (it comes from a header the caller controls).
export function recordRequest({ req, action, purpose, patientId, allowed, reason }) {
  return appendEntry({
    hospitalId: req.user.hospitalId,
    userId: req.user.id,
    userRole: req.user.role,
    patientId: patientId ?? null,
    action,
    purpose: PURPOSES.includes(purpose) ? purpose : null,
    result: allowed ? 'ALLOWED' : 'DENIED',
    reason,
    ipAddress: req.ip ?? null,
  });
}

export const getAuditLog = (admin, query) => listEntries({ hospitalId: admin.hospitalId, ...query });

export const verifyAuditLog = (admin) => verifyChain(admin.hospitalId);
