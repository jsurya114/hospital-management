// Email one-time code login, demo mode OFF (the default). Demo mode on and blocked-in-production are in otp-demo.test.js.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { prisma } from '../src/config/prisma.js';
import { env } from '../src/config/env.js';
import {
  api, login, verifyCode, resendCode, startLogin, fullLogin, backdateCode, latestCode, allCodes, mailsTo, clearMails,
  setMailFailure, sessionFor, startServer, stopServer, resetDb, createHospital, createUser, newIp,
} from './helpers.js';

let hospital;
before(startServer);
after(stopServer);
beforeEach(async () => {
  await resetDb();
  clearMails();
  setMailFailure(false);
  hospital = await createHospital('HSP001');
});

// A code that is certainly not the right one.
const wrong = (code) => (code === '000000' ? '000001' : '000000');
const challengeRow = (user) => prisma.loginChallenge.findFirst({ where: { userId: user.id } });
const eventTypes = async (user) => (await prisma.otpEvent.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } })).map((e) => e.type);

test('demo mode is off by default', () => {
  assert.equal(env.OTP_DEMO_MODE, false);
});

// ---------- the password step ----------

test('a correct password emails a 6-digit code and issues no token or cookie', async () => {
  const user = await createUser({ hospital });
  const { res, code } = await startLogin(user);
  assert.equal(res.status, 200);
  assert.match(code, /^\d{6}$/);
  assert.equal(mailsTo(user.email).length, 1);
  assert.equal(res.body.accessToken, undefined);
  assert.deepEqual(res.setCookie, []);
  assert.equal(await prisma.session.count(), 0, 'no session before the code is verified');
});

test('the login answer has what the screen needs, and never the code', async () => {
  const user = await createUser({ hospital, email: 'jane.doe@test.example' });
  const { res, code } = await startLogin(user);
  const { challengeToken, maskedEmail, expiresAt, resendAvailableAt, resendsLeft, ...rest } = res.body;
  assert.ok(challengeToken);
  assert.equal(maskedEmail, 'j***@test.example');
  assert.equal(resendsLeft, 3);
  assert.deepEqual(rest, {}, 'no other fields (so no demoOtp)');
  assert.ok(Math.abs(new Date(expiresAt) - Date.now() - 5 * 60_000) < 5_000, 'valid for 5 minutes');
  assert.ok(Math.abs(new Date(resendAvailableAt) - Date.now() - 60_000) < 5_000, 'resend after 60 seconds');
  assert.ok(!JSON.stringify(res.body).includes(code));
});

test('the code is stored only as a keyed hash', async () => {
  const user = await createUser({ hospital });
  const { code } = await startLogin(user);
  const row = await challengeRow(user);
  const keyed = crypto.createHmac('sha256', env.OTP_HMAC_KEY).update(`${row.id}:${code}`).digest('hex');
  assert.equal(row.codeHash, keyed);
  assert.notEqual(row.codeHash, crypto.createHash('sha256').update(code).digest('hex'), 'not a plain hash');
  assert.ok(!JSON.stringify(row).includes(code));
});

test('no email is sent for a wrong password, an unknown email or an account that is not approved', async () => {
  const ok = await createUser({ hospital });
  const pending = await createUser({ hospital, status: 'PENDING' });
  await login(ok.email, 'wrong-password-123');
  await login('ghost@test.example');
  await login(pending.email);
  assert.equal(mailsTo(ok.email).length + mailsTo(pending.email).length + mailsTo('ghost@test.example').length, 0);
  assert.equal(await prisma.loginChallenge.count(), 0);
});

test('the challenge token is not an access token', async () => {
  const user = await createUser({ hospital });
  const { challengeToken } = await startLogin(user);
  assert.equal((await api('GET', '/auth/me', { token: challengeToken })).status, 401);
});

// ---------- verifying ----------

test('the right code logs in: access token and refresh cookie; the code never comes back', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  const res = await verifyCode(challengeToken, code);
  assert.equal(res.status, 200);
  assert.ok(res.body.accessToken);
  assert.ok(res.cookies.refresh_token);
  assert.equal(res.body.user.email, user.email);
  assert.ok(!JSON.stringify(res.body).includes(code));
  assert.equal((await api('GET', '/auth/me', { token: res.body.accessToken })).status, 200);
  assert.equal(await prisma.session.count(), 1);
});

test('a code works only once', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  assert.equal((await verifyCode(challengeToken, code)).status, 200);
  const again = await verifyCode(challengeToken, code);
  assert.equal(again.status, 401);
  assert.equal(again.body.error.code, 'OTP_EXPIRED');
  assert.equal(await prisma.session.count(), 1);
});

