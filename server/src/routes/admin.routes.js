import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { registrationIdSchema, approveSchema } from '../validators/admin.validator.js';
import { listRegistrations, getDepartments, approve, reject, getStaff, resetMfaForUser } from '../controllers/admin.controller.js';

const router = Router();

// Every admin route needs a valid login AND the ADMIN role.
router.use(requireAuth, requireRole('ADMIN'));

router.get('/registrations', listRegistrations);
router.get('/departments', getDepartments);
router.post('/registrations/:id/approve', validateParams(registrationIdSchema), validateBody(approveSchema), approve);
router.post('/registrations/:id/reject', validateParams(registrationIdSchema), reject);
router.get('/staff', getStaff);
router.post('/users/:id/reset-mfa', validateParams(registrationIdSchema), resetMfaForUser);

export default router;
