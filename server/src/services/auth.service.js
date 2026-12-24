import argon2 from 'argon2';
import { AppError } from '../utils/AppError.js';
import { findHospitalByCode } from '../repositories/hospital.repository.js';
import { createUser } from '../repositories/user.repository.js';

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
