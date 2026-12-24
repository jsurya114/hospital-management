import { z } from 'zod';

// ADMIN is not in this list, so nobody can register as an admin.
export const SELF_REGISTER_ROLES = ['DOCTOR', 'NURSE', 'PHARMACIST', 'LAB_CHEMIST', 'RECEPTIONIST'];

// Unknown fields (status, hospitalId, ...) are dropped by zod, so they never reach the service.
export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(12, 'Password must be at least 12 characters').max(128),
  hospitalCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, 'Invalid hospital ID'),
  role: z.enum(SELF_REGISTER_ROLES),
});

// Login does not enforce password rules: a wrong password is just "wrong", never a hint.
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(128),
});
