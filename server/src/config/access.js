// The access rules for patient records, as data. Anything not listed here is denied.
//
// A request is allowed only if ALL of these hold (checked in services/access.service.js):
//   hospital     - the patient belongs to the user's hospital
//   role         - the role may do this action
//   purpose      - the purpose the user chose is one of the role's purposes
//   department   - the user's department is of the kind the role needs
//   relationship - the role's link to this patient (assignment, open prescription, open lab order, or none)
//   the patient is still admitted

export const PURPOSES = ['TREATMENT', 'MEDICATION_REVIEW', 'LAB_WORK', 'REGISTRATION'];

// relationship: ASSIGNED (active assignment + same department as the patient), OPEN_PRESCRIPTION (a PENDING one),
//               OPEN_LAB_ORDER (an ORDERED one), NONE (any admitted patient of the hospital).
export const POLICY = {
  DOCTOR: {
    purposes: ['TREATMENT'],
    departmentKind: 'CLINICAL',
    relationship: 'ASSIGNED',
    actions: ['LIST_PATIENTS', 'VIEW_RECORD', 'ADD_NOTE', 'ADD_PRESCRIPTION', 'ADD_LAB_ORDER'],
  },
  NURSE: {
    purposes: ['TREATMENT'],
    departmentKind: 'CLINICAL',
    relationship: 'ASSIGNED',
    actions: ['LIST_PATIENTS', 'VIEW_RECORD', 'ADD_VITAL', 'ADD_NOTE'],
  },
  PHARMACIST: {
    purposes: ['MEDICATION_REVIEW'],
    departmentKind: 'PHARMACY',
    relationship: 'OPEN_PRESCRIPTION',
    actions: ['LIST_PATIENTS', 'VIEW_RECORD', 'DISPENSE_PRESCRIPTION'],
  },
  LAB_CHEMIST: {
    purposes: ['LAB_WORK'],
    departmentKind: 'LABORATORY',
    relationship: 'OPEN_LAB_ORDER',
    actions: ['LIST_PATIENTS', 'VIEW_RECORD', 'ADD_LAB_RESULT'],
  },
  RECEPTIONIST: {
    purposes: ['REGISTRATION'],
    departmentKind: 'RECEPTION',
    relationship: 'NONE',
    actions: ['LIST_PATIENTS', 'VIEW_RECORD'],
  },
  // ADMIN is deliberately absent: administrators never reach clinical routes.
};
