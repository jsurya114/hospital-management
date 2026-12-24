import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { prisma } from '../src/config/prisma.js';
import { env } from '../src/config/env.js';
import { api, postWithCsrf, sessionFor, startServer, stopServer, resetDb, createHospital, createUser } from './helpers.js';

let hospital, user;
before(startServer);
after(stopServer);
beforeEach(async () => {
  await resetDb();
  hospital = await createHospital('HSP001');
  user = await createUser({ hospital, role: 'DOCTOR' });
});

const me = (token) => api('GET', '/auth/me', { token });
const refresh = (refreshToken, opts) => postWithCsrf('/auth/refresh', { refreshToken, ...opts });

function forgedToken(claims, secret = env.JWT_ACCESS_SECRET, options = {}) {
  return jwt.sign(claims, secret, { algorithm: 'HS256', issuer: 'hospital-platform', audience: 'hospital-platform-api', ...options });
}

test('a good access token works and shows role and hospital from the database', async () => {
  const { accessToken } = await sessionFor(user);
  const res = await me(accessToken);
  assert.equal(res.status, 200);
  assert.equal(res.body.user.hospitalId, hospital.id);
  assert.equal(res.body.user.role, 'DOCTOR');
});

test('missing, garbage, wrongly signed, expired and incomplete tokens are all 401', async () => {
  const { accessToken } = await sessionFor(user);
  const session = await prisma.session.findFirst();
  const claims = { role: 'DOCTOR', hospitalId: hospital.id, sid: session.id };
  const cases = {
    none: undefined,
    garbage: 'not.a.token',
    otherSecret: forgedToken(claims, 'x'.repeat(40), { subject: user.id }),
    expired: forgedToken(claims, env.JWT_ACCESS_SECRET, { subject: user.id, expiresIn: -10 }),
    wrongAudience: jwt.sign(claims, env.JWT_ACCESS_SECRET, { subject: user.id, issuer: 'hospital-platform', audience: 'other' }),
    noSession: forgedToken({ role: 'DOCTOR', hospitalId: hospital.id }, env.JWT_ACCESS_SECRET, { subject: user.id }),
    alsoAlgNone: accessToken.split('.').slice(0, 2).join('.') + '.', // signature removed
  };
  for (const [name, token] of Object.entries(cases)) {
    assert.equal((await me(token)).status, 401, name);
  }
  const noneAlg = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${accessToken.split('.')[1]}.`;
  assert.equal((await me(noneAlg)).status, 401, 'alg none');
});

test('a valid token for another person\'s session is refused (sub must match the session owner)', async () => {
  const other = await createUser({ hospital, role: 'DOCTOR' });
  await sessionFor(other);
  const otherSession = await prisma.session.findFirst({ where: { userId: other.id } });
  const token = forgedToken({ role: 'DOCTOR', hospitalId: hospital.id, sid: otherSession.id }, env.JWT_ACCESS_SECRET, { subject: user.id });
  assert.equal((await me(token)).status, 401);
});

test('role changes and rejection apply immediately, even with an old token', async () => {
  const admin = await createUser({ hospital, role: 'ADMIN' });
  const { accessToken } = await sessionFor(admin);
  assert.equal((await api('GET', '/admin/staff', { token: accessToken })).status, 200);
  await prisma.user.update({ where: { id: admin.id }, data: { role: 'DOCTOR' } });
  assert.equal((await api('GET', '/admin/staff', { token: accessToken })).status, 403);
  await prisma.user.update({ where: { id: admin.id }, data: { status: 'REJECTED' } });
  assert.equal((await me(accessToken)).status, 401);
});

test('a revoked or expired session stops the access token at once', async () => {
  const { accessToken } = await sessionFor(user);
  await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await me(accessToken)).status, 401);
});

test('refresh rotates: new tokens come back and the old refresh token stops working', async () => {
  const { refreshToken } = await sessionFor(user);
  const res = await refresh(refreshToken);
  assert.equal(res.status, 200);
  assert.ok(res.body.accessToken);
  assert.ok(res.cookies.refresh_token && res.cookies.refresh_token !== refreshToken);
  const line = res.setCookie.find((c) => c.startsWith('refresh_token='));
  assert.match(line, /HttpOnly/i);
  assert.match(line, /Secure/i);
  assert.match(line, /SameSite=Strict/i);
  assert.match(line, /Path=\/api\/auth/i);
  assert.equal((await me(res.body.accessToken)).status, 200);
});

test('only a hash of the refresh token is stored', async () => {
  const { refreshToken } = await sessionFor(user);
  const row = await prisma.session.findFirst();
  assert.notEqual(row.refreshTokenHash, refreshToken);
  assert.match(row.refreshTokenHash, /^[0-9a-f]{64}$/);
});

test('reusing an old refresh token ends the whole session, including the newest token', async () => {
  const { refreshToken: t0 } = await sessionFor(user);
  const r1 = await refresh(t0);
  const t1 = r1.cookies.refresh_token;
  assert.equal((await refresh(t0)).status, 401, 'replaying the old token fails');
  assert.equal((await refresh(t1)).status, 401, 'and now the legitimate token is dead too');
  assert.equal((await me(r1.body.accessToken)).status, 401, 'and its access token');
  assert.ok((await prisma.session.findFirst()).revokedAt);
});

test('reusing a token that is several rotations old also ends the session', async () => {
  const { refreshToken: t0 } = await sessionFor(user);
  let current = t0;
  for (let i = 0; i < 3; i++) current = (await refresh(current)).cookies.refresh_token;
  assert.equal((await refresh(t0)).status, 401);
  assert.equal((await refresh(current)).status, 401);
});

test('5 parallel refreshes with the same token: exactly one succeeds', async () => {
  const { refreshToken } = await sessionFor(user);
  const results = await Promise.all(Array.from({ length: 5 }, () => refresh(refreshToken)));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 401).length, 4);
});

test('refresh is refused without a valid CSRF proof or from another origin', async () => {
  const { refreshToken } = await sessionFor(user);
  const noCsrf = await api('POST', '/auth/refresh', { cookies: { refresh_token: refreshToken }, headers: { Origin: 'http://localhost:5173' } });
  const mismatch = await api('POST', '/auth/refresh', { cookies: { refresh_token: refreshToken, csrf_token: 'aaa' }, headers: { 'X-CSRF-Token': 'bbb' } });
  const evil = await refresh(refreshToken, { origin: 'http://evil.example' });
  assert.equal(noCsrf.status, 403);
  assert.equal(mismatch.status, 403);
  assert.equal(evil.status, 403);
  assert.equal((await refresh(refreshToken)).status, 200, 'the token was not used up by the blocked attempts');
});

test('refresh without a cookie, or with a made-up token, is 401', async () => {
  assert.equal((await refresh(undefined)).status, 401);
  assert.equal((await refresh('x'.repeat(43))).status, 401);
});

test('a user who is no longer approved cannot refresh', async () => {
  const { refreshToken } = await sessionFor(user);
  await prisma.user.update({ where: { id: user.id }, data: { status: 'REJECTED' } });
  assert.equal((await refresh(refreshToken)).status, 401);
});

test('GET /auth/csrf issues a token and a matching cookie', async () => {
  const res = await api('GET', '/auth/csrf');
  assert.equal(res.status, 200);
  assert.equal(res.cookies.csrf_token, res.body.csrfToken);
});

test('logout revokes the session: access token and refresh token both stop working', async () => {
  const { accessToken, refreshToken } = await sessionFor(user);
  const out = await postWithCsrf('/auth/logout', { refreshToken });
  assert.equal(out.status, 200);
  assert.equal((await me(accessToken)).status, 401);
  assert.equal((await refresh(refreshToken)).status, 401);
  const cleared = out.setCookie.find((c) => c.startsWith('refresh_token='));
  assert.match(cleared, /Expires=Thu, 01 Jan 1970/);
});

test('logout with an already-rotated token still ends the session', async () => {
  const { refreshToken: t0 } = await sessionFor(user);
  const r1 = await refresh(t0);
  assert.equal((await postWithCsrf('/auth/logout', { refreshToken: t0 })).status, 200);
  assert.equal((await me(r1.body.accessToken)).status, 401);
});

test('logout needs CSRF proof, and an unknown token is harmless', async () => {
  const { accessToken, refreshToken } = await sessionFor(user);
  const blocked = await api('POST', '/auth/logout', { cookies: { refresh_token: refreshToken } });
  assert.equal(blocked.status, 403);
  assert.equal((await me(accessToken)).status, 200, 'session untouched by the blocked logout');
  assert.equal((await postWithCsrf('/auth/logout', { refreshToken: 'x'.repeat(43) })).status, 200);
});

test('logging out one session leaves the user\'s other sessions alone', async () => {
  const one = await sessionFor(user);
  const two = await sessionFor(user);
  await postWithCsrf('/auth/logout', { refreshToken: one.refreshToken });
  assert.equal((await me(one.accessToken)).status, 401);
  assert.equal((await me(two.accessToken)).status, 200);
});