test('a wrong code is refused, gives no token, and says how many tries are left', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  const res = await verifyCode(challengeToken, wrong(code));
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'INVALID_OTP_CODE');
  assert.match(res.body.error.message, /4 tries left/);
  assert.equal(res.body.accessToken, undefined);
  assert.deepEqual(res.setCookie, []);
});

test('a code that is not exactly 6 digits is refused before it costs a try', async () => {
  const user = await createUser({ hospital });
  const { challengeToken } = await startLogin(user);
  for (const bad of ['12345', '1234567', 'abcdef', '12 456', '', '١٢٣٤٥٦']) {
    assert.equal((await verifyCode(challengeToken, bad)).status, 400, `"${bad}"`);
  }
  assert.equal((await challengeRow(user)).attempts, 0);
});

test('an unknown challenge token looks like an expired one', async () => {
  const res = await verifyCode('x'.repeat(43), '123456');
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'OTP_EXPIRED');
});

test('5 wrong tries end the challenge: even the right code is refused afterwards', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  const results = [];
  for (let i = 0; i < 5; i++) results.push(await verifyCode(challengeToken, wrong(code)));
  assert.deepEqual(results.slice(0, 4).map((r) => r.body.error.code), Array(4).fill('INVALID_OTP_CODE'));
  assert.equal(results[4].body.error.code, 'OTP_TOO_MANY_TRIES');
  const late = await verifyCode(challengeToken, code);
  assert.equal(late.status, 401);
  assert.equal(late.body.accessToken, undefined);
  assert.equal(await prisma.session.count(), 0);
});

test('parallel guesses cannot go past 5 tries', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  // 3 tries already used, so 2 remain. 4 guesses arrive at the same moment (fewer than the 5-failure lockout).
  await prisma.loginChallenge.updateMany({ where: { userId: user.id }, data: { attempts: 3 } });
  const results = await Promise.all(Array.from({ length: 4 }, () => verifyCode(challengeToken, wrong(code))));
  assert.equal(results.filter((r) => r.body.error?.code === 'INVALID_OTP_CODE').length, 1);
  assert.equal((await challengeRow(user)).attempts, 5, 'never more than 5 tries are handed out');
  assert.equal((await verifyCode(challengeToken, code)).status, 401);
});

test('an expired code is refused', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  await prisma.loginChallenge.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const res = await verifyCode(challengeToken, code);
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'OTP_EXPIRED');
  assert.ok((await eventTypes(user)).includes('EXPIRED'));
});

test('of two parallel requests with the right code, exactly one logs in', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  const results = await Promise.all([verifyCode(challengeToken, code), verifyCode(challengeToken, code)]);
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(await prisma.session.count(), 1);
});

test('someone who was rejected since the password step cannot finish the login', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  await prisma.user.update({ where: { id: user.id }, data: { status: 'REJECTED' } });
  const res = await verifyCode(challengeToken, code);
  assert.equal(res.status, 401);
  assert.equal(res.body.accessToken, undefined);
});

test('a new password login cancels the older challenge', async () => {
  const user = await createUser({ hospital });
  const first = await startLogin(user);
  const second = await startLogin(user);
  assert.equal(await prisma.loginChallenge.count({ where: { userId: user.id } }), 1);
  const old = await verifyCode(first.challengeToken, first.code);
  assert.equal(old.body.error.code, 'OTP_EXPIRED');
  assert.equal((await verifyCode(second.challengeToken, second.code)).status, 200);
});

// ---------- resend ----------

test('resend is refused during the first 60 seconds', async () => {
  const user = await createUser({ hospital });
  const { challengeToken } = await startLogin(user);
  const res = await resendCode(challengeToken);
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'OTP_RESEND_TOO_SOON');
  assert.equal(mailsTo(user.email).length, 1);
});

test('after 60 seconds a resend sends a new code, and the old code stops working', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code: first } = await startLogin(user);
  await backdateCode(challengeToken);
  const res = await resendCode(challengeToken);
  assert.equal(res.status, 200);
  assert.equal(res.body.resendsLeft, 2);
  assert.equal(mailsTo(user.email).length, 2);
  const second = latestCode(user.email);
  assert.ok(!JSON.stringify(res.body).includes(second), 'the new code is only in the email');
  if (second === first) return; // one in a million: the same code came up again
  const old = await verifyCode(challengeToken, first);
  assert.equal(old.body.error.code, 'INVALID_OTP_CODE');
  assert.equal((await verifyCode(challengeToken, second)).status, 200);
});

test('a resend restarts the 5-minute clock', async () => {
  const user = await createUser({ hospital });
  const { challengeToken } = await startLogin(user);
  await prisma.loginChallenge.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() + 30_000) } });
  await backdateCode(challengeToken);
  const res = await resendCode(challengeToken);
  assert.ok(Math.abs(new Date(res.body.expiresAt) - Date.now() - 5 * 60_000) < 5_000);
});

