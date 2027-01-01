// Demo mode ON, and the rule that it is refused in production.
// node runs every test file in its own process, so switching it on here does not affect the other files.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.env.OTP_DEMO_MODE = 'true'; // must happen before the app reads its settings, so the app is imported after this line
const { prisma } = await import('../src/config/prisma.js');
const { env } = await import('../src/config/env.js');
const { hashToken } = await import('../src/utils/tokens.js');
const h = await import('./helpers.js');
const { login, startLogin, verifyCode, resendCode, backdateCode, latestCode, allCodes, mailsTo, clearMails, setMailFailure } = h;

let hospital;
before(h.startServer);
after(h.stopServer);
beforeEach(async () => {
  await h.resetDb();
  clearMails();
  setMailFailure(false);
  hospital = await h.createHospital('HSP001');
});

const wrong = (code) => (code === '000000' ? '000001' : '000000');

test('demo mode is on in this process', () => {
  assert.equal(env.OTP_DEMO_MODE, true);
});

test('demo on: login returns the code as demoOtp, and it is the same code that was emailed', async () => {
  const user = await h.createUser({ hospital });
  const { res, code } = await startLogin(user);
  assert.equal(res.status, 200);
  assert.match(res.body.demoOtp, /^\d{6}$/);
  assert.equal(res.body.demoOtp, code);
  assert.equal(mailsTo(user.email).length, 1, 'the email is still sent');
});

test('demo on: resend returns the new code as demoOtp', async () => {
  const user = await h.createUser({ hospital });
  const { challengeToken, res: first } = await startLogin(user);
  await backdateCode(challengeToken);
  const res = await resendCode(challengeToken);
  assert.equal(res.status, 200);
  assert.equal(res.body.demoOtp, latestCode(user.email));
  assert.ok(first.body.demoOtp);
});

test('demo on: the code logs in, and the verify answer never contains it', async () => {
  const user = await h.createUser({ hospital });
  const { res: start, challengeToken } = await startLogin(user);
  const code = start.body.demoOtp;
  const bad = await verifyCode(challengeToken, wrong(code));
  const good = await verifyCode(challengeToken, code);
  assert.equal(good.status, 200);
  assert.ok(good.body.accessToken);
  for (const r of [bad, good]) {
    assert.ok(!JSON.stringify(r.body).includes(code));
    assert.ok(!('demoOtp' in r.body));
  }
});

test('demo on: the code is still stored only as a hash, and the rules are unchanged', async () => {
  const user = await h.createUser({ hospital });
  const { res, challengeToken } = await startLogin(user);
  const code = res.body.demoOtp;
  const row = await prisma.loginChallenge.findFirst({ where: { userId: user.id } });
  assert.ok(!JSON.stringify(row).includes(code));
  // 5 tries, then the challenge is dead
  for (let i = 0; i < 5; i++) await verifyCode(challengeToken, wrong(code));
  assert.equal((await verifyCode(challengeToken, code)).status, 401);
  // resend wait and expiry still apply (another user: this one is now locked out)
  const second = await startLogin(await h.createUser({ hospital }));
  assert.equal((await resendCode(second.challengeToken)).body.error.code, 'OTP_RESEND_TOO_SOON');
  await prisma.loginChallenge.updateMany({ where: { tokenHash: hashToken(second.challengeToken) }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await verifyCode(second.challengeToken, second.res.body.demoOtp)).body.error.code, 'OTP_EXPIRED');
});

test('demo on: wrong codes still count towards the account lockout', async () => {
  const user = await h.createUser({ hospital });
  for (let i = 0; i < 5; i++) {
    const { res, challengeToken } = await startLogin(user);
    await verifyCode(challengeToken, wrong(res.body.demoOtp));
  }
  assert.equal((await login(user.email, user.password)).body.error.code, 'ACCOUNT_LOCKED');
});

test('demo on: a mail server that is down does not block testing, but the failure is logged', async () => {
  const user = await h.createUser({ hospital });
  setMailFailure(true);
  const res = await login(user.email, user.password);
  assert.equal(res.status, 200);
  assert.match(res.body.demoOtp, /^\d{6}$/);
  const types = (await prisma.otpEvent.findMany({ where: { userId: user.id } })).map((e) => e.type);
  assert.ok(types.includes('SEND_FAILED'));
});

test('demo on: the code is still never written to the console', async () => {
  const lines = [];
  const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  for (const k of Object.keys(saved)) console[k] = (...a) => lines.push(a.map(String).join(' '));
  let code;
  try {
    const user = await h.createUser({ hospital });
    const { res, challengeToken } = await startLogin(user);
    code = res.body.demoOtp;
    await verifyCode(challengeToken, wrong(code));
    await verifyCode(challengeToken, code);
    setMailFailure(true);
    await login(user.email, user.password);
  } finally {
    Object.assign(console, saved);
  }
  assert.ok(lines.length > 0);
  assert.ok(!lines.some((l) => l.includes(code)));
  for (const c of allCodes()) assert.ok(!lines.some((l) => l.includes(c)));
});

// ---------- demo mode is refused in production ----------
// Each case starts a fresh node process that only loads the settings file, with a made-up environment.

const serverDir = fileURLToPath(new URL('..', import.meta.url));
function loadSettings(overrides) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./src/config/env.js'); console.log('SETTINGS_OK')"], {
    cwd: serverDir,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      DATABASE_URL: process.env.DATABASE_URL,
      JWT_ACCESS_SECRET: 'j'.repeat(40),
      OTP_HMAC_KEY: 'o'.repeat(40),
      AUDIT_HMAC_KEY: 'a'.repeat(40),
      CLIENT_ORIGIN: 'https://app.example.test',
      SMTP_HOST: 'smtp.example.test',
      ...overrides,
    },
  });
}

test('production + OTP_DEMO_MODE=true: the server refuses to start and names the variable', () => {
  const r = loadSettings({ NODE_ENV: 'production', OTP_DEMO_MODE: 'true' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /OTP_DEMO_MODE/);
  assert.ok(!r.stdout.includes('SETTINGS_OK'));
});

test('production with demo mode false or unset starts normally', () => {
  for (const extra of [{ OTP_DEMO_MODE: 'false' }, {}]) {
    const r = loadSettings({ NODE_ENV: 'production', ...extra });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /SETTINGS_OK/);
  }
});

test('outside production demo mode may be turned on', () => {
  for (const nodeEnv of ['development', 'test']) {
    assert.equal(loadSettings({ NODE_ENV: nodeEnv, OTP_DEMO_MODE: 'true' }).status, 0, nodeEnv);
  }
});

test('an empty OTP_DEMO_MODE means off, and a strange value is refused', () => {
  assert.equal(loadSettings({ NODE_ENV: 'production', OTP_DEMO_MODE: '' }).status, 0);
  assert.equal(loadSettings({ NODE_ENV: 'development', OTP_DEMO_MODE: 'yes' }).status, 1);
});

test('the key for hashing codes is required, and a short one is refused', () => {
  for (const key of ['', 'short']) {
    const r = loadSettings({ NODE_ENV: 'development', OTP_HMAC_KEY: key });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /OTP_HMAC_KEY/);
    assert.ok(!r.stderr.includes('short'), 'the value is never printed');
  }
});
