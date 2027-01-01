import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import { recordAdminAction } from '../middleware/patientAccess.js';
import { auditQuerySchema } from '../validators/audit.validator.js';
import * as audit from '../controllers/adminAudit.controller.js';
import { registrationIdSchema, approveSchema } from '../validators/admin.validator.js';
import { patientIdSchema, assignmentParamsSchema, createPatientSchema, assignStaffSchema } from '../validators/patient.validator.js';
import {
  createPatient, listPatients, showPatient, listAssignable, assign, unassign, dischargePatient,
} from '../controllers/adminPatient.controller.js';
import { listRegistrations, getDepartments, approve, reject, getStaff } from '../controllers/admin.controller.js';

const router = Router();

// Every admin route needs a valid login AND the ADMIN role.
router.use(requireAuth, requireRole('ADMIN'));

router.get('/registrations', listRegistrations);
router.get('/departments', getDepartments);
router.post('/registrations/:id/approve', validateParams(registrationIdSchema), validateBody(approveSchema), approve);
router.post('/registrations/:id/reject', validateParams(registrationIdSchema), reject);
router.get('/staff', getStaff);

// Patients: demographics, department and assignments only. Clinical data has no admin route at all.
router.get('/patients', listPatients);
router.post('/patients', validateBody(createPatientSchema), createPatient);
router.get('/patients/:id', validateParams(patientIdSchema), showPatient);
router.get('/patients/:id/assignable-staff', validateParams(patientIdSchema), listAssignable);
router.post('/patients/:id/assignments', validateParams(patientIdSchema), validateBody(assignStaffSchema), assign);
router.delete('/patients/:id/assignments/:assignmentId', validateParams(assignmentParamsSchema), unassign);
router.post('/patients/:id/discharge', validateParams(patientIdSchema), dischargePatient);

// The audit log of the admin's own hospital. Reading it is recorded in the log as well.
router.get('/audit', validateQuery(auditQuerySchema), recordAdminAction('VIEW_AUDIT_LOG'), audit.list);
router.get('/audit/verify', recordAdminAction('VERIFY_AUDIT_LOG'), audit.verify);

export default router;
