import { Router } from 'express';
import { healthController } from '../controllers/health.controller.js';
import authRoutes from './auth.routes.js';

const router = Router();
router.get('/health', healthController);
router.use('/auth', authRoutes);

export default router;
