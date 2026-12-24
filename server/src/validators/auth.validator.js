import { z } from 'zod';

// ADMIN is not in this list, so nobody can request or be assigned the admin role.
export const STAFF_ROLES = ['DOCTOR', 'NURSE', 'PHARMACIST', 'LAB_CHEMIST', 'RECEPTIONIST'];

const emailField = z.string().trim().toLowerCase().email().max(254);

// Step 1 of registration: only an email.
export const registerStartSchema = z.object({ email: emailField });

// Step 2: the link's token plus the profile. Unknown fields (status, hospitalId, email...) are dropped by zod.
// The email is NOT accepted here: it comes from the token.
export const registerCompleteSchema = z.object({
  token: z.string().min(20).max(200),
  name: z.string().trim().min(2).max(100),
  password: z.string().min(12, 'Password must be at least 12 characters').max(128),
  hospitalCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, 'Invalid hospital ID'),
  role: z.enum(STAFF_ROLES),
});

// Login does not enforce password rules: a wrong password is just "wrong", never a hint.
export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1).max(128),
});

const mfaToken = z.string().min(20).max(200);
const code = z.string().trim().min(6).max(32); // 6-digit code, or a recovery code like abcd-efgh-jkmn-pqrs

export const mfaStartSchema = z.object({ mfaToken });
export const mfaCodeSchema = z.object({ mfaToken, code });
