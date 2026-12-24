import { Router } from 'express';
import { register } from '../controllers/auth.controller.js';
import { validateBody } from '../middleware/validate.js';
import { registerLimiter } from '../middleware/rateLimiter.js';
import { registerSchema } from '../validators/auth.validator.js';

const router = Router();

router.post('/register', registerLimiter, validateBody(registerSchema), register);

export default router;
