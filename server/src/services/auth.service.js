import argon2 from 'argon2';
import { AppError } from '../utils/AppError.js';
import { findHospitalByCode } from '../repositories/hospital.repository.js';
import { env } from '../config/env.js';
import { MAX_FAILURES, LOCK_WINDOW_MS } from '../config/limits.js';
import { generateRandomToken, hashToken } from '../utils/tokens.js';
import { sendRegistrationEmail } from './mail.service.js';
import { findUserByEmail } from '../repositories/user.repository.js';
import {
  createLinkIfAllowed,
  findUsableToken,
  useTokenAndCreateUser,
} from '../repositories/registrationToken.repository.js';
import { recordLoginAttempt, reserveLoginAttempt, finishLoginAttempt } from '../repositories/loginAttempt.repository.js';

const LINK_TTL_MS = 30 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const EMAIL_ALREADY_USED = 'P2002'; // Prisma's unique-constraint error code
const INVALID_LINK = () => new AppError(400, 'This link is invalid or has expired', 'INVALID_LINK');

// Step 1: email a registration link if this email has no account. The caller always gets the same response.
export async function requestRegistrationLink(email) {
  if (await findUserByEmail(email)) return; // already has an account: send nothing
  // At most one new link per minute per email, so nobody can flood someone's inbox.
  const token = generateRandomToken();
  const created = await createLinkIfAllowed({
    email,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + LINK_TTL_MS),
    since: new Date(Date.now() - RESEND_COOLDOWN_MS),
  });
  if (!created) return;

  // The token goes after "#", which browsers never send to a server, so it stays out of server logs.
  const link = `${env.CLIENT_ORIGIN}/register/complete#token=${token}`;
  // Not awaited: sending takes time, and waiting would reveal whether an email was sent.
  sendRegistrationEmail(email, link).catch(() => console.error('Could not send registration email'));
}

// Step 2: the link was opened. Only now is the user created (as PENDING).
export async function completeRegistration({ token, name, password, hospitalCode, role }) {
  const link = await findUsableToken(hashToken(token));
  if (!link) throw INVALID_LINK();

  const hospital = await findHospitalByCode(hospitalCode);
  if (!hospital) throw new AppError(400, 'Invalid hospital ID', 'INVALID_HOSPITAL'); // link stays usable

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  try {
    const created = await useTokenAndCreateUser({
      tokenId: link.id,
      hospitalId: hospital.id,
      name,
      email: link.email, // the verified email from the link, never from the request
      passwordHash,
      role,
    });
    if (!created) throw INVALID_LINK(); // used by a parallel request
  } catch (err) {
    if (err.code === EMAIL_ALREADY_USED) throw INVALID_LINK(); // an account appeared in the meantime
    throw err;
  }
}

// ---------- Login ----------


// A real argon2 hash of a throwaway value. Unknown emails are checked against it,
// so "email not found" takes as long as "wrong password".
const DUMMY_HASH = await argon2.hash('not-a-real-password', { type: argon2.argon2id });

const INVALID_LOGIN = () => new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');

export async function loginUser({ email, password, ipAddress, userAgent }) {
  // 1. Reserve an attempt slot first. Locked? Checked by email (not user), so unknown emails
  //    behave exactly like real ones.
  const attemptId = await reserveLoginAttempt({
    email,
    ipAddress,
    userAgent,
    since: new Date(Date.now() - LOCK_WINDOW_MS),
    maxFailures: MAX_FAILURES,
  });
  if (!attemptId) {
    await recordLoginAttempt({ email, ipAddress, userAgent, success: false, failureReason: 'LOCKED' });
    throw new AppError(429, 'Too many failed attempts. Try again later.', 'ACCOUNT_LOCKED');
  }

  const finish = (user, success, failureReason) =>
    finishLoginAttempt(attemptId, { userId: user?.id, hospitalId: user?.hospitalId, success, failureReason });

  // 2. Verify the password (against a dummy hash if the email is unknown).
  const user = await findUserByEmail(email);
  const passwordOk = await argon2.verify(user?.passwordHash ?? DUMMY_HASH, password);

  // 3. Every failure gives the client the same error; the real reason goes only to LoginAttempt.
  if (!user) {
    await finish(null, false, 'UNKNOWN_EMAIL');
    throw INVALID_LOGIN();
  }
  if (!passwordOk) {
    await finish(user, false, 'BAD_PASSWORD');
    throw INVALID_LOGIN();
  }
  if (user.status !== 'APPROVED') {
    await finish(user, false, `ACCOUNT_${user.status}`); // ACCOUNT_PENDING or ACCOUNT_REJECTED
    throw INVALID_LOGIN();
  }

  await finish(user, true);
  return {
    id: user.id,
    hospitalId: user.hospitalId,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department?.name ?? null,
    mfaEnabled: Boolean(user.mfaEnabledAt),
  };
}
