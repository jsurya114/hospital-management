import { Router } from 'express';
import { register, registerComplete, login, csrfToken, refresh, logout, me } from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { validateBody } from '../middleware/validate.js';
import { registerLimiter, registerCompleteLimiter, loginLimiter, refreshLimiter } from '../middleware/rateLimiter.js';
import { registerStartSchema, registerCompleteSchema, loginSchema } from '../validators/auth.validator.js';

const router = Router();

router.post('/register', registerLimiter, validateBody(registerStartSchema), register);
router.post('/register/complete', registerCompleteLimiter, validateBody(registerCompleteSchema), registerComplete);
router.post('/login', loginLimiter, validateBody(loginSchema), login);
router.get('/csrf', csrfToken);
router.post('/refresh', refreshLimiter, requireCsrf, refresh);
router.post('/logout', refreshLimiter, requireCsrf, logout);
router.get('/me', requireAuth, me);

export default router;
