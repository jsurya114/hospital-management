import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/config/prisma.js';
import { encryptSecret, decryptSecret } from '../src/utils/crypto.js';
import {
  api, login, mfaTokenFor, fullLogin, totp, sessionFor, startServer, stopServer, resetDb,
  createHospital, createUser, PASSWORD,
} from './helpers.js';

let hospital;
before(startServer);
after(stopServer);
beforeEach(async () => {
  await resetDb();
  hospital = await createHospital('HSP001');
});

const setupStart = (mfaToken) => api('POST', '/auth/mfa/setup/start', { body: { mfaToken } });
const setupConfirm = (mfaToken, code) => api('POST', '/auth/mfa/setup/confirm', { body: { mfaToken, code } });
const verify = (mfaToken, code) => api('POST', '/auth/mfa/verify', { body: { mfaToken, code } });

// Runs the whole first-time setup. Returns what the user would have: secret and recovery codes.
async function enrol(user) {
  const mfaToken = await mfaTokenFor(user);
  const { secret } = (await setupStart(mfaToken)).body;
  const done = await setupConfirm(mfaToken, totp(secret));
  assert.equal(done.status, 200);
  return { secret, recoveryCodes: done.body.recoveryCodes, accessToken: done.body.accessToken, done };
}

// ---------- first login (setup) ----------

test('first login: password gives SETUP_REQUIRED and nothing else', async () => {
  const user = await createUser({ hospital });
  const res = await login(user.email);
  assert.equal(res.body.mfaStatus, 'SETUP_REQUIRED');
  assert.equal(res.body.accessToken, undefined);
  assert.deepEqual(res.setCookie, []);
});

test('the MFA challenge token is not an access token', async () => {
  const user = await createUser({ hospital, mfa: true });
  const mfaToken = await mfaTokenFor(user);
  assert.equal((await api('GET', '/auth/me', { token: mfaToken })).status, 401);
});

test('setup: a code is refused before setup starts; start shows the same QR twice', async () => {
  const user = await createUser({ hospital });
  const mfaToken = await mfaTokenFor(user);
  assert.equal((await setupConfirm(mfaToken, '123456')).status, 400);
  const one = await setupStart(mfaToken);
  const two = await setupStart(mfaToken);
  assert.equal(one.status, 200);
  assert.match(one.body.qrCode, /^data:image\/png;base64,/);
  assert.match(one.body.otpauthUrl, /^otpauth:\/\/totp\//);
  assert.equal(one.body.secret, two.body.secret);
});

test('setup: MFA turns on only after one valid code; a wrong code changes nothing', async () => {
  const user = await createUser({ hospital });
  const mfaToken = await mfaTokenFor(user);
  const { secret } = (await setupStart(mfaToken)).body;
  assert.equal((await setupConfirm(mfaToken, '000000')).status, 401);
  assert.equal((await prisma.user.findUnique({ where: { id: user.id } })).mfaEnabledAt, null);

  const done = await setupConfirm(mfaToken, totp(secret));
  assert.equal(done.status, 200);
  assert.ok(done.body.accessToken);
  assert.equal(done.body.recoveryCodes.length, 10);
  const line = done.setCookie.find((c) => c.startsWith('refresh_token='));
  assert.match(line, /HttpOnly/i);
  assert.match(line, /Secure/i);
  assert.match(line, /SameSite=Strict/i);
  assert.ok((await prisma.user.findUnique({ where: { id: user.id } })).mfaEnabledAt);
});

test('storage: the secret is encrypted and recovery codes are only hashes', async () => {
  const user = await createUser({ hospital });
  const { secret, recoveryCodes } = await enrol(user);
  const row = await prisma.user.findUnique({ where: { id: user.id } });
  assert.match(row.mfaSecretEnc, /^v1:/);
  assert.ok(!row.mfaSecretEnc.includes(secret));
  assert.equal(decryptSecret(row.mfaSecretEnc, user.id), secret);

  const stored = await prisma.recoveryCode.findMany({ where: { userId: user.id } });
  assert.equal(stored.length, 10);
  for (const s of stored) assert.match(s.codeHash, /^[0-9a-f]{64}$/);
  const all = JSON.stringify(stored);
  for (const code of recoveryCodes) assert.ok(!all.includes(code.replaceAll('-', '')) && !all.includes(code));
});

test('crypto: the secret cannot be decrypted for another user or after tampering', () => {
  const stored = encryptSecret('JBSWY3DPEHPK3PXP', 'user-1');
  assert.equal(decryptSecret(stored, 'user-1'), 'JBSWY3DPEHPK3PXP');
  assert.throws(() => decryptSecret(stored, 'user-2'));
  const parts = stored.split(':');
  parts[3] = Buffer.from('tampered-bytes!!').toString('base64');
  assert.throws(() => decryptSecret(parts.join(':'), 'user-1'));
  assert.notEqual(encryptSecret('JBSWY3DPEHPK3PXP', 'user-1'), stored, 'a fresh random IV every time');
});

test('a challenge token works once', async () => {
  const user = await createUser({ hospital });
  const mfaToken = await mfaTokenFor(user);
  const { secret } = (await setupStart(mfaToken)).body;
  assert.equal((await setupConfirm(mfaToken, totp(secret))).status, 200);
  const again = await setupConfirm(mfaToken, totp(secret, 1));
  assert.equal(again.status, 401);
  assert.equal(again.body.error.code, 'MFA_EXPIRED');
});

test('setup start is refused when MFA is already on', async () => {
  const user = await createUser({ hospital, mfa: true });
  const res = await setupStart(await mfaTokenFor(user));
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'MFA_ALREADY_SET_UP');
});

