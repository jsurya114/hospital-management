import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { generateSecret, generateURI, verifySync } from 'otplib';
import { AppError } from '../utils/AppError.js';
import { generateRandomToken, hashToken } from '../utils/tokens.js';
import { encryptSecret, decryptSecret } from '../utils/crypto.js';
import { MAX_FAILURES, LOCK_WINDOW_MS } from '../config/limits.js';
import {
  createChallenge,
  findUsableChallenge,
  consumeChallenge,
  setChallengePendingSecretIfNone,
  findChallengePendingSecret,
  claimTotpStep,
  claimRecoveryCode,
  enableMfa,
} from '../repositories/mfa.repository.js';
import {
  recordLoginAttempt,
  reserveLoginAttempt,
  finishLoginAttempt,
} from '../repositories/loginAttempt.repository.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const ISSUER = 'Hospital Platform';
const RECOVERY_CODE_COUNT = 10;
// No look-alike characters (0/o, 1/l/i), so codes are easy to read and type.
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const expired = () => new AppError(401, 'Your sign-in expired. Please log in again.', 'MFA_EXPIRED');
const badCode = () => new AppError(401, 'Invalid code', 'INVALID_MFA_CODE');

// ---------- Challenge: what the user holds between "password ok" and "code ok" ----------

// Called after the password was accepted. Gives NO access or refresh token.
export async function beginMfaChallenge(user) {
  const mfaToken = generateRandomToken();
  await createChallenge({
    userId: user.id,
    tokenHash: hashToken(mfaToken),
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
  });
  return { mfaToken, mfaStatus: user.mfaEnabled ? 'CODE_REQUIRED' : 'SETUP_REQUIRED' };
}

async function loadChallenge(mfaToken) {
  const challenge = await findUsableChallenge(hashToken(mfaToken));
  // A user who was disabled or rejected since logging in must not get through either.
  if (!challenge || challenge.user.status !== 'APPROVED') throw expired();
  return challenge;
}

// ---------- Setup (first login) ----------

export async function startSetup({ mfaToken }) {
  const challenge = await loadChallenge(mfaToken);
  const { user } = challenge;
  if (user.mfaEnabledAt) throw new AppError(400, 'MFA is already set up', 'MFA_ALREADY_SET_UP');

  // The secret belongs to THIS login challenge, never to the user. A new login always gets a new secret,
  // so someone who only knew the password cannot keep a secret that the real user later scans.
  // Calling this twice with the same token shows the same QR code.
  let stored = challenge.pendingSecretEnc;
  if (!stored) {
    await setChallengePendingSecretIfNone(challenge.id, encryptSecret(generateSecret(), user.id));
    stored = await findChallengePendingSecret(challenge.id); // re-read: another request may have won
  }
  const secret = decryptSecret(stored, user.id);
  const otpauthUrl = generateURI({ issuer: ISSUER, label: user.email, secret });
  return { secret, otpauthUrl, qrCode: await QRCode.toDataURL(otpauthUrl) };
}

export async function confirmSetup({ mfaToken, code, meta }) {
  const challenge = await loadChallenge(mfaToken);
  const { user } = challenge;
  if (user.mfaEnabledAt) throw new AppError(400, 'MFA is already set up', 'MFA_ALREADY_SET_UP');
  if (!challenge.pendingSecretEnc) throw new AppError(400, 'Start MFA setup first', 'MFA_SETUP_REQUIRED');

  let step = null;
  const ok = await checkWithAttemptLimit(user, meta, async () => {
    step = matchTotp(challenge.pendingSecretEnc, user.id, code);
    return step !== null;
  });
  if (!ok) throw badCode();

  const recoveryCodes = makeRecoveryCodes();
  const enabled = await enableMfa({
    userId: user.id,
    secretEnc: challenge.pendingSecretEnc,
    step,
    challengeId: challenge.id,
    recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
  });
  if (!enabled) throw expired();

  return { user: publicUser(user), recoveryCodes: recoveryCodes.map(formatRecoveryCode) };
}

// ---------- Every later login ----------

export async function verifyLogin({ mfaToken, code, meta }) {
  const challenge = await loadChallenge(mfaToken);
  const { user } = challenge;
  if (!user.mfaEnabledAt) throw new AppError(400, 'MFA setup required', 'MFA_SETUP_REQUIRED');

  const ok = await checkWithAttemptLimit(user, meta, () => checkCode(user, code));
  if (!ok) throw badCode();

  // The challenge works once: a second use of the same token fails here.
  if (!(await consumeChallenge(challenge.id))) throw expired();
  return { user: publicUser(user) };
}

// ---------- Helpers ----------

// Wrong codes count like wrong passwords: 5 failures in 15 minutes lock the email.
// The attempt is reserved BEFORE the code is checked, so parallel guesses cannot slip past the limit.
async function checkWithAttemptLimit(user, meta, check) {
  const attemptId = await reserveLoginAttempt({
    email: user.email,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    since: new Date(Date.now() - LOCK_WINDOW_MS),
    maxFailures: MAX_FAILURES,
  });
  if (!attemptId) {
    await recordLoginAttempt({
      email: user.email, ipAddress: meta.ipAddress, userAgent: meta.userAgent, success: false, failureReason: 'LOCKED',
    });
    throw new AppError(429, 'Too many failed attempts. Try again later.', 'ACCOUNT_LOCKED');
  }

  const ok = await check();
  await finishLoginAttempt(attemptId, {
    userId: user.id,
    hospitalId: user.hospitalId,
    success: ok,
    failureReason: ok ? null : 'MFA_BAD_CODE',
  });
  return ok;
}

// Returns the matched time step, or null. Allows one step (30 s) either side for clock drift.
function matchTotp(secretEnc, userId, code) {
  if (!/^\d{6}$/.test(code)) return null;
  const secret = decryptSecret(secretEnc, userId);
  const result = verifySync({ secret, token: code, epochTolerance: 30 });
  return result.valid ? result.timeStep : null;
}

// A 6-digit authenticator code or a recovery code. Each can be used only once.
async function checkCode(user, code) {
  const step = matchTotp(user.mfaSecretEnc, user.id, code);
  if (step !== null) return claimTotpStep(user.id, step); // false if this step was already used

  const normalized = normalizeRecoveryCode(code);
  if (normalized.length !== 16) return false;
  return claimRecoveryCode(user.id, hashToken(normalized));
}

function makeRecoveryCodes() {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () =>
    Array.from({ length: 16 }, () => RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)]).join(''),
  );
}

const normalizeRecoveryCode = (code) => code.toLowerCase().replace(/[\s-]/g, '');
const hashRecoveryCode = (code) => hashToken(code); // 16 random characters (~79 bits): a plain hash is enough
const formatRecoveryCode = (code) => code.match(/.{4}/g).join('-');

function publicUser(user) {
  return {
    id: user.id,
    hospitalId: user.hospitalId,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department?.name ?? null,
  };
}