test('at most 3 resends per challenge', async () => {
  const user = await createUser({ hospital });
  const { challengeToken } = await startLogin(user);
  for (let i = 1; i <= 3; i++) {
    await backdateCode(challengeToken);
    const res = await resendCode(challengeToken);
    assert.equal(res.status, 200);
    assert.equal(res.body.resendsLeft, 3 - i);
  }
  await backdateCode(challengeToken);
  const fourth = await resendCode(challengeToken);
  assert.equal(fourth.status, 429);
  assert.equal(fourth.body.error.code, 'OTP_RESEND_LIMIT');
  assert.equal(mailsTo(user.email).length, 4);
});

test('tries are not reset by a resend', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  for (let i = 0; i < 3; i++) await verifyCode(challengeToken, wrong(code));
  await backdateCode(challengeToken);
  assert.equal((await resendCode(challengeToken)).status, 200);
  const fresh = latestCode(user.email);
  const res = await verifyCode(challengeToken, wrong(fresh));
  assert.match(res.body.error.message, /1 tries left/);
  const last = await verifyCode(challengeToken, wrong(fresh));
  assert.equal(last.body.error.code, 'OTP_TOO_MANY_TRIES');
  await backdateCode(challengeToken);
  assert.equal((await resendCode(challengeToken)).status, 401, 'no resend once the tries are used up');
});

test('of two parallel resends, exactly one goes through', async () => {
  const user = await createUser({ hospital });
  const { challengeToken } = await startLogin(user);
  await backdateCode(challengeToken);
  const results = await Promise.all([resendCode(challengeToken), resendCode(challengeToken)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 429]);
  assert.equal(mailsTo(user.email).length, 2);
  assert.equal((await challengeRow(user)).resendCount, 1);
});

test('resend needs a valid challenge', async () => {
  const res = await resendCode('x'.repeat(43));
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'OTP_EXPIRED');
});

// ---------- lockout ----------

test('wrong codes count towards the account lockout, so logging in again does not give unlimited guesses', async () => {
  const user = await createUser({ hospital });
  for (let i = 0; i < 5; i++) {
    const { challengeToken, code } = await startLogin(user);
    assert.equal((await verifyCode(challengeToken, wrong(code))).body.error.code, 'INVALID_OTP_CODE');
  }
  const locked = await login(user.email, user.password);
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error.code, 'ACCOUNT_LOCKED');
  assert.equal(mailsTo(user.email).length, 5, 'no sixth email');
});

test('a locked account cannot finish a login even with the right code', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  for (let i = 0; i < 5; i++) await login(user.email, 'wrong-password-123');
  const res = await verifyCode(challengeToken, code);
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'ACCOUNT_LOCKED');
  assert.equal(res.body.accessToken, undefined);
});

test('wrong codes are recorded in the login attempts log', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  await verifyCode(challengeToken, wrong(code));
  await verifyCode(challengeToken, code);
  const reasons = (await prisma.loginAttempt.findMany({ where: { userId: user.id } })).map((a) => `${a.success}:${a.failureReason}`);
  assert.ok(reasons.includes('false:OTP_BAD_CODE'));
  assert.ok(reasons.filter((r) => r.startsWith('true')).length >= 2, 'the password step and the code step both succeeded');
});

// ---------- rate limits ----------

test('per-IP rate limit on verifying: 30 requests, then 429', async () => {
  const ip = newIp();
  const statuses = [];
  for (let i = 0; i < 31; i++) statuses.push((await verifyCode('x'.repeat(43), '123456', ip)).status);
  assert.equal(statuses.filter((s) => s === 401).length, 30);
  assert.equal(statuses[30], 429);
});

test('per-IP rate limit on resending: 10 requests, then 429', async () => {
  const ip = newIp();
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await resendCode('x'.repeat(43), ip)).status);
  assert.equal(statuses.filter((s) => s === 401).length, 10);
  assert.equal(statuses[10], 429);
});

test('the rate limit is per IP: another IP is not affected', async () => {
  const ip = newIp();
  for (let i = 0; i < 11; i++) await resendCode('x'.repeat(43), ip);
  assert.equal((await resendCode('x'.repeat(43), newIp())).status, 401);
});

const recentSends = (userId, count, when = new Date()) =>
  prisma.otpEvent.createMany({ data: Array.from({ length: count }, () => ({ userId, type: 'SENT', createdAt: when })) });

test('10 codes per hour per user: the 11th login is refused and sends nothing', async () => {
  const user = await createUser({ hospital });
  await recentSends(user.id, 10);
  const res = await login(user.email, user.password);
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'OTP_SEND_LIMIT');
  assert.equal(mailsTo(user.email).length, 0);
  assert.equal(await prisma.loginChallenge.count(), 0);
});

