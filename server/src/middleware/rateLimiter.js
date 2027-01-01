import { rateLimit } from 'express-rate-limit';

// One limiter per route group; each counts requests per IP.
function limiter({ windowMs, limit }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
      }),
  });
}

export const registerLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: 10 });
export const registerCompleteLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: 10 });
export const loginLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: 20 });
export const refreshLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: 30 });
export const otpVerifyLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: 30 });
export const otpResendLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: 10 });
