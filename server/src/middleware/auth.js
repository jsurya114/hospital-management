import { AppError } from '../utils/AppError.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { findSessionWithUser } from '../repositories/session.repository.js';

// One message for every failure, so a caller learns nothing about why.
const unauthorized = () => new AppError(401, 'Authentication required', 'UNAUTHORIZED');

function readBearerToken(req) {
  const header = req.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  return scheme === 'Bearer' && token ? token : null;
}

// Puts the logged-in user on req.user. Everything except the signature check is read from the database.
export async function requireAuth(req, _res, next) {
  try {
    const token = readBearerToken(req);
    if (!token) return next(unauthorized());

    let claims;
    try {
      claims = verifyAccessToken(token); // bad signature, wrong algorithm, expired, missing claims
    } catch {
      return next(unauthorized());
    }

    const session = await findSessionWithUser(claims.sid);
    if (!session) return next(unauthorized());
    if (session.userId !== claims.sub) return next(unauthorized()); // token and session must match
    if (session.revokedAt || session.expiresAt <= new Date()) return next(unauthorized());
    if (session.user.status !== 'APPROVED') return next(unauthorized());

    req.user = session.user; // role and hospitalId from the database
    req.sessionId = claims.sid;
    next();
  } catch (err) {
    next(err);
  }
}

// Use after requireAuth. Example: router.get('/x', requireAuth, requireRole('ADMIN'), handler)
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return next(new AppError(403, 'You do not have permission to do this', 'FORBIDDEN'));
    }
    next();
  };
}
