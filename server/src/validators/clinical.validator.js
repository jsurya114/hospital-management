import { z } from 'zod';

const uuid = z.string().uuid();
export const patientParamsSchema = z.object({ id: uuid });
export const prescriptionParamsSchema = z.object({ id: uuid, prescriptionId: uuid });
export const labOrderParamsSchema = z.object({ id: uuid, orderId: uuid });

const text = (max) => z.string().trim().min(1).max(max);

export const noteSchema = z.object({ body: text(2000) });

export const vitalSchema = z.object({
  heartRate: z.number().int().min(20).max(300),
  bpSystolic: z.number().int().min(50).max(300),
  bpDiastolic: z.number().int().min(30).max(200),
  tempC: z.number().min(30).max(45),
  spo2: z.number().int().min(50).max(100),
});

export const prescriptionSchema = z.object({
  drug: text(100), dose: text(50), route: text(30), frequency: text(50),
});

export const labOrderSchema = z.object({ test: text(100) });

export const labResultSchema = z.object({ value: text(50), unit: text(20), referenceRange: text(50) });
