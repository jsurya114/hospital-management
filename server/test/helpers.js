import { once } from 'node:events';
import crypto from 'node:crypto';
import argon2 from 'argon2';
import { generateSecret, generateSync } from 'otplib';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { encryptSecret } from '../src/utils/crypto.js';
import { startSession } from '../src/services/session.service.js';
import { generateRandomToken, hashToken } from '../src/utils/tokens.js';

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'correct-horse-battery-staple';

let base;
let server;

export async function startServer() {
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api`;
}

export async function stopServer() {
  server.close();
  await prisma.$disconnect();
}

// A different fake client IP for every call, so per-IP rate limits never get in the way of other tests.
let ipCounter = 0;
export const newIp = () => `10.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}.1`;

// Sends a request and returns { status, body, cookies (name -> value), setCookie (raw lines) }.
export async function api(method, path, { body, token, cookies, headers = {}, ip } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookies ? { Cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
      'X-Forwarded-For': ip ?? newIp(),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie();
  const out = {};
  for (const line of setCookie) {
    const [pair] = line.split(';');
    out[pair.slice(0, pair.indexOf('='))] = pair.slice(pair.indexOf('=') + 1);
  }
  return { status: res.status, body: await res.json().catch(() => ({})), cookies: out, setCookie, headers: res.headers };
}

// POST to a cookie-protected route with a matching CSRF cookie and header, like the real client.
export function postWithCsrf(path, { refreshToken, origin = ORIGIN, csrf = 'test-csrf-value', ip } = {}) {
  return api('POST', path, {
    cookies: { ...(refreshToken ? { refresh_token: refreshToken } : {}), csrf_token: csrf },
    headers: { 'X-CSRF-Token': csrf, ...(origin ? { Origin: origin } : {}) },
    ip,
  });
}

// ---------- database ----------

// Deletes all rows. Refuses to run unless the connected database is a *_test one.
export async function resetDb() {
  const [{ db }] = await prisma.$queryRaw`SELECT current_database() AS db`;
  if (!db.endsWith('_test')) throw new Error(`Refusing to wipe "${db}": not a test database.`);
  const tables = await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

export async function createHospital(code, departments = ['Cardiology', 'Pharmacy']) {
  const hospital = await prisma.hospital.create({
    data: { hospitalCode: code, name: `Hospital ${code}`, departments: { create: departments.map((name) => ({ name })) } },
    include: { departments: true },
  });
  return hospital;
}

let emailCounter = 0;
export const newEmail = (prefix = 'user') => `${prefix}${++emailCounter}@test.example`;

// Creates a user straight in the database (fast). With mfa: true the user already has MFA set up.
// Returns the row plus the plain password and (if MFA is on) the TOTP secret.
export async function createUser({
  hospital, email = newEmail(), name = 'Test User', role = 'DOCTOR', status = 'APPROVED',
  requestedRole, department, verified = true, mfa = false, password = PASSWORD,
}) {
  const id = crypto.randomUUID();
  const mfaSecret = mfa ? generateSecret() : null;
  const user = await prisma.user.create({
    data: {
      id,
      hospitalId: hospital.id,
      email,
      name,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 4096, timeCost: 2 }),
      requestedRole: requestedRole ?? role ?? 'DOCTOR',
      role: status === 'PENDING' ? null : role,
      departmentId: department?.id ?? null,
      status,
      emailVerifiedAt: verified ? new Date() : null,
      ...(mfa ? { mfaSecretEnc: encryptSecret(mfaSecret, id), mfaEnabledAt: new Date() } : {}),
    },
  });
  return { ...user, password, mfaSecret };
}

// A logged-in session without going through the login screens. Returns { accessToken, refreshToken }.
export function sessionFor(user) {
  return startSession(user, { ipAddress: '127.0.0.1', userAgent: 'test' });
}

// A registration link with a token we know (the real one only exists inside the email).
export async function createRegistrationLink(email, { expiresInMs = 30 * 60 * 1000 } = {}) {
  const token = generateRandomToken();
  await prisma.registrationToken.create({
    data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + expiresInMs) },
  });
  return token;
}

// ---------- login and MFA ----------

// A valid 6-digit code. stepsAhead = 1 gives the next 30-second code (used when the current one was already spent).
export const totp = (secret, stepsAhead = 0) =>
  generateSync({ secret, epoch: Math.floor(Date.now() / 1000) + stepsAhead * 30 });

export const login = (email, password = PASSWORD, ip) => api('POST', '/auth/login', { body: { email, password }, ip });

export async function mfaTokenFor(user) {
  const res = await login(user.email, user.password);
  return res.body.mfaToken;
}

// Whole login for a user who already has MFA: password, then a code that has not been used yet.
export async function fullLogin(user, stepsAhead = 1) {
  const mfaToken = await mfaTokenFor(user);
  return api('POST', '/auth/mfa/verify', { body: { mfaToken, code: totp(user.mfaSecret, stepsAhead) } });
}

// Registration does its work after answering (on purpose, so timing reveals nothing). Wait until it shows up.
export async function eventually(check, { tries = 50, delayMs = 40 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    last = await check();
    if (last) return last;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error('Condition was not met in time');
}
