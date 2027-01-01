import crypto from 'node:crypto';
import { AppError } from '../utils/AppError.js';
import { env } from '../config/env.js';
import { generateRandomToken, hashToken } from '../utils/tokens.js';
import {
  MAX_FAILURES,
  LOCK_WINDOW_MS,
  OTP_TTL_MS,
  OTP_MAX_TRIES,
  OTP_RESEND_COOLDOWN_MS,
  OTP_MAX_RESENDS,
  OTP_MAX_SENDS_PER_HOUR,
} from '../config/limits.js';
import {
  createChallenge,
  findChallenge,
  deleteChallenge,
  takeTry,
  consumeChallenge,
  replaceCode,
  recordOtpEvent,
  countRecentSends,
} from '../repositories/otp.repository.js';
import { recordLoginAttempt, reserveLoginAttempt, finishLoginAttempt } from '../repositories/loginAttempt.repository.js';
import { sendLoginCodeEmail } from './mail.service.js';

const expired = () => new AppError(401, 'Your sign-in expired. Please log in again.', 'OTP_EXPIRED');
const tooMany = () => new AppError(401, 'Too many wrong codes. Please log in again.', 'OTP_TOO_MANY_TRIES');

// ---------- Code helpers ----------

// 6 random digits from the system's secure random generator.
const makeCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

// A 6-digit code has only a million values, so a plain hash could be reversed in a moment if the database leaked.
// An HMAC with a secret key (kept outside the database) cannot. The challenge id is mixed in so the same code
// hashes differently in every challenge.
const hashCode = (challengeId, code) =>
  crypto.createHmac('sha256', env.OTP_HMAC_KEY).update(`${challengeId}:${code}`).digest('hex');

function sameHash(a, b) {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const maskEmail = (email) => {
  const [name, domain] = email.split('@');
  return `${name[0]}***@${domain}`;
};

// What the client needs to draw the code screen. The code itself is added ONLY in demo mode.
function sendInfo({ expiresAt, codeSentAt, resendCount }, code) {
  return {
    expiresAt,
    resendAvailableAt: new Date(codeSentAt.getTime() + OTP_RESEND_COOLDOWN_MS),
    resendsLeft: OTP_MAX_RESENDS - resendCount,
    ...(env.OTP_DEMO_MODE ? { demoOtp: code } : {}),
  };
}

// Sends the email. Normally a failure is an error. In demo mode the code is shown on screen anyway,
// so a missing mail server must not block testing.
async function deliver({ user, code, challengeId, meta }) {
  try {
    await sendLoginCodeEmail(user.email, code);
  } catch {
    console.error('Could not send login code email'); // never the address or the code
    await recordOtpEvent({ userId: user.id, challengeId, type: 'SEND_FAILED', ...meta });
    if (!env.OTP_DEMO_MODE) throw new AppError(503, 'Could not send the code. Please try again.', 'OTP_SEND_FAILED');
  }
}

// At most a few emails per user per hour, however many times they log in or resend.
async function checkSendLimit(userId) {
  const sent = await countRecentSends(userId, new Date(Date.now() - 60 * 60 * 1000));
  if (sent >= OTP_MAX_SENDS_PER_HOUR) {
    throw new AppError(429, 'Too many codes requested. Try again later.', 'OTP_SEND_LIMIT');
  }
}

// ---------- Start: after the password was accepted. Gives NO access or refresh token. ----------

export async function beginLoginChallenge(user, meta) {
  await checkSendLimit(user.id);

  const challengeToken = generateRandomToken();
  const id = crypto.randomUUID();
  const code = makeCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);
  await createChallenge({ id, userId: user.id, tokenHash: hashToken(challengeToken), codeHash: hashCode(id, code), codeSentAt: now, expiresAt });
  await recordOtpEvent({ userId: user.id, challengeId: id, type: 'SENT', ...meta });

  try {
    await deliver({ user, code, challengeId: id, meta });
  } catch (err) {
    await deleteChallenge(id); // nothing was delivered, so the challenge is useless
    throw err;
  }
  return { challengeToken, maskedEmail: maskEmail(user.email), ...sendInfo({ expiresAt, codeSentAt: now, resendCount: 0 }, code) };
}

// ---------- Resend ----------

