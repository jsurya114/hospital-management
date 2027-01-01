import 'dotenv/config';
import argon2 from 'argon2';
import { env } from '../src/config/env.js';
import { prisma } from '../src/config/prisma.js';

const HOSPITAL_CODE = 'HSP001';
const DEPARTMENTS = [
  { name: 'Cardiology', kind: 'CLINICAL' },
  { name: 'Neurology', kind: 'CLINICAL' }, // a second clinical department, to show that access stops at the department
  { name: 'Pharmacy', kind: 'PHARMACY' },
  { name: 'Laboratory', kind: 'LABORATORY' },
  { name: 'Reception', kind: 'RECEPTION' },
];

// Synthetic patients. Every name, number and note below is made up.
const PATIENTS = [
  {
    mrn: 'MRN-SEED-001', name: 'Asha Verma', dateOfBirth: '1968-04-12', sex: 'FEMALE', phone: '+91 555 0101', department: 'Cardiology',
    address: '12 Example Street, Testville', emergencyContactName: 'Ravi Verma', emergencyContactPhone: '+91 555 0102',
    allergies: [{ substance: 'Penicillin', reaction: 'Rash', severity: 'Moderate' }],
    vitals: [{ heartRate: 88, bpSystolic: 142, bpDiastolic: 90, tempC: 36.8, spo2: 96 }],
    notes: [
      { kind: 'DOCTOR', body: 'Chest pain on exertion. Plan: ECG, start beta blocker, review in 48 hours.' },
      { kind: 'CARE', body: 'Resting comfortably. Walked to the ward corridor with assistance.' },
    ],
    prescriptions: [
      { drug: 'Metoprolol', dose: '50 mg', route: 'Oral', frequency: 'Twice daily', status: 'PENDING' },
      { drug: 'Aspirin', dose: '75 mg', route: 'Oral', frequency: 'Once daily', status: 'DISPENSED' },
    ],
    labOrders: [
      { test: 'Troponin', status: 'COMPLETED', result: { value: '0.02', unit: 'ng/mL', referenceRange: '< 0.04' } },
      { test: 'Lipid panel', status: 'ORDERED' },
    ],
  },
  {
    mrn: 'MRN-SEED-002', name: 'Tomas Lindqvist', dateOfBirth: '1954-11-03', sex: 'MALE', phone: '+91 555 0103', department: 'Cardiology',
    allergies: [],
    vitals: [{ heartRate: 72, bpSystolic: 128, bpDiastolic: 82, tempC: 36.6, spo2: 98 }],
    notes: [{ kind: 'DOCTOR', body: 'Stable after valve repair. Continue anticoagulant, recheck INR tomorrow.' }],
    prescriptions: [{ drug: 'Warfarin', dose: '5 mg', route: 'Oral', frequency: 'Once daily', status: 'PENDING' }],
    labOrders: [{ test: 'INR', status: 'ORDERED' }],
  },
  {
    mrn: 'MRN-SEED-003', name: 'Mei Tanaka', dateOfBirth: '1990-07-21', sex: 'FEMALE', phone: '+91 555 0104', department: 'Neurology',
    allergies: [{ substance: 'Latex', reaction: 'Hives', severity: 'Mild' }],
    vitals: [{ heartRate: 76, bpSystolic: 118, bpDiastolic: 76, tempC: 37.0, spo2: 99 }],
    notes: [
      { kind: 'DOCTOR', body: 'Recurrent migraine with aura. MRI requested. Start preventive treatment.' },
      { kind: 'CARE', body: 'Headache score 4 of 10 this morning. Dark quiet room provided.' },
    ],
    prescriptions: [{ drug: 'Propranolol', dose: '40 mg', route: 'Oral', frequency: 'Twice daily', status: 'PENDING' }],
    labOrders: [{ test: 'Full blood count', status: 'COMPLETED', result: { value: '13.4', unit: 'g/dL', referenceRange: '12.0 - 15.5' } }],
  },
  {
    mrn: 'MRN-SEED-004', name: 'Omar Haddad', dateOfBirth: '1975-01-30', sex: 'MALE', phone: '+91 555 0105', department: 'Neurology',
    allergies: [{ substance: 'Sulfa drugs', reaction: 'Fever', severity: 'Severe' }],
    vitals: [{ heartRate: 64, bpSystolic: 124, bpDiastolic: 80, tempC: 36.5, spo2: 97 }],
    notes: [{ kind: 'CARE', body: 'Assisted with physiotherapy. Mobility improving.' }],
    prescriptions: [{ drug: 'Levetiracetam', dose: '500 mg', route: 'Oral', frequency: 'Twice daily', status: 'DISPENSED' }],
    labOrders: [],
  },
];

// A patient is created together with its clinical data, and only if its MRN is free. Running again changes nothing.
async function seedPatients(hospitalId) {
  let created = 0;
  for (const p of PATIENTS) {
    const exists = await prisma.patient.findUnique({ where: { hospitalId_mrn: { hospitalId, mrn: p.mrn } } });
    if (exists) continue;
    const department = await prisma.department.findUnique({ where: { hospitalId_name: { hospitalId, name: p.department } } });
    const withHospital = (rows) => rows.map((r) => ({ ...r, hospitalId }));

    await prisma.$transaction(async (tx) => {
      const patient = await tx.patient.create({
        data: {
          hospitalId, departmentId: department.id, mrn: p.mrn, name: p.name, dateOfBirth: new Date(`${p.dateOfBirth}T00:00:00Z`),
          sex: p.sex, phone: p.phone, address: p.address, emergencyContactName: p.emergencyContactName,
          emergencyContactPhone: p.emergencyContactPhone,
        },
      });
      const patientId = patient.id;
      await tx.allergy.createMany({ data: withHospital(p.allergies).map((r) => ({ ...r, patientId })) });
      await tx.vital.createMany({ data: withHospital(p.vitals).map((r) => ({ ...r, patientId })) });
      await tx.note.createMany({ data: withHospital(p.notes).map((r) => ({ ...r, patientId })) });
      await tx.prescription.createMany({
        data: withHospital(p.prescriptions).map((r) => ({ ...r, patientId, dispensedAt: r.status === 'DISPENSED' ? new Date() : null })),
      });
      for (const { result, ...order } of p.labOrders) {
        await tx.labOrder.create({
          data: {
            ...order, hospitalId, patientId, completedAt: order.status === 'COMPLETED' ? new Date() : null,
            results: result ? { create: { ...result, hospitalId } } : undefined,
          },
        });
      }
    });
    created++;
  }
  console.log(`Seed: ${created} synthetic patient(s) created (${PATIENTS.length - created} already existed).`);
}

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
  for (const { name, kind } of DEPARTMENTS) {
    await prisma.department.upsert({
      where: { hospitalId_name: { hospitalId: hospital.id, name } },
      update: { kind },
      create: { hospitalId: hospital.id, name, kind },
    });
  }
  await seedPatients(hospital.id);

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
