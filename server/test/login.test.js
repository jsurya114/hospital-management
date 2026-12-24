import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/config/prisma.js';
import { api, login, startServer, stopServer, resetDb, createHospital, createUser, newEmail, newIp, PASSWORD } from './helpers.js';

let hospital;
before(startServer);
after(stopServer);
beforeEach(async () => {
  await resetDb();
  hospital = await createHospital('HSP001');
});

test('a correct password gives only an MFA challenge: no cookie, no access token', async () => {
  const user = await createUser({ hospital, mfa: true });
  const res = await login(user.email);
  assert.equal(res.status, 200);
  assert.equal(res.body.mfaStatus, 'CODE_REQUIRED');
  assert.ok(res.body.mfaToken);
  assert.equal(res.body.accessToken, undefined);
  assert.deepEqual(res.setCookie, []);
  assert.equal(await prisma.session.count(), 0, 'no session before the code is verified');
});

test('every kind of login failure gives the same 401 answer', async () => {
  const ok = await createUser({ hospital });
  const pending = await createUser({ hospital, status: 'PENDING' });
  const rejected = await createUser({ hospital, status: 'REJECTED' });
  const answers = [
    await login(newEmail('ghost')), // unknown email
    await login(ok.email, 'wrong-password-123'),
    await login(pending.email),
    await login(rejected.email),
  ];
  for (const a of answers) {
    assert.equal(a.status, 401);
    assert.deepEqual(a.body, answers[0].body);
  }
  // The real reason is kept only in the log table.
  const reasons = (await prisma.loginAttempt.findMany({ where: { success: false } })).map((a) => a.failureReason).sort();
  assert.deepEqual(reasons, ['ACCOUNT_PENDING', 'ACCOUNT_REJECTED', 'BAD_PASSWORD', 'UNKNOWN_EMAIL']);
});

test('5 wrong passwords lock the email: even the right password is refused afterwards', async () => {
  const user = await createUser({ hospital });
  for (let i = 0; i < 5; i++) assert.equal((await login(user.email, 'wrong-password-123')).status, 401);

  const locked = await login(user.email, PASSWORD);
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error.code, 'ACCOUNT_LOCKED');
  assert.ok((await prisma.loginAttempt.count({ where: { failureReason: 'LOCKED' } })) >= 1);

  const other = await createUser({ hospital });
  assert.equal((await login(other.email)).status, 200, 'other emails are not affected');
});

test('lockout: an unknown email locks the same way as a real one', async () => {
  const ghost = newEmail('ghost');
  for (let i = 0; i < 5; i++) await login(ghost, 'x'.repeat(12));
  assert.equal((await login(ghost)).status, 429);
});

test('lockout expires after the 15-minute window', async () => {
  const user = await createUser({ hospital });
  for (let i = 0; i < 5; i++) await login(user.email, 'wrong-password-123');
  assert.equal((await login(user.email)).status, 429);
  // Move the failures 16 minutes into the past.
  await prisma.$executeRaw`UPDATE "LoginAttempt" SET "createdAt" = "createdAt" - interval '16 minutes'`;
  assert.equal((await login(user.email)).status, 200);
});

test('10 parallel wrong passwords: only 5 are checked, 5 are locked out', async () => {
  const user = await createUser({ hospital });
  const results = await Promise.all(Array.from({ length: 10 }, () => login(user.email, 'wrong-password-123')));
  assert.equal(results.filter((r) => r.status === 401).length, 5);
  assert.equal(results.filter((r) => r.status === 429).length, 5);
  assert.equal(await prisma.loginAttempt.count({ where: { failureReason: 'BAD_PASSWORD' } }), 5);
});

test('per-IP rate limit on login answers 429', async () => {
  const ip = newIp();
  const statuses = [];
  for (let i = 0; i < 21; i++) statuses.push((await login(newEmail('rl'), 'wrong-password-123', ip)).status);
  assert.equal(statuses.filter((s) => s === 401).length, 20);
  assert.equal(statuses[20], 429);
});

test('input is validated: missing fields and wrong types give 400', async () => {
  assert.equal((await api('POST', '/auth/login', { body: {} })).status, 400);
  assert.equal((await api('POST', '/auth/login', { body: { email: 'a@b.example', password: 123 } })).status, 400);
  assert.equal((await api('POST', '/auth/login', { body: { email: { $ne: '' }, password: 'x' } })).status, 400);
});

test('responses are never cached and carry security headers', async () => {
  const res = await login(newEmail('ghost'));
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
});
