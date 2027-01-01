// Step 1: patients and assignments, managed by the ADMIN of one hospital.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/config/prisma.js';
import { api, sessionFor, startServer, stopServer, resetDb, createHospital, createUser } from './helpers.js';

const DEPARTMENTS = [
  'Cardiology', 'Neurology',
  { name: 'Pharmacy', kind: 'PHARMACY' }, { name: 'Laboratory', kind: 'LABORATORY' }, { name: 'Reception', kind: 'RECEPTION' },
];
let a, b, adminA, adminB, tokenA, tokenB;
const dept = (hospital, name) => hospital.departments.find((d) => d.name === name);

before(startServer);
after(stopServer);
beforeEach(async () => {
  await resetDb();
  a = await createHospital('HSPA01', DEPARTMENTS);
  b = await createHospital('HSPB01', DEPARTMENTS);
  adminA = await createUser({ hospital: a, role: 'ADMIN' });
  adminB = await createUser({ hospital: b, role: 'ADMIN' });
  tokenA = (await sessionFor(adminA)).accessToken;
  tokenB = (await sessionFor(adminB)).accessToken;
});

const validPatient = (hospital, extra = {}) => ({
  name: 'Test Patient', dateOfBirth: '1980-05-17', sex: 'FEMALE', phone: '+91 555 0100',
  departmentId: dept(hospital, 'Cardiology').id, ...extra,
});
const create = (token, body) => api('POST', '/admin/patients', { token, body });
const newPatient = async (token = tokenA, hospital = a, extra = {}) => (await create(token, validPatient(hospital, extra))).body.patient;
const staff = (hospital, role, departmentName = 'Cardiology', extra = {}) =>
  createUser({ hospital, role, department: dept(hospital, departmentName), ...extra });
const assign = (token, patientId, userId) => api('POST', `/admin/patients/${patientId}/assignments`, { token, body: { userId } });
const activeCount = (patientId) => prisma.patientAssignment.count({ where: { patientId, endedAt: null } });

// ---------- who may use the routes ----------

test('patient routes need a login and the ADMIN role', async () => {
  const doctor = await staff(a, 'DOCTOR');
  const doctorToken = (await sessionFor(doctor)).accessToken;
  const p = await newPatient();
  const id = p.id;
  for (const [method, path] of [
    ['GET', '/admin/patients'], ['POST', '/admin/patients'], ['GET', `/admin/patients/${id}`],
    ['GET', `/admin/patients/${id}/assignable-staff`], ['POST', `/admin/patients/${id}/assignments`],
    ['DELETE', `/admin/patients/${id}/assignments/${id}`], ['POST', `/admin/patients/${id}/discharge`],
  ]) {
    assert.equal((await api(method, path)).status, 401, `${method} ${path} without a token`);
    assert.equal((await api(method, path, { token: doctorToken })).status, 403, `${method} ${path} as a doctor`);
  }
});

// ---------- creating patients ----------

test('an admin creates a patient in their own hospital; the server sets hospital, status and MRN', async () => {
  const res = await create(tokenA, validPatient(a, { hospitalId: b.id, status: 'DISCHARGED', mrn: 'MRN-HACK', createdById: adminB.id }));
  assert.equal(res.status, 201);
  const p = res.body.patient;
  assert.equal(p.status, 'ADMITTED');
  assert.match(p.mrn, /^MRN-\d{8}$/);
  assert.equal(p.dateOfBirth, '1980-05-17');
  assert.equal(p.department.name, 'Cardiology');
  const row = await prisma.patient.findUnique({ where: { id: p.id } });
  assert.equal(row.hospitalId, a.id);
  assert.equal(row.createdById, adminA.id);
});

test('the patient department must be a CLINICAL department of the admin\'s hospital', async () => {
  for (const name of ['Pharmacy', 'Laboratory', 'Reception']) {
    const res = await create(tokenA, validPatient(a, { departmentId: dept(a, name).id }));
    assert.equal(res.status, 400, name);
    assert.equal(res.body.error.code, 'DEPARTMENT_NOT_CLINICAL');
  }
  const other = await create(tokenA, validPatient(a, { departmentId: dept(b, 'Cardiology').id }));
  assert.equal(other.status, 404, "another hospital's department looks missing");
  assert.equal((await create(tokenA, validPatient(a, { departmentId: crypto.randomUUID() }))).status, 404);
  assert.equal(await prisma.patient.count(), 0);
});