export async function resendCode({ challengeToken, meta }) {
  const challenge = await loadUsableChallenge(challengeToken);
  const { user } = challenge;
  if (challenge.attempts >= OTP_MAX_TRIES) throw tooMany();
  if (challenge.resendCount >= OTP_MAX_RESENDS) {
    throw new AppError(429, 'No more codes can be sent for this login. Please log in again.', 'OTP_RESEND_LIMIT');
  }
  const wait = new AppError(429, 'Please wait a minute before asking for another code.', 'OTP_RESEND_TOO_SOON');
  if (Date.now() - challenge.codeSentAt.getTime() < OTP_RESEND_COOLDOWN_MS) throw wait;
  await checkSendLimit(user.id);

  const code = makeCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);
  const swapped = await replaceCode({
    id: challenge.id,
    codeHash: hashCode(challenge.id, code),
    now,
    expiresAt,
    cooldownBefore: new Date(now.getTime() - OTP_RESEND_COOLDOWN_MS),
    maxResends: OTP_MAX_RESENDS,
    maxTries: OTP_MAX_TRIES,
  });
  if (!swapped) throw wait; // a parallel request got there first
  await recordOtpEvent({ userId: user.id, challengeId: challenge.id, type: 'RESENT', ...meta });
  await deliver({ user, code, challengeId: challenge.id, meta });
  return sendInfo({ expiresAt, codeSentAt: now, resendCount: challenge.resendCount + 1 }, code);
}

// ---------- Verify ----------

export async function verifyCode({ challengeToken, code, meta }) {
  const challenge = await loadUsableChallenge(challengeToken);
  const { user } = challenge;
  if (challenge.attempts >= OTP_MAX_TRIES) throw tooMany();

  // Wrong codes count like wrong passwords: 5 failures in 15 minutes lock the email, so logging in again
  // does not give unlimited guesses. The slot is reserved BEFORE the code is checked.
  const attemptId = await reserveLoginAttempt({
    email: user.email,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    since: new Date(Date.now() - LOCK_WINDOW_MS),
    maxFailures: MAX_FAILURES,
  });
  if (!attemptId) {
    await recordLoginAttempt({ email: user.email, ...meta, success: false, failureReason: 'LOCKED' });
    throw new AppError(429, 'Too many failed attempts. Try again later.', 'ACCOUNT_LOCKED');
  }
  const finish = (success, failureReason) =>
    finishLoginAttempt(attemptId, { userId: user.id, hospitalId: user.hospitalId, success, failureReason });
  const event = (type) => recordOtpEvent({ userId: user.id, challengeId: challenge.id, type, ...meta });

  const tries = await takeTry(challenge.id, OTP_MAX_TRIES);
  if (tries === null) {
    await finish(false, 'OTP_TOO_MANY');
    await event('TOO_MANY');
    throw tooMany();
  }

  // Compare against the stored hash, and use the challenge up only if that same code is still the current one.
  const fresh = await findChallenge(hashToken(challengeToken));
  const matches = /^\d{6}$/.test(code) && fresh && sameHash(fresh.codeHash, hashCode(challenge.id, code));
  if (!matches) {
    await finish(false, 'OTP_BAD_CODE');
    await event('WRONG_CODE');
    if (tries >= OTP_MAX_TRIES) {
      await event('TOO_MANY');
      throw tooMany();
    }
    throw new AppError(401, `Invalid code. ${OTP_MAX_TRIES - tries} tries left.`, 'INVALID_OTP_CODE');
  }
  if (!(await consumeChallenge(challenge.id, fresh.codeHash))) {
    await finish(false, 'OTP_USED'); // a parallel request used it first, or a resend replaced it
    throw expired();
  }

  await finish(true);
  await event('VERIFIED');
  return {
    user: {
      id: user.id,
      hospitalId: user.hospitalId,
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department?.name ?? null,
    },
  };
}

// ---------- Shared ----------

// The challenge must exist, be unused and unexpired, and belong to a user who is still approved.
// Every failure looks the same to the client.
async function loadUsableChallenge(challengeToken) {
  const challenge = await findChallenge(hashToken(challengeToken));
  if (!challenge || challenge.usedAt || challenge.user.status !== 'APPROVED') throw expired();
  if (challenge.expiresAt <= new Date()) {
    await recordOtpEvent({ userId: challenge.user.id, challengeId: challenge.id, type: 'EXPIRED' });
    throw expired();
  }
  return challenge;
}
