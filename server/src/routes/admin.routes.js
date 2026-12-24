import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateParams } from '../middleware/validate.js';
import { registrationIdSchema } from '../validators/admin.validator.js';
import {
  listRegistrations,
  approveRegistration,
  rejectRegistration,
} from '../controllers/admin.controller.js';

const router = Router();

// Every admin route needs a valid login AND the ADMIN role.
router.use(requireAuth, requireRole('ADMIN'));

router.get('/registrations', listRegistrations);
router.post('/registrations/:id/approve', validateParams(registrationIdSchema), approveRegistration);
router.post('/registrations/:id/reject', validateParams(registrationIdSchema), rejectRegistration);

export default router;