test('pre-hijacking: a secret fetched with only the password is useless once the real user enrols', async () => {
  const user = await createUser({ hospital });
  const attackerToken = await mfaTokenFor(user);
  const attackerSecret = (await setupStart(attackerToken)).body.secret;

  const userToken = await mfaTokenFor(user);
  const userSecret = (await setupStart(userToken)).body.secret;
  assert.notEqual(userSecret, attackerSecret, 'each login gets its own secret');
  assert.equal((await setupStart(attackerToken)).status, 401, 'the older challenge was replaced');
  assert.equal((await setupConfirm(userToken, totp(attackerSecret))).status, 401);
  assert.equal((await setupConfirm(userToken, totp(userSecret))).status, 200);

  const next = await mfaTokenFor(user);
  assert.equal((await verify(next, totp(attackerSecret, 1))).status, 401, 'the attacker\'s secret never worked');
});

test('enabling MFA ends sessions that were created with the password only', async () => {
  const user = await createUser({ hospital });
  const old = await sessionFor(user);
  assert.equal((await api('GET', '/auth/me', { token: old.accessToken })).status, 200);
  const { accessToken } = await enrol(user);
  assert.equal((await api('GET', '/auth/me', { token: old.accessToken })).status, 401);
  assert.equal((await api('GET', '/auth/me', { token: accessToken })).status, 200);
});

// ---------- later logins ----------

test('later login: password then code gives the tokens', async () => {
  const user = await createUser({ hospital, mfa: true });
  const first = await login(user.email);
  assert.equal(first.body.mfaStatus, 'CODE_REQUIRED');
  const res = await verify(first.body.mfaToken, totp(user.mfaSecret));
  assert.equal(res.status, 200);
  assert.equal((await api('GET', '/auth/me', { token: res.body.accessToken })).status, 200);
  assert.ok(res.cookies.refresh_token);
});

test('a code cannot be used twice, also not at the same moment', async () => {
  const user = await createUser({ hospital, mfa: true });
  const code = totp(user.mfaSecret, 1);
  assert.equal((await verify(await mfaTokenFor(user), code)).status, 200);
  assert.equal((await verify(await mfaTokenFor(user), code)).status, 401, 'same code, new challenge');

  const other = await createUser({ hospital, mfa: true });
  const token = await mfaTokenFor(other);
  const c = totp(other.mfaSecret, 1);
  const results = await Promise.all([verify(token, c), verify(token, c), verify(token, c)]);
  assert.equal(results.filter((r) => r.status === 200).length, 1);
});

test('two parallel logins with the same valid code on different challenges: only one wins', async () => {
  const user = await createUser({ hospital, mfa: true });
  const t1 = await mfaTokenFor(user);
  const code = totp(user.mfaSecret, 1);
  // a second login replaces the first challenge, so use the code against the newest one twice at once
  const t2 = await mfaTokenFor(user);
  const results = await Promise.all([verify(t1, code), verify(t2, code)]);
  assert.equal(results.filter((r) => r.status === 200).length, 1);
});

test('a wrong code, a malformed code and an old code are refused', async () => {
  const user = await createUser({ hospital, mfa: true });
  const token = await mfaTokenFor(user);
  assert.equal((await verify(token, '000000')).status, 401);
  assert.equal((await verify(token, 'abcdef')).status, 401);
  assert.equal((await verify(token, totp(user.mfaSecret, 5))).status, 401, 'far in the future');
  assert.equal((await verify(token, totp(user.mfaSecret, -5))).status, 401, 'long ago');
  assert.equal((await api('POST', '/auth/mfa/verify', { body: { mfaToken: token } })).status, 400);
});