test('bad patient input is refused', async () => {
  const bad = [
    { name: 'A' }, { name: '' }, { dateOfBirth: '2020-02-31' }, { dateOfBirth: '17/05/1980' }, { dateOfBirth: '2999-01-01' },
    { dateOfBirth: '1800-01-01' }, { sex: 'X' }, { phone: 'call me' }, { phone: undefined }, { departmentId: 'not-a-uuid' },
    { emergencyContactPhone: 'abc' }, { address: 'x'.repeat(201) },
  ];
  for (const change of bad) {
    assert.equal((await create(tokenA, validPatient(a, change))).status, 400, JSON.stringify(change));
  }
  assert.equal(await prisma.patient.count(), 0);
});

test('optional fields may be left empty', async () => {
  const res = await create(tokenA, validPatient(a, { address: '', emergencyContactName: '', emergencyContactPhone: '' }));
  assert.equal(res.status, 201);
  assert.equal(res.body.patient.address, null);
});

// ---------- hospital isolation ----------

test('the list and the detail show only the admin\'s own hospital; other ids look missing', async () => {
  const mine = await newPatient(tokenA, a);
  const theirs = await newPatient(tokenB, b);
  const list = await api('GET', '/admin/patients', { token: tokenA });
  assert.deepEqual(list.body.patients.map((p) => p.id), [mine.id]);

  const staffB = await staff(b, 'DOCTOR');
  for (const [method, path, body] of [
    ['GET', `/admin/patients/${theirs.id}`],
    ['GET', `/admin/patients/${theirs.id}/assignable-staff`],
    ['POST', `/admin/patients/${theirs.id}/assignments`, { userId: staffB.id }],
    ['POST', `/admin/patients/${theirs.id}/discharge`],
    ['GET', `/admin/patients/${crypto.randomUUID()}`],
  ]) {
    assert.equal((await api(method, path, { token: tokenA, body })).status, 404, `${method} ${path}`);
  }
  assert.equal((await prisma.patient.findUnique({ where: { id: theirs.id } })).status, 'ADMITTED');
  assert.equal(await activeCount(theirs.id), 0);
});

test('an id that is not a uuid is a 400, not a database error', async () => {
  assert.equal((await api('GET', '/admin/patients/123', { token: tokenA })).status, 400);
});

// ---------- assignments ----------

test('an admin assigns a doctor and a nurse of the patient\'s own department', async () => {
  const p = await newPatient();
  const doctor = await staff(a, 'DOCTOR');
  const nurse = await staff(a, 'NURSE');
  const a1 = await assign(tokenA, p.id, doctor.id);
  assert.equal(a1.status, 201);
  assert.equal(a1.body.assignment.user.role, 'DOCTOR');
  assert.equal((await assign(tokenA, p.id, nurse.id)).status, 201);

  const detail = await api('GET', `/admin/patients/${p.id}`, { token: tokenA });
  assert.deepEqual(detail.body.patient.assignments.map((x) => x.user.name).length, 2);
  const row = await prisma.patientAssignment.findFirst({ where: { userId: doctor.id } });
  assert.equal(row.assignedById, adminA.id);
  assert.equal(row.hospitalId, a.id);
  const list = await api('GET', '/admin/patients', { token: tokenA });
  assert.equal(list.body.patients[0].activeAssignments, 2);
});

test('staff of another department cannot be assigned', async () => {
  const p = await newPatient(); // Cardiology
  const neurologist = await staff(a, 'DOCTOR', 'Neurology');
  const res = await assign(tokenA, p.id, neurologist.id);
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'DEPARTMENT_MISMATCH');
  const noDepartment = await createUser({ hospital: a, role: 'NURSE' });
  assert.equal((await assign(tokenA, p.id, noDepartment.id)).body.error.code, 'DEPARTMENT_MISMATCH');
  assert.equal(await activeCount(p.id), 0);
});

