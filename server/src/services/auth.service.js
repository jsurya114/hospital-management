import argon2 from 'argon2';
import { AppError } from '../utils/AppError.js';
import { findHospitalByCode } from '../repositories/hospital.repository.js';
import { createUser, findUserByEmail } from '../repositories/user.repository.js';
import { recordLoginAttempt, reserveLoginAttempt, finishLoginAttempt } from '../repositories/loginAttempt.repository.js';

const EMAIL_ALREADY_USED = 'P2002'; // Prisma's unique-constraint error code

export async function registerStaff({ name, email, password, hospitalCode, role }) {
  const hospital = await findHospitalByCode(hospitalCode);
  if (!hospital) {
    throw new AppError(400, 'Invalid hospital ID', 'INVALID_HOSPITAL');
  }

  // Hash before touching the email, so a duplicate email takes the same time as a new one.
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

  try {
    await createUser({ hospitalId: hospital.id, name, email, passwordHash, role });
  } catch (err) {
    // Email already registered: swallow the error so the response looks identical to success.
    if (err.code !== EMAIL_ALREADY_USED) throw err;
  }
}

// ---------- Login ----------

const MAX_FAILURES = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;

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
  return { id: user.id, hospitalId: user.hospitalId, name: user.name, email: user.email, role: user.role };
}
