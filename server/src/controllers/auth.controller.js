import crypto from 'node:crypto';
import { requestRegistrationLink, completeRegistration, loginUser } from '../services/auth.service.js';
import { beginMfaChallenge, startSetup, confirmSetup, verifyLogin } from '../services/mfa.service.js';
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

// A correct password does NOT log you in. It only starts an MFA challenge (5 minutes, no tokens).
export async function login(req, res, next) {
  try {
    const loggedIn = await loginUser({
      ...req.body,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.json(await beginMfaChallenge(loggedIn)); // { mfaToken, mfaStatus }
  } catch (err) {
    next(err);
  }
}

const requestMeta = (req) => ({ ipAddress: req.ip, userAgent: req.get('user-agent') });

// Tokens are issued only here, after the MFA code was accepted.
async function finishLogin(req, res, user, extra = {}) {
  const { accessToken, refreshToken } = await startSession(user, requestMeta(req));
  setRefreshCookie(res, refreshToken);
  const { id, name, email, role, department } = user; // hospitalId stays out of the response body
  res.json({ accessToken, user: { id, name, email, role, department }, ...extra });
}

export async function mfaSetupStart(req, res, next) {
  try {
    res.json(await startSetup(req.body));
  } catch (err) {
    next(err);
  }
}

export async function mfaSetupConfirm(req, res, next) {
  try {
    const { user, recoveryCodes } = await confirmSetup({ ...req.body, meta: requestMeta(req) });
    await finishLogin(req, res, user, { recoveryCodes }); // recovery codes are shown once, only here
  } catch (err) {
    next(err);
  }
}

export async function mfaVerify(req, res, next) {
  try {
    const { user } = await verifyLogin({ ...req.body, meta: requestMeta(req) });
    await finishLogin(req, res, user);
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
