import crypto from 'node:crypto';
import { requestRegistrationLink, completeRegistration, loginUser } from '../services/auth.service.js';
import { startSession, refreshSession, endSession } from '../services/session.service.js';
import { REFRESH_COOKIE, setRefreshCookie, clearRefreshCookie, setCsrfCookie } from '../config/cookies.js';

export function register(req, res) {
  // The work runs in the background and is not awaited. The response is sent before we know whether the
  // email has an account, so response time cannot reveal it. Errors are logged without the email address.
  requestRegistrationLink(req.body.email).catch(() => console.error('Registration link request failed'));

  res.status(202).json({
    message: 'If this email can be registered, we have sent a link to it. The link works once and expires in 30 minutes.',
  });
}

export async function registerComplete(req, res, next) {
  try {
    await completeRegistration(req.body);
    res.status(201).json({
      message: 'Registration complete. A hospital admin must approve your account before you can log in.',
    });
  } catch (err) {
    next(err);
  }
}

export async function login(req, res, next) {
  try {
    const meta = { ipAddress: req.ip, userAgent: req.get('user-agent') };
    const loggedIn = await loginUser({ ...req.body, ...meta });
    // Step 9 (MFA) will go between these two lines: no tokens until MFA passes.
    const { accessToken, refreshToken } = await startSession(loggedIn, meta);
    const { id, name, email, role, department } = loggedIn; // hospitalId stays out of the response body
    const user = { id, name, email, role, department };

    setRefreshCookie(res, refreshToken);
    res.json({ accessToken, user });
  } catch (err) {
    next(err);
  }
}

// The client calls this once on page load to get a CSRF token for the cookie-based routes.
export function csrfToken(_req, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  setCsrfCookie(res, token);
  res.json({ csrfToken: token });
}

export async function refresh(req, res, next) {
  try {
    const { accessToken, refreshToken, user } = await refreshSession(req.cookies?.[REFRESH_COOKIE], {
      ipAddress: req.ip,
    });
    setRefreshCookie(res, refreshToken);
    res.json({ accessToken, user });
  } catch (err) {
    if (err.code === 'INVALID_SESSION') clearRefreshCookie(res);
    next(err);
  }
}

export async function logout(req, res, next) {
  try {
    await endSession(req.cookies?.[REFRESH_COOKIE]);
    clearRefreshCookie(res);
    res.json({ message: 'Logged out' });
  } catch (err) {
    next(err);
  }
}

export function me(req, res) {
  const { id, name, email, role, hospitalId, department } = req.user;
  res.json({ user: { id, name, email, role, hospitalId, department: department?.name ?? null } });
}
