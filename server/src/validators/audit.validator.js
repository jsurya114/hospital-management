import { z } from 'zod';

export const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  beforeSeq: z.coerce.number().int().min(1).optional(),
  result: z.enum(['ALLOWED', 'DENIED']).optional(),
});
