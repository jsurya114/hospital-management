import { once } from 'node:events';
import crypto from 'node:crypto';
import argon2 from 'argon2';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { getTransport } from '../src/config/mailer.js';
import { startSession } from '../src/services/session.service.js';
import { generateRandomToken, hashToken } from '../src/utils/tokens.js';

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'correct-horse-battery-staple';

let base;
let server;

// Every email the app sends in tests is recorded here instead of delivered (the test transport builds the
// message and sends nothing). This is how tests read the login code. `failMail` makes sending fail on purpose.
const mails = [];
let failMail = false;
export const clearMails = () => { mails.length = 0; };
export const setMailFailure = (on) => { failMail = on; };
const codeOf = (mail) => mail.text.match(/login code is (\d{6})/)?.[1];
export const mailsTo = (email) => mails.filter((m) => m.to === email);
// The newest login code that was emailed to this address.
export const latestCode = (email) => codeOf(mailsTo(email).at(-1));
export const allCodes = () => mails.map(codeOf).filter(Boolean);

export async function startServer() {
  const transport = await getTransport();
  const realSend = transport.sendMail.bind(transport);
  transport.sendMail = async (mail) => {
    if (failMail) throw new Error('smtp down');
    mails.push(mail);
    return realSend(mail);
  };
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
  // The audit log refuses TRUNCATE on purpose; the test database switches that off just for the wipe.
  await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" DISABLE TRIGGER "AuditLog_no_truncate"');
  try {
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  } finally {
    await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" ENABLE TRIGGER "AuditLog_no_truncate"');
  }
}

// A department is given as a name (CLINICAL) or as { name, kind }.
export async function createHospital(code, departments = ['Cardiology', 'Pharmacy']) {
  const hospital = await prisma.hospital.create({
    data: {
      hospitalCode: code,
      name: `Hospital ${code}`,
      departments: { create: departments.map((d) => (typeof d === 'string' ? { name: d } : d)) },
    },
    include: { departments: true },
  });
  return hospital;
}

let emailCounter = 0;
export const newEmail = (prefix = 'user') => `${prefix}${++emailCounter}@test.example`;

// Creates a user straight in the database (fast). Returns the row plus the plain password.
export async function createUser({
  hospital, email = newEmail(), name = 'Test User', role = 'DOCTOR', status = 'APPROVED',
  requestedRole, department, verified = true, password = PASSWORD,
}) {
  const id = crypto.randomUUID();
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
    },
  });
  return { ...user, password };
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

// ---------- login and email code ----------

export const login = (email, password = PASSWORD, ip) => api('POST', '/auth/login', { body: { email, password }, ip });
export const verifyCode = (challengeToken, code, ip) => api('POST', '/auth/otp/verify', { body: { challengeToken, code }, ip });
export const resendCode = (challengeToken, ip) => api('POST', '/auth/otp/resend', { body: { challengeToken }, ip });

// Password step. Returns the response, the challenge token and the code that was emailed.
export async function startLogin(user) {
  const res = await login(user.email, user.password);
  return { res, challengeToken: res.body.challengeToken, code: latestCode(user.email) };
}

// The whole login: password, then the emailed code.
export async function fullLogin(user) {
  const { challengeToken, code } = await startLogin(user);
  return verifyCode(challengeToken, code);
}

// Pretends the current code was sent `ms` ago (to get past the 60-second resend wait without sleeping).
export const backdateCode = (challengeToken, ms = 61_000) =>
  prisma.loginChallenge.updateMany({ where: { tokenHash: hashToken(challengeToken) }, data: { codeSentAt: new Date(Date.now() - ms) } });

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