test('the hourly cap counts resends too', async () => {
  const user = await createUser({ hospital });
  const { challengeToken } = await startLogin(user); // 1 send
  await recentSends(user.id, 9);
  await backdateCode(challengeToken);
  const res = await resendCode(challengeToken);
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'OTP_SEND_LIMIT');
  assert.equal(mailsTo(user.email).length, 1);
});

test('sends older than an hour do not count towards the cap', async () => {
  const user = await createUser({ hospital });
  await recentSends(user.id, 10, new Date(Date.now() - 61 * 60_000));
  assert.equal((await login(user.email, user.password)).status, 200);
});

test('the cap is per user', async () => {
  const busy = await createUser({ hospital });
  const other = await createUser({ hospital });
  await recentSends(busy.id, 10);
  assert.equal((await login(other.email, other.password)).status, 200);
});

// ---------- email trouble ----------

test('if the email cannot be sent the login fails, leaves no challenge, and is logged', async () => {
  const user = await createUser({ hospital });
  setMailFailure(true);
  const res = await login(user.email, user.password);
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'OTP_SEND_FAILED');
  assert.equal(res.body.challengeToken, undefined);
  assert.equal(await prisma.loginChallenge.count(), 0);
  assert.ok((await eventTypes(user)).includes('SEND_FAILED'));
});

// ---------- logging ----------

test('every step is logged with no code in it', async () => {
  const user = await createUser({ hospital });
  const { challengeToken, code } = await startLogin(user);
  await verifyCode(challengeToken, wrong(code));
  await backdateCode(challengeToken);
  await resendCode(challengeToken);
  await verifyCode(challengeToken, latestCode(user.email));
  assert.deepEqual(await eventTypes(user), ['SENT', 'WRONG_CODE', 'RESENT', 'VERIFIED']);
  const events = await prisma.otpEvent.findMany();
  assert.ok(events.every((e) => e.ipAddress));
  for (const c of allCodes()) assert.ok(!JSON.stringify(events).includes(`"${c}"`));
});

test('the code is never written to the console', async () => {
  const lines = [];
  const originals = {};
  for (const k of ['log', 'info', 'warn', 'error']) {
    originals[k] = console[k];
    console[k] = (...args) => lines.push(args.map(String).join(' '));
  }
  try {
    const user = await createUser({ hospital });
    const { challengeToken, code } = await startLogin(user);
    await verifyCode(challengeToken, wrong(code));
    await backdateCode(challengeToken);
    await resendCode(challengeToken);
    await verifyCode(challengeToken, latestCode(user.email));
    setMailFailure(true); // the failure path logs too
    await login(user.email, user.password);
  } finally {
    Object.assign(console, originals);
  }
  assert.ok(lines.length > 0, 'the failure was logged');
  for (const c of allCodes()) assert.ok(!lines.some((l) => l.includes(c)), `code ${c} found in a log line`);
});

test('demo mode off: no response anywhere contains a code or a demoOtp field', async () => {
  const user = await createUser({ hospital });
  const responses = [];
  const { res, challengeToken, code } = await startLogin(user);
  responses.push(res, await verifyCode(challengeToken, wrong(code)));
  await backdateCode(challengeToken);
  responses.push(await resendCode(challengeToken));
  responses.push(await verifyCode(challengeToken, latestCode(user.email)));
  for (const r of responses) {
    const text = JSON.stringify(r.body) + r.setCookie.join();
    assert.ok(!text.includes('demoOtp'));
    for (const c of allCodes()) assert.ok(!text.includes(c));
  }
});

// ---------- the old authenticator system is gone ----------

test('the old MFA endpoints no longer exist', async () => {
  for (const path of ['/auth/mfa/verify', '/auth/mfa/setup/start', '/auth/mfa/setup/confirm']) {
    assert.equal((await api('POST', path, { body: { mfaToken: 'x'.repeat(43), code: '123456' } })).status, 404, path);
  }
});

test('an admin can no longer reset MFA, and the staff list has no MFA field', async () => {
  const admin = await createUser({ hospital, role: 'ADMIN' });
  const staff = await createUser({ hospital, role: 'DOCTOR' });
  const { accessToken } = await sessionFor(admin);
  assert.equal((await api('POST', `/admin/users/${staff.id}/reset-mfa`, { token: accessToken })).status, 404);
  const list = await api('GET', '/admin/staff', { token: accessToken });
  assert.equal(list.status, 200);
  assert.ok(!('mfaEnabled' in list.body.staff[0]));
});

test('a normal login still ends with a working session (full flow)', async () => {
  const user = await createUser({ hospital, role: 'NURSE' });
  const res = await fullLogin(user);
  assert.equal(res.status, 200);
  const me = await api('GET', '/auth/me', { token: res.body.accessToken });
  assert.equal(me.body.user.email, user.email);
});
