import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/config/prisma.js';
import { api, eventually, startServer, stopServer, resetDb, createHospital, createUser, createRegistrationLink, newEmail, newIp, PASSWORD } from './helpers.js';

let hospital;
before(startServer);
after(stopServer);
beforeEach(async () => {
  await resetDb();
  hospital = await createHospital('HSP001');
});

const complete = (token, extra = {}) =>
  api('POST', '/auth/register/complete', {
    body: { token, name: 'Asha Rao', password: PASSWORD, hospitalCode: 'HSP001', role: 'NURSE', ...extra },
  });

test('register: same 202 answer for a new email and for an existing account', async () => {
  const existing = await createUser({ hospital });
  const fresh = await api('POST', '/auth/register', { body: { email: newEmail('new') } });
  const known = await api('POST', '/auth/register', { body: { email: existing.email } });
  assert.equal(fresh.status, 202);
  assert.equal(known.status, 202);
  assert.deepEqual(fresh.body, known.body);
});

test('register: a link row is stored as a hash only, and only for emails without an account', async () => {
  const existing = await createUser({ hospital });
  const email = newEmail('new');
  await api('POST', '/auth/register', { body: { email: existing.email } });
  await api('POST', '/auth/register', { body: { email } });
  await eventually(() => prisma.registrationToken.count({ where: { email } }));
  await new Promise((r) => setTimeout(r, 200)); // give the (wrongly) possible second row time to appear

  const rows = await prisma.registrationToken.findMany();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].email, email);
  assert.match(rows[0].tokenHash, /^[0-9a-f]{64}$/);
  assert.equal(await prisma.user.count({ where: { email } }), 0, 'no user until the link is used');
});

test('register: emails are lowercased and bad emails are refused', async () => {
  const ok = await api('POST', '/auth/register', { body: { email: '  Mixed.Case@Test.EXAMPLE ' } });
  assert.equal(ok.status, 202);
  assert.equal((await eventually(() => prisma.registrationToken.findFirst())).email, 'mixed.case@test.example');
  assert.equal((await api('POST', '/auth/register', { body: { email: 'not-an-email' } })).status, 400);
  assert.equal((await api('POST', '/auth/register', { body: {} })).status, 400);
});

test('register: 6 parallel requests for one email create exactly one link (cooldown race)', async () => {
  const email = newEmail('race');
  await Promise.all(Array.from({ length: 6 }, () => api('POST', '/auth/register', { body: { email } })));
  await eventually(() => prisma.registrationToken.count({ where: { email } }));
  await new Promise((r) => setTimeout(r, 300)); // let any extra (wrong) rows appear
  assert.equal(await prisma.registrationToken.count({ where: { email } }), 1);
});

test('register: per-IP rate limit answers 429', async () => {
  const ip = newIp();
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await api('POST', '/auth/register', { body: { email: newEmail('rl') }, ip })).status);
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(202));
  assert.equal(statuses[10], 429);
});

test('complete: creates a PENDING user; the role is only a request; the email comes from the link', async () => {
  const email = newEmail('asha');
  const token = await createRegistrationLink(email);
  const res = await complete(token, { email: 'attacker@test.example', status: 'APPROVED', role: 'DOCTOR', hospitalId: 'x', hospitalCode: 'hsp001' });
  assert.equal(res.status, 201);

  const user = await prisma.user.findUnique({ where: { email } });
  assert.equal(user.status, 'PENDING');
  assert.equal(user.requestedRole, 'DOCTOR');
  assert.equal(user.role, null);
  assert.equal(user.hospitalId, hospital.id);
  assert.ok(user.emailVerifiedAt);
  assert.equal(await prisma.user.count({ where: { email: 'attacker@test.example' } }), 0);
  assert.match(user.passwordHash, /^\$argon2id\$/);
  assert.ok(!JSON.stringify(res.body).includes(user.passwordHash));
});

test('complete: a link works once', async () => {
  const token = await createRegistrationLink(newEmail());
  assert.equal((await complete(token)).status, 201);
  assert.equal((await complete(token)).status, 400);
});

test('complete: 5 parallel uses of one link create exactly one user', async () => {
  const email = newEmail('par');
  const token = await createRegistrationLink(email);
  const results = await Promise.all(Array.from({ length: 5 }, () => complete(token)));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 400).length, 4);
  assert.equal(await prisma.user.count({ where: { email } }), 1);
});

test('complete: unknown, expired and shortened tokens are refused with the same message', async () => {
  const expired = await createRegistrationLink(newEmail(), { expiresInMs: -1000 });
  const unknown = await complete('x'.repeat(43));
  const old = await complete(expired);
  const short = await complete('short');
  assert.equal(unknown.status, 400);
  assert.equal(old.status, 400);
  assert.deepEqual(unknown.body, old.body);
  assert.equal(short.status, 400);
});

test('complete: ADMIN cannot be requested, weak passwords and bad input are refused', async () => {
  const token = await createRegistrationLink(newEmail());
  assert.equal((await complete(token, { role: 'ADMIN' })).status, 400);
  assert.equal((await complete(token, { password: 'short' })).status, 400);
  assert.equal((await complete(token, { name: 'A' })).status, 400);
  assert.equal(await prisma.user.count(), 0);
  assert.equal((await complete(token)).status, 201, 'the link was not used up by the failures');
});

test('complete: an unknown hospital code is refused and the link stays usable', async () => {
  const token = await createRegistrationLink(newEmail());
  const bad = await complete(token, { hospitalCode: 'NOPE99' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.message, 'Invalid hospital ID');
  assert.equal((await complete(token)).status, 201);
});

test('complete: a pending user cannot log in', async () => {
  const email = newEmail();
  await complete(await createRegistrationLink(email));
  const res = await api('POST', '/auth/login', { body: { email, password: PASSWORD } });
  assert.equal(res.status, 401);
  assert.equal(res.body.challengeToken, undefined);
});

test('a new link replaces an older one for the same email', async () => {
  const email = newEmail('twice');
  const first = await createRegistrationLink(email);
  const { createLinkIfAllowed } = await import('../src/repositories/registrationToken.repository.js');
  const { generateRandomToken, hashToken } = await import('../src/utils/tokens.js');
  const second = generateRandomToken();
  const created = await createLinkIfAllowed({
    email, tokenHash: hashToken(second), expiresAt: new Date(Date.now() + 60_000), since: new Date(Date.now() + 1000),
  });
  assert.equal(created, true);
  assert.equal((await complete(first)).status, 400);
  assert.equal((await complete(second)).status, 201);
});
