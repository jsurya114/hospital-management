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

// For every route: the id is checked, then the guard decides (hospital, role, purpose, department,
// relationship), and only then is the body read. The guard comes before the body check on purpose,
// so a person without access learns nothing from validation errors.
const onPatient = validateParams(patientParamsSchema);

router.get('/purposes', c.purposes); // which purposes this role may choose: no patient data
router.get('/', guard('LIST_PATIENTS'), c.list);
router.get('/:id', onPatient, guard('VIEW_RECORD'), c.show);
router.post('/:id/notes', onPatient, guard('ADD_NOTE'), validateBody(noteSchema), c.note);
router.post('/:id/vitals', onPatient, guard('ADD_VITAL'), validateBody(vitalSchema), c.vital);
router.post('/:id/prescriptions', onPatient, guard('ADD_PRESCRIPTION'), validateBody(prescriptionSchema), c.prescription);
router.post('/:id/lab-orders', onPatient, guard('ADD_LAB_ORDER'), validateBody(labOrderSchema), c.labOrder);
router.post(
  '/:id/prescriptions/:prescriptionId/dispense',
  validateParams(prescriptionParamsSchema), guard('DISPENSE_PRESCRIPTION'), c.dispense,
);
router.post(
  '/:id/lab-orders/:orderId/results',
  validateParams(labOrderParamsSchema), guard('ADD_LAB_RESULT'), validateBody(labResultSchema), c.labResult,
);

export default router;
