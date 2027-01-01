import { z } from 'zod';

const uuid = z.string().uuid();
export const patientIdSchema = z.object({ id: uuid });
export const assignmentParamsSchema = z.object({ id: uuid, assignmentId: uuid });

// An optional text field: an empty string counts as "not given".
const optionalText = (max) =>
  z.string().trim().max(max).optional().transform((v) => v || undefined);

const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Invalid phone number');

const dateOfBirth = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; // rejects 2020-02-31
  }, 'Not a real date')
  .refine((v) => v >= '1900-01-01' && new Date(`${v}T00:00:00Z`) <= new Date(), 'Date of birth is out of range');

// hospitalId, status, mrn and createdById are NOT accepted here (zod drops unknown fields).
export const createPatientSchema = z.object({
  name: z.string().trim().min(2).max(100),
  dateOfBirth,
  sex: z.enum(['FEMALE', 'MALE', 'OTHER']),
  phone,
  address: optionalText(200),
  emergencyContactName: optionalText(100),
  emergencyContactPhone: phone.optional().or(z.literal('').transform(() => undefined)),
  departmentId: uuid,
});

export const assignStaffSchema = z.object({ userId: uuid });