test('an expired challenge is refused, and a challenge lives 5 minutes', async () => {
  const user = await createUser({ hospital, mfa: true });
  const token = await mfaTokenFor(user);
  const row = await prisma.mfaChallenge.findFirst();
  const minutes = (row.expiresAt - row.createdAt) / 60000;
  assert.ok(Math.abs(minutes - 5) < 0.5, `lifetime was ${minutes} minutes`);
  await prisma.mfaChallenge.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
  const res = await verify(token, totp(user.mfaSecret, 1));
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'MFA_EXPIRED');
  assert.equal(await prisma.session.count(), 0);
});

test('only a hash of the challenge token is stored', async () => {
  const user = await createUser({ hospital, mfa: true });
  const token = await mfaTokenFor(user);
  const row = await prisma.mfaChallenge.findFirst();
  assert.notEqual(row.tokenHash, token);
  assert.match(row.tokenHash, /^[0-9a-f]{64}$/);
});

// ---------- recovery codes ----------

test('a recovery code works once, in any letter case, and a used one is refused', async () => {
  const user = await createUser({ hospital });
  const { recoveryCodes } = await enrol(user);
  assert.match(recoveryCodes[0], /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  const res = await verify(await mfaTokenFor(user), recoveryCodes[0].toUpperCase());
  assert.equal(res.status, 200);
  assert.equal((await verify(await mfaTokenFor(user), recoveryCodes[0])).status, 401);
  assert.equal((await verify(await mfaTokenFor(user), recoveryCodes[1])).status, 200, 'the others still work');
  assert.equal(await prisma.recoveryCode.count({ where: { userId: user.id, usedAt: { not: null } } }), 2);
});

test('the same recovery code used twice at once: only one login', async () => {
  const user = await createUser({ hospital });
  const { recoveryCodes } = await enrol(user);
  const t = await mfaTokenFor(user);
  const results = await Promise.all([verify(t, recoveryCodes[2]), verify(t, recoveryCodes[2])]);
  assert.equal(results.filter((r) => r.status === 200).length, 1);
});

// ---------- wrong-code limit ----------

test('10 parallel wrong codes: 5 are checked, 5 are locked, and then even the right code is refused', async () => {
  const user = await createUser({ hospital, mfa: true });
  const token = await mfaTokenFor(user);
  const results = await Promise.all(Array.from({ length: 10 }, () => verify(token, '000000')));
  assert.equal(results.filter((r) => r.status === 401).length, 5);
  assert.equal(results.filter((r) => r.status === 429).length, 5);
  assert.equal(await prisma.loginAttempt.count({ where: { failureReason: 'MFA_BAD_CODE' } }), 5);

  const right = await verify(token, totp(user.mfaSecret, 1));
  assert.equal(right.status, 429);
  assert.equal((await login(user.email, PASSWORD)).status, 429, 'password login is locked as well');
});

test('wrong codes during first-time setup count towards the limit too', async () => {
  const user = await createUser({ hospital });
  const token = await mfaTokenFor(user);
  const { secret } = (await setupStart(token)).body;
  for (let i = 0; i < 5; i++) assert.equal((await setupConfirm(token, '000000')).status, 401);
  assert.equal((await setupConfirm(token, totp(secret))).status, 429);
});

// ---------- admin reset ----------

async function twoHospitals() {
  const other = await createHospital('HSP002');
  const admin = await createUser({ hospital, role: 'ADMIN', mfa: true });
  const adminToken = (await sessionFor(admin)).accessToken;
  return { other, admin, adminToken };
}
const reset = (token, id) => api('POST', `/admin/users/${id}/reset-mfa`, { token });

test('reset: switches MFA off, revokes sessions, removes challenges and recovery codes, and records who', async () => {
  const { admin, adminToken } = await twoHospitals();
  const staff = await createUser({ hospital, role: 'NURSE' });
  const { accessToken, recoveryCodes } = await enrol(staff);
  await mfaTokenFor(staff); // a pending challenge
  assert.ok(recoveryCodes.length);

  const res = await reset(adminToken, staff.id);
  assert.equal(res.status, 200);

  const row = await prisma.user.findUnique({ where: { id: staff.id } });
  assert.equal(row.mfaEnabledAt, null);
  assert.equal(row.mfaSecretEnc, null);
  assert.equal(row.mfaLastStep, null);
  assert.equal(await prisma.recoveryCode.count({ where: { userId: staff.id } }), 0);
  assert.equal(await prisma.mfaChallenge.count({ where: { userId: staff.id } }), 0);
  assert.equal(await prisma.session.count({ where: { userId: staff.id, revokedAt: null } }), 0);
  assert.equal((await api('GET', '/auth/me', { token: accessToken })).status, 401, 'the old access token stops at once');

  const record = await prisma.mfaReset.findFirst({ where: { userId: staff.id } });
  assert.equal(record.resetById, admin.id);
  assert.equal(record.source, 'ADMIN_UI');
  assert.ok(Math.abs(Date.now() - record.createdAt.getTime()) < 86_400_000 + 3600_000 * 12, 'has a time');

  assert.equal((await login(staff.email)).body.mfaStatus, 'SETUP_REQUIRED', 'they must set up again');
});

test('reset: a challenge that was open during the reset cannot finish logging in', async () => {
  const { adminToken } = await twoHospitals();
  const staff = await createUser({ hospital, role: 'NURSE', mfa: true });
  const token = await mfaTokenFor(staff);
  await reset(adminToken, staff.id);
  assert.equal((await verify(token, totp(staff.mfaSecret, 1))).status, 401);
});

test('reset: never for an admin, another hospital\'s staff, a pending user or an unknown id (same 404)', async () => {
  const { other, admin, adminToken } = await twoHospitals();
  const otherAdmin = await createUser({ hospital, role: 'ADMIN', mfa: true });
  const foreign = await createUser({ hospital: other, role: 'NURSE', mfa: true });
  const pending = await createUser({ hospital, status: 'PENDING' });
  const ghost = '00000000-0000-4000-8000-000000000000';

  const answers = [
    await reset(adminToken, otherAdmin.id), // another admin of the same hospital
    await reset(adminToken, admin.id), // themselves
    await reset(adminToken, foreign.id),
    await reset(adminToken, pending.id),
    await reset(adminToken, ghost),
  ];
  for (const a of answers) {
    assert.equal(a.status, 404);
    assert.deepEqual(a.body, answers[0].body);
  }
  assert.ok((await prisma.user.findUnique({ where: { id: foreign.id } })).mfaEnabledAt, 'untouched');
  assert.ok((await prisma.user.findUnique({ where: { id: otherAdmin.id } })).mfaEnabledAt, 'untouched');
  assert.equal(await prisma.mfaReset.count(), 0);
});

test('reset: staff cannot reset anyone, and the staff list shows only own-hospital non-admins', async () => {
  const { other, adminToken } = await twoHospitals();
  const nurse = await createUser({ hospital, role: 'NURSE' });
  const friend = await createUser({ hospital, role: 'DOCTOR', mfa: true });
  await createUser({ hospital: other, role: 'NURSE' });
  const nurseToken = (await sessionFor(nurse)).accessToken;
  assert.equal((await reset(nurseToken, friend.id)).status, 403);

  const list = await api('GET', '/admin/staff', { token: adminToken });
  assert.deepEqual(list.body.staff.map((s) => s.id).sort(), [nurse.id, friend.id].sort());
  assert.equal(list.body.staff.find((s) => s.id === friend.id).mfaEnabled, true);
  assert.ok(!JSON.stringify(list.body).includes('passwordHash'));
  assert.ok(!JSON.stringify(list.body).includes('mfaSecretEnc'));
});

test('reset: 5 parallel resets of one person leave a clean state', async () => {
  const { adminToken } = await twoHospitals();
  const staff = await createUser({ hospital, role: 'NURSE' });
  await enrol(staff);
  const results = await Promise.all(Array.from({ length: 5 }, () => reset(adminToken, staff.id)));
  assert.ok(results.every((r) => r.status === 200));
  assert.equal((await prisma.user.findUnique({ where: { id: staff.id } })).mfaEnabledAt, null);
});

// ---------- command-line reset for an admin ----------

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
const script = (email) =>
  run('node', ['scripts/reset-admin-mfa.js', ...(email ? [email] : [])], { env: { ...process.env } }).then(
    (r) => ({ code: 0, ...r }),
    (e) => ({ code: e.code, stdout: e.stdout, stderr: e.stderr }),
  );

test('command line: resets an admin\'s MFA, revokes sessions and records it as CLI', async () => {
  const admin = await createUser({ hospital, role: 'ADMIN', mfa: true });
  const { accessToken } = await sessionFor(admin);
  const res = await script(admin.email.toUpperCase());
  assert.equal(res.code, 0, res.stderr);
  const row = await prisma.user.findUnique({ where: { id: admin.id } });
  assert.equal(row.mfaEnabledAt, null);
  assert.equal((await api('GET', '/auth/me', { token: accessToken })).status, 401);
  const record = await prisma.mfaReset.findFirst({ where: { userId: admin.id } });
  assert.equal(record.source, 'CLI');
  assert.equal(record.resetById, null);
});

test('command line: refuses staff, unknown emails and a missing argument', async () => {
  const nurse = await createUser({ hospital, role: 'NURSE', mfa: true });
  assert.notEqual((await script(nurse.email)).code, 0);
  assert.notEqual((await script('nobody@test.example')).code, 0);
  assert.notEqual((await script()).code, 0);
  assert.ok((await prisma.user.findUnique({ where: { id: nurse.id } })).mfaEnabledAt);
});
