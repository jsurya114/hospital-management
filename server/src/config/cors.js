import { env } from './env.js';

// Credentials (cookies) require one explicit origin, never "*".
export const corsOptions = {
  origin: env.CLIENT_ORIGIN,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Purpose'],
  maxAge: 600,
};
