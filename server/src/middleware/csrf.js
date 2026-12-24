import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { CSRF_COOKIE } from '../config/cookies.js';
import { AppError } from '../utils/AppError.js';

const forbidden = () => new AppError(403, 'Request blocked', 'CSRF');

// Use on every route that relies on a cookie. Two checks:
// 1. If the browser sent an Origin header, it must be our client.
// 2. The X-CSRF-Token header must equal the csrf_token cookie (another site cannot read or set either).
export function requireCsrf(req, _res, next) {
  const origin = req.get('origin');
  if (origin && origin !== env.CLIENT_ORIGIN) return next(forbidden());

  const cookieToken = req.cookies?.[CSRF_COOKIE];
  const headerToken = req.get('x-csrf-token');
  if (!cookieToken || !headerToken) return next(forbidden());

  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return next(forbidden());

  next();
}
