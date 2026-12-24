import { z } from 'zod';
import { STAFF_ROLES } from './auth.validator.js';

export const registrationIdSchema = z.object({ id: z.string().uuid() });

// The admin confirms or changes the role and picks a department. ADMIN is not in STAFF_ROLES.
export const approveSchema = z.object({
  role: z.enum(STAFF_ROLES),
  departmentId: z.string().uuid(),
});