test('only approved doctors and nurses of the same hospital can be assigned', async () => {
  const p = await newPatient();
  const refused = [
    await staff(a, 'PHARMACIST', 'Cardiology'),
    await staff(a, 'LAB_CHEMIST', 'Cardiology'),
    await staff(a, 'RECEPTIONIST', 'Cardiology'),
    await staff(a, 'ADMIN', 'Cardiology'),
    await staff(a, 'DOCTOR', 'Cardiology', { status: 'PENDING' }),
    await staff(a, 'DOCTOR', 'Cardiology', { status: 'REJECTED' }),
    await staff(b, 'DOCTOR', 'Cardiology'), // other hospital
  ];
  for (const u of refused) assert.equal((await assign(tokenA, p.id, u.id)).status, 404, `${u.role} ${u.status}`);
  assert.equal((await assign(tokenA, p.id, crypto.randomUUID())).status, 404);
  assert.equal(await activeCount(p.id), 0);
});

test('assigning the same person twice is refused, also when both requests arrive together', async () => {
  const p = await newPatient();
  const doctor = await staff(a, 'DOCTOR');
  assert.equal((await assign(tokenA, p.id, doctor.id)).status, 201);
  const again = await assign(tokenA, p.id, doctor.id);
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'ALREADY_ASSIGNED');

  const nurse = await staff(a, 'NURSE');
  const results = await Promise.all(Array.from({ length: 6 }, () => assign(tokenA, p.id, nurse.id)));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(await prisma.patientAssignment.count({ where: { userId: nurse.id } }), 1);
});

test('the database itself refuses a second active assignment', async () => {
  const p = await newPatient();
  const doctor = await staff(a, 'DOCTOR');
  const row = { hospitalId: a.id, patientId: p.id, userId: doctor.id, assignedById: adminA.id };
  await prisma.patientAssignment.create({ data: row });
  await assert.rejects(prisma.patientAssignment.create({ data: row }));
  await prisma.patientAssignment.updateMany({ data: { endedAt: new Date() } });
  await prisma.patientAssignment.create({ data: row }); // allowed again once the first one ended
});

test('the assignable list holds only free doctors and nurses of the patient\'s department', async () => {
  const p = await newPatient();
  const free = await staff(a, 'DOCTOR');
  const taken = await staff(a, 'NURSE');
  await staff(a, 'DOCTOR', 'Neurology');
  await staff(a, 'PHARMACIST', 'Cardiology');
  await staff(b, 'DOCTOR');
  await assign(tokenA, p.id, taken.id);
  const res = await api('GET', `/admin/patients/${p.id}/assignable-staff`, { token: tokenA });
  assert.deepEqual(res.body.staff.map((s) => s.id), [free.id]);
  assert.deepEqual(Object.keys(res.body.staff[0]).sort(), ['id', 'name', 'role']);
});

test('removing an assignment ends it and keeps the row', async () => {
  const p = await newPatient();
  const doctor = await staff(a, 'DOCTOR');
  const { assignment } = (await assign(tokenA, p.id, doctor.id)).body;
  const res = await api('DELETE', `/admin/patients/${p.id}/assignments/${assignment.id}`, { token: tokenA });
  assert.equal(res.status, 204);
  const row = await prisma.patientAssignment.findUnique({ where: { id: assignment.id } });
  assert.ok(row.endedAt);
  assert.equal(row.endedById, adminA.id);
  assert.equal((await api('DELETE', `/admin/patients/${p.id}/assignments/${assignment.id}`, { token: tokenA })).status, 404, 'already ended');
  assert.equal((await assign(tokenA, p.id, doctor.id)).status, 201, 'can be assigned again later');
});

test('another hospital\'s admin cannot remove an assignment', async () => {
  const p = await newPatient();
  const doctor = await staff(a, 'DOCTOR');
  const { assignment } = (await assign(tokenA, p.id, doctor.id)).body;
  assert.equal((await api('DELETE', `/admin/patients/${p.id}/assignments/${assignment.id}`, { token: tokenB })).status, 404);
  assert.equal(await activeCount(p.id), 1);
  // the right assignment id under the wrong patient id is not found either
  const other = await newPatient();
  assert.equal((await api('DELETE', `/admin/patients/${other.id}/assignments/${assignment.id}`, { token: tokenA })).status, 404);
  assert.equal(await activeCount(p.id), 1);
});

// ---------- discharge ----------

