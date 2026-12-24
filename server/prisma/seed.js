import 'dotenv/config';
import argon2 from 'argon2';
import { env } from '../src/config/env.js';
import { prisma } from '../src/config/prisma.js';

const HOSPITAL_CODE = 'HSP001';
const DEPARTMENTS = ['Cardiology', 'Pharmacy', 'Laboratory', 'Reception'];

async function main() {
  const { SEED_ADMIN_EMAIL, SEED_ADMIN_NAME, SEED_ADMIN_PASSWORD } = env;
  if (!SEED_ADMIN_EMAIL || !SEED_ADMIN_NAME || !SEED_ADMIN_PASSWORD) {
    throw new Error('Set SEED_ADMIN_EMAIL, SEED_ADMIN_NAME and SEED_ADMIN_PASSWORD in .env');
  }
  const email = SEED_ADMIN_EMAIL.toLowerCase();

  // Idempotent: upsert by unique hospitalCode, create admin only if the email is free.
  const hospital = await prisma.hospital.upsert({
    where: { hospitalCode: HOSPITAL_CODE },
    update: {},
    create: { hospitalCode: HOSPITAL_CODE, name: 'Synthetic General Hospital' },
  });

  // Idempotent: the (hospitalId, name) pair is unique.
  for (const name of DEPARTMENTS) {
    await prisma.department.upsert({
      where: { hospitalId_name: { hospitalId: hospital.id, name } },
      update: {},
      create: { hospitalId: hospital.id, name },
    });
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Seed: admin already exists (${existing.hospitalId === hospital.id ? 'HSP001' : 'OTHER HOSPITAL'}), nothing changed.`);
    return;
  }

  const passwordHash = await argon2.hash(SEED_ADMIN_PASSWORD, { type: argon2.argon2id });
  await prisma.user.create({
    data: {
      hospitalId: hospital.id,
      email,
      name: SEED_ADMIN_NAME,
      passwordHash,
      requestedRole: 'ADMIN',
      role: 'ADMIN',
      status: 'APPROVED',
    },
  });
  console.log('Seed: created hospital HSP001, its departments and its admin.');
}

main()
  .catch((e) => {
    console.error('Seed failed:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
