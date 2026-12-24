import { Router } from 'express';
import { healthController } from '../controllers/health.controller.js';
import authRoutes from './auth.routes.js';
import adminRoutes from './admin.routes.js';

const router = Router();
router.get('/health', healthController);
router.use('/auth', authRoutes);
router.use('/admin', adminRoutes);

export default router;