test('discharging ends all active assignments, and a discharged patient takes no new ones', async () => {
  const p = await newPatient();
  const doctor = await staff(a, 'DOCTOR');
  const nurse = await staff(a, 'NURSE');
  await assign(tokenA, p.id, doctor.id);
  await assign(tokenA, p.id, nurse.id);

  assert.equal((await api('POST', `/admin/patients/${p.id}/discharge`, { token: tokenA })).status, 204);
  const row = await prisma.patient.findUnique({ where: { id: p.id } });
  assert.equal(row.status, 'DISCHARGED');
  assert.ok(row.dischargedAt);
  assert.equal(await activeCount(p.id), 0);
  assert.equal(await prisma.patientAssignment.count({ where: { patientId: p.id } }), 2, 'history is kept');

  const late = await assign(tokenA, p.id, doctor.id);
  assert.equal(late.status, 409);
  assert.equal(late.body.error.code, 'PATIENT_DISCHARGED');
  const twice = await api('POST', `/admin/patients/${p.id}/discharge`, { token: tokenA });
  assert.equal(twice.status, 409);
});

test('a discharge and assignments that arrive together never leave an active assignment behind', async () => {
  const doctors = await Promise.all(Array.from({ length: 8 }, () => staff(a, 'DOCTOR')));
  for (let i = 0; i < 12; i++) {
    const p = await newPatient();
    await Promise.all([
      ...doctors.map((d) => assign(tokenA, p.id, d.id)),
      api('POST', `/admin/patients/${p.id}/discharge`, { token: tokenA }),
    ]);
    assert.equal(await activeCount(p.id), 0, `round ${i}`);
    assert.equal((await prisma.patient.findUnique({ where: { id: p.id } })).status, 'DISCHARGED');
  }
});

// ---------- the admin never sees clinical data ----------

test('clinical data is hidden from the admin: no field, no route, no secret text', async () => {
  const p = await newPatient();
  const secret = 'SECRET-CLINICAL-TEXT';
  await prisma.$transaction([
    prisma.allergy.create({ data: { hospitalId: a.id, patientId: p.id, substance: secret, reaction: secret, severity: secret } }),
    prisma.note.create({ data: { hospitalId: a.id, patientId: p.id, kind: 'DOCTOR', body: secret } }),
    prisma.prescription.create({ data: { hospitalId: a.id, patientId: p.id, drug: secret, dose: '1', route: 'Oral', frequency: 'Daily' } }),
    prisma.vital.create({ data: { hospitalId: a.id, patientId: p.id, heartRate: 999, bpSystolic: 1, bpDiastolic: 1, tempC: 36.5, spo2: 90 } }),
    prisma.labOrder.create({ data: { hospitalId: a.id, patientId: p.id, test: secret } }),
  ]);
  const doctor = await staff(a, 'DOCTOR');
  await assign(tokenA, p.id, doctor.id);

  const responses = [
    await api('GET', '/admin/patients', { token: tokenA }),
    await api('GET', `/admin/patients/${p.id}`, { token: tokenA }),
    await api('GET', `/admin/patients/${p.id}/assignable-staff`, { token: tokenA }),
  ];
  const clinicalKeys = ['allergies', 'vitals', 'notes', 'prescriptions', 'labOrders', 'heartRate', 'drug', 'body', 'diagnosis'];
  for (const r of responses) {
    const text = JSON.stringify(r.body);
    assert.ok(!text.includes(secret), 'secret clinical text leaked');
    for (const key of clinicalKeys) assert.ok(!text.includes(`"${key}"`), `${key} present`);
  }
  for (const sub of ['vitals', 'notes', 'prescriptions', 'allergies', 'lab-orders', 'clinical']) {
    assert.equal((await api('GET', `/admin/patients/${p.id}/${sub}`, { token: tokenA })).status, 404, sub);
  }
  const fields = Object.keys(responses[1].body.patient).sort();
  assert.deepEqual(fields, [
    'address', 'admittedAt', 'assignments', 'dateOfBirth', 'department', 'dischargedAt', 'emergencyContactName',
    'emergencyContactPhone', 'id', 'mrn', 'name', 'phone', 'sex', 'status',
  ]);
});

test('the department list tells clinical departments apart', async () => {
  const res = await api('GET', '/admin/departments', { token: tokenA });
  const kinds = Object.fromEntries(res.body.departments.map((d) => [d.name, d.kind]));
  assert.deepEqual(kinds, { Cardiology: 'CLINICAL', Neurology: 'CLINICAL', Pharmacy: 'PHARMACY', Laboratory: 'LABORATORY', Reception: 'RECEPTION' });
});
