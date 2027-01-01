import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { guard } from '../middleware/patientAccess.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import {
  patientParamsSchema, prescriptionParamsSchema, labOrderParamsSchema,
  noteSchema, vitalSchema, prescriptionSchema, labOrderSchema, labResultSchema,
} from '../validators/clinical.validator.js';
import * as c from '../controllers/clinical.controller.js';

const router = Router();
router.use(requireAuth);

// For every route: the guard decides first (hospital, role, purpose, department, relationship) and writes the
// audit entry, and only then are the ids and the body checked. So a malformed id is logged as a request, and a
// person without access learns nothing from validation errors.
const onPatient = validateParams(patientParamsSchema);

router.get('/purposes', c.purposes); // which purposes this role may choose: no patient data
router.get('/', guard('LIST_PATIENTS'), c.list);
router.get('/:id', guard('VIEW_RECORD'), onPatient, c.show);
router.post('/:id/notes', guard('ADD_NOTE'), onPatient, validateBody(noteSchema), c.note);
router.post('/:id/vitals', guard('ADD_VITAL'), onPatient, validateBody(vitalSchema), c.vital);
router.post('/:id/prescriptions', guard('ADD_PRESCRIPTION'), onPatient, validateBody(prescriptionSchema), c.prescription);
router.post('/:id/lab-orders', guard('ADD_LAB_ORDER'), onPatient, validateBody(labOrderSchema), c.labOrder);
router.post(
  '/:id/prescriptions/:prescriptionId/dispense',
  guard('DISPENSE_PRESCRIPTION'), validateParams(prescriptionParamsSchema), c.dispense,
);
router.post(
  '/:id/lab-orders/:orderId/results',
  guard('ADD_LAB_RESULT'), validateParams(labOrderParamsSchema), validateBody(labResultSchema), c.labResult,
);

export default router;
