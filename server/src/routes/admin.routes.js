import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { registrationIdSchema, approveSchema } from '../validators/admin.validator.js';
import { listRegistrations, getDepartments, approve, reject } from '../controllers/admin.controller.js';

const router = Router();

// Every admin route needs a valid login AND the ADMIN role.
router.use(requireAuth, requireRole('ADMIN'));

router.get('/registrations', listRegistrations);
router.get('/departments', getDepartments);
router.post('/registrations/:id/approve', validateParams(registrationIdSchema), validateBody(approveSchema), approve);
router.post('/registrations/:id/reject', validateParams(registrationIdSchema), reject);

export default router;
