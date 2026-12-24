import { AppError } from '../utils/AppError.js';
import {
  signAccessToken,
  generateRandomToken,
  hashToken,
  REFRESH_TOKEN_TTL_MS,
} from '../utils/tokens.js';
import {
  createSession,
  findSessionByTokenHash,
  findSessionIdByOldTokenHash,
  rotateSessionToken,
  revokeSession,
} from '../repositories/session.repository.js';

const INVALID_SESSION = () => new AppError(401, 'Invalid or expired session', 'INVALID_SESSION');

function makeAccessToken(user, sessionId) {
  return signAccessToken({
    userId: user.id,
    role: user.role,
    hospitalId: user.hospitalId,
    sessionId,
  });
}

// Called after a successful login. Returns both tokens; the controller puts the refresh token in a cookie.
export async function startSession(user, { ipAddress, userAgent }) {
  const refreshToken = generateRandomToken();
  const session = await createSession({
    userId: user.id,
    refreshTokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    ipAddress,
    userAgent,
  });
  return { accessToken: makeAccessToken(user, session.id), refreshToken };
}

// Trades a refresh token for a new access token AND a new refresh token (rotation).
export async function refreshSession(oldRefreshToken, { ipAddress }) {
  if (!oldRefreshToken) throw INVALID_SESSION();

  const oldHash = hashToken(oldRefreshToken);
  const session = await findSessionByTokenHash(oldHash);
  if (!session) {
    // Not a current token. If it is an OLD one, it was probably stolen: kill its whole session.
    const reusedSessionId = await findSessionIdByOldTokenHash(oldHash);
    if (reusedSessionId) await revokeSession(reusedSessionId);
    throw INVALID_SESSION();
  }
  if (session.revokedAt || session.expiresAt <= new Date()) throw INVALID_SESSION();

  // A user who is no longer approved cannot keep a session alive.
  if (session.user.status !== 'APPROVED') {
    await revokeSession(session.id);
    throw INVALID_SESSION();
  }

  const newRefreshToken = generateRandomToken();
  const rotated = await rotateSessionToken({
    sessionId: session.id,
    oldHash,
    newHash: hashToken(newRefreshToken),
    ipAddress,
  });
  if (!rotated) throw INVALID_SESSION(); // lost a race with another refresh using the same token

  const { id, name, email, role, department } = session.user;
  return {
    accessToken: makeAccessToken(session.user, session.id),
    refreshToken: newRefreshToken,
    user: { id, name, email, role, department: department?.name ?? null },
  };
}

// Logout: revoke the session that owns this refresh token, even if the token is an old (rotated) one.
// Always succeeds, even if the token is unknown.
export async function endSession(refreshToken) {
  if (!refreshToken) return;
  const tokenHash = hashToken(refreshToken);
  const session = await findSessionByTokenHash(tokenHash);
  const sessionId = session?.id ?? (await findSessionIdByOldTokenHash(tokenHash));
  if (sessionId) await revokeSession(sessionId);
}
