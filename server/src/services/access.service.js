import { POLICY } from '../config/access.js';
import { loadAccessFacts } from '../repositories/access.repository.js';

const deny = (reason, patient = null) => ({ allowed: false, reason, patient });

// Decides one request. Returns { allowed, reason, patient }. The reason goes to the audit log, never to the client.
// Every path that is not an explicit "allowed" at the end is a denial.
export async function decideAccess({ user, action, purpose, patientId }) {
  const rule = POLICY[user.role];
  if (!rule) return deny('ROLE_NOT_ALLOWED');
  if (!rule.actions.includes(action)) return deny('ACTION_NOT_ALLOWED');
  if (!purpose) return deny('PURPOSE_MISSING');
  if (!rule.purposes.includes(purpose)) return deny('PURPOSE_NOT_ALLOWED');

  const facts = await loadAccessFacts({ user, patientId });
  if (facts.userDepartmentKind !== rule.departmentKind) return deny('WRONG_DEPARTMENT_KIND');

  if (action === 'LIST_PATIENTS') return { allowed: true, reason: 'ALLOWED', patient: null };

  const { patient } = facts;
  if (!patient) return deny('PATIENT_NOT_FOUND');
  if (patient.status !== 'ADMITTED') return deny('PATIENT_DISCHARGED', patient);

  switch (rule.relationship) {
    case 'ASSIGNED':
      if (patient.departmentId !== facts.userDepartmentId) return deny('WRONG_DEPARTMENT', patient);
      if (!facts.assigned) return deny('NOT_ASSIGNED', patient);
      break;
    case 'OPEN_PRESCRIPTION':
      if (!facts.hasPendingPrescription) return deny('NO_OPEN_PRESCRIPTION', patient);
      break;
    case 'OPEN_LAB_ORDER':
      if (!facts.hasOpenLabOrder) return deny('NO_OPEN_LAB_ORDER', patient);
      break;
    case 'NONE':
      break;
    default:
      return deny('RELATIONSHIP_UNKNOWN', patient); // a rule without a known relationship can never allow
  }
  return { allowed: true, reason: 'ALLOWED', patient };
}
