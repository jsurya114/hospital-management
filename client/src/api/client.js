// All talking to the backend goes through this file.
// The access token lives ONLY in this variable: never in localStorage, sessionStorage or a cookie.
const API = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

let accessToken = null;
let csrfToken = null;
let refreshPromise = null; // set while a refresh request is running
let onAuthLost = () => {}; // AuthContext sets this so the UI can go to /login

export function setOnAuthLost(fn) {
  onAuthLost = fn;
}

export function setAccessToken(token) {
  accessToken = token;
}

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function readError(res) {
  const body = await res.json().catch(() => null);
  const e = body?.error;
  return new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? 'Something went wrong', e?.details);
}

// The CSRF token is needed for cookie-based routes (refresh, logout).
async function ensureCsrfToken() {
  if (csrfToken) return csrfToken;
  const res = await fetch(`${API}/auth/csrf`, { credentials: 'include' });
  if (!res.ok) throw await readError(res);
  csrfToken = (await res.json()).csrfToken;
  return csrfToken;
}

function postWithCsrf(path) {
  return fetch(`${API}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-CSRF-Token': csrfToken },
  });
}

async function runRefresh() {
  await ensureCsrfToken();
  let res = await postWithCsrf('/auth/refresh');
  if (res.status === 403) {
    // The CSRF cookie may have been cleared: get a new token and try once more.
    csrfToken = null;
    await ensureCsrfToken();
    res = await postWithCsrf('/auth/refresh');
  }
  if (!res.ok) throw await readError(res);
  const data = await res.json();
  accessToken = data.accessToken;
  return data; // { accessToken, user }
}

// Only ONE refresh runs at a time. Everyone who asks while it runs gets the same promise.
// (The refresh token rotates, so two parallel refreshes would log the user out.)
export function refreshAccessToken() {
  refreshPromise ??= runRefresh().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

// `purpose` is the reason the user chose for touching patient data; the server checks it on every patient request.
async function send(path, { method = 'GET', body, purpose } = {}, token) {
  try {
    return await fetch(`${API}${path}`, {
      method,
      credentials: 'include',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(purpose ? { 'X-Purpose': purpose } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // The browser's own text ("Failed to fetch") means nothing to a user.
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. Please try again.');
  }
}

// Public routes (register, login): no token, no refresh.
export async function publicRequest(path, options) {
  const res = await send(path, options);
  if (!res.ok) throw await readError(res);
  return res.json();
}

// Protected routes: on a 401, refresh once and retry once. If that fails too, the user is logged out.
export async function authRequest(path, options) {
  const tokenUsed = accessToken;
  let res = await send(path, options, tokenUsed);

  if (res.status === 401) {
    try {
      // If another request already refreshed while ours was running, just retry with the new token.
      if (accessToken === tokenUsed) await refreshAccessToken();
    } catch {
      onAuthLost();
      throw new ApiError(401, 'UNAUTHORIZED', 'Your session has ended. Please log in again.');
    }
    res = await send(path, options, accessToken);
    if (res.status === 401) {
      onAuthLost();
      throw new ApiError(401, 'UNAUTHORIZED', 'Your session has ended. Please log in again.');
    }
  }

  if (!res.ok) throw await readError(res);
  return res.status === 204 ? null : res.json(); // 204 has no body
}

// Throws if the server could not end the session, so the UI never claims "logged out" falsely.
export async function logoutRequest() {
  await ensureCsrfToken();
  let res = await postWithCsrf('/auth/logout');
  if (res.status === 403) {
    // The CSRF cookie may have been cleared: get a new token and try once more.
    csrfToken = null;
    await ensureCsrfToken();
    res = await postWithCsrf('/auth/logout');
  }
  if (!res.ok) throw await readError(res);
  accessToken = null; // forget the token only after the server confirmed
}
