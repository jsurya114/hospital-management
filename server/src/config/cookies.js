import { env } from './env.js';
import { REFRESH_TOKEN_TTL_MS } from '../utils/tokens.js';

export const REFRESH_COOKIE = 'refresh_token';
export const CSRF_COOKIE = 'csrf_token';

// JavaScript can never read this cookie, and the browser sends it only to /api/auth.
const refreshCookieBase = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'strict',
  path: '/api/auth',
};

export function setRefreshCookie(res, refreshToken) {
  res.cookie(REFRESH_COOKIE, refreshToken, { ...refreshCookieBase, maxAge: REFRESH_TOKEN_TTL_MS });
}

export function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE, refreshCookieBase);
}

// Not httpOnly on purpose: the double-submit check needs the client to send the same value in a header.
export function setCsrfCookie(res, csrfToken) {
  res.cookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: 'strict',
    path: '/',
  });
}
