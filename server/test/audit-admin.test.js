// Admin actions are recorded in the same hash chain, in the same transaction as the action itself.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/config/prisma.js';
import { api, sessionFor, startServer, stopServer, resetDb, createHospital, createUser } from './helpers.js';

const DEPARTMENTS = ['Cardiology', 'Neurology', { name: 'Pharmacy', kind: 'PHARMACY' }];
let h, other, admin, otherAdmin, tokenA, tokenB, doctor, cardio, neuro, pharmacy;

before(startServer);
after(stopServer);
beforeEach(async () => {
  await resetDb();
  await setAuditFailure(false);
  h = await createHospital('HSPA01', DEPARTMENTS);
  other = await createHospital('HSPB01', DEPARTMENTS);
  const d = (hospital, name) => hospital.departments.find((x) => x.name === name);
  [cardio, neuro, pharmacy] = ['Cardiology', 'Neurology', 'Pharmacy'].map((n) => d(h, n));
  admin = await createUser({ hospital: h, role: 'ADMIN' });
  otherAdmin = await createUser({ hospital: other, role: 'ADMIN' });
  doctor = await createUser({ hospital: h, role: 'DOCTOR', department: cardio });
  tokenA = (await sessionFor(admin)).accessToken;
  tokenB = (await sessionFor(otherAdmin)).accessToken;
});

async function setAuditFailure(on) {
  await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT IF EXISTS "test_no_rows"');
  if (on) await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" ADD CONSTRAINT "test_no_rows" CHECK (false) NOT VALID');
}
async function tamper(fn) {
  await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" DISABLE TRIGGER "AuditLog_append_only"');
  try {
    await fn();
  } finally {
    await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" ENABLE TRIGGER "AuditLog_append_only"');
  }
}

const rows = (hospital = h) => prisma.auditLog.findMany({ where: { hospitalId: hospital.id }, orderBy: { seq: 'asc' } });
const last = async () => (await rows()).at(-1);
const verify = (token = tokenA) => api('GET', '/admin/audit/verify', { token });
const pending = (extra = {}) => createUser({ hospital: h, status: 'PENDING', requestedRole: 'NURSE', ...extra });
const approve = (token, id, body) => api('POST', `/admin/registrations/${id}/approve`, { token, body });
const newPatient = async (hospital = h, dep = cardio) => prisma.patient.create({
  data: { hospitalId: hospital.id, departmentId: dep.id, mrn: `MRN-${Math.floor(Math.random() * 1e9)}`, name: 'Pat Example', dateOfBirth: new Date('1970-01-01T00:00:00Z'), sex: 'MALE', phone: '+91 555 0000' },
});
const assign = (token, patientId, userId) => api('POST', `/admin/patients/${patientId}/assignments`, { token, body: { userId } });
const patientBody = (dep = cardio) => ({ name: 'New Patient', dateOfBirth: '1990-01-01', sex: 'FEMALE', phone: '+91 555 1111', departmentId: dep.id });

// ---------- every admin action is recorded ----------

test('approve and reject are recorded with the person and the result', async () => {
  const a = await pending();
  const b = await pending();
  assert.equal((await approve(tokenA, a.id, { role: 'NURSE', departmentId: cardio.id })).status, 200);
  const e1 = await last();
  assert.deepEqual(
    [e1.action, e1.result, e1.reason, e1.userId, e1.userRole, e1.targetUserId, e1.detail, e1.patientId, e1.purpose, e1.hospitalId],
    ['APPROVE_REGISTRATION', 'ALLOWED', 'ALLOWED', admin.id, 'ADMIN', a.id, 'role=NURSE; department=Cardiology', null, null, h.id],
  );
  assert.ok(e1.ipAddress);

  assert.equal((await api('POST', `/admin/registrations/${b.id}/reject`, { token: tokenA })).status, 200);
  const e2 = await last();
  assert.deepEqual([e2.action, e2.result, e2.targetUserId, e2.seq], ['REJECT_REGISTRATION', 'ALLOWED', b.id, 2]);
});

test('create patient, assign, unassign and discharge are recorded', async () => {
  const created = await api('POST', '/admin/patients', { token: tokenA, body: patientBody() });
  assert.equal(created.status, 201);
  const p = created.body.patient;
  let e = await last();
  assert.deepEqual([e.action, e.result, e.patientId, e.detail], ['CREATE_PATIENT', 'ALLOWED', p.id, 'department=Cardiology']);

  const a = await assign(tokenA, p.id, doctor.id);
  assert.equal(a.status, 201);
  e = await last();
  assert.deepEqual([e.action, e.result, e.patientId, e.targetUserId], ['ASSIGN_STAFF', 'ALLOWED', p.id, doctor.id]);

  const assignmentId = a.body.assignment.id;
  assert.equal((await api('DELETE', `/admin/patients/${p.id}/assignments/${assignmentId}`, { token: tokenA })).status, 204);
  e = await last();
  assert.deepEqual([e.action, e.result, e.patientId, e.targetUserId, e.detail], ['UNASSIGN_STAFF', 'ALLOWED', p.id, doctor.id, `assignment=${assignmentId}`]);

  assert.equal((await api('POST', `/admin/patients/${p.id}/discharge`, { token: tokenA })).status, 204);
  e = await last();
  assert.deepEqual([e.action, e.result, e.patientId], ['DISCHARGE_PATIENT', 'ALLOWED', p.id]);
  assert.deepEqual((await rows()).map((r) => r.seq), [1, 2, 3, 4]);
  assert.equal((await verify()).body.valid, true);
});

test('refused admin actions are recorded too, with the real reason', async () => {
  const person = await pending();
  const foreign = await newPatient(other, other.departments[0]);
  const p = await newPatient();
  const neurologist = await createUser({ hospital: h, role: 'DOCTOR', department: neuro });
  await assign(tokenA, p.id, doctor.id);
  const ghost = crypto.randomUUID();

  const cases = [
    [() => approve(tokenA, person.id, { role: 'NURSE', departmentId: other.departments[0].id }), 'DEPARTMENT_NOT_FOUND', 404],
    [() => approve(tokenA, person.id, { role: 'NURSE', departmentId: pharmacy.id }), 'ROLE_DEPARTMENT_MISMATCH', 400],
    [() => approve(tokenA, ghost, { role: 'NURSE', departmentId: cardio.id }), 'REGISTRATION_NOT_FOUND', 404],
    [() => api('POST', `/admin/registrations/${ghost}/reject`, { token: tokenA }), 'REGISTRATION_NOT_FOUND', 404],
    [() => api('POST', '/admin/patients', { token: tokenA, body: patientBody(pharmacy) }), 'DEPARTMENT_NOT_CLINICAL', 400],
    [() => api('POST', '/admin/patients', { token: tokenA, body: patientBody(other.departments[0]) }), 'DEPARTMENT_NOT_FOUND', 404],
    [() => assign(tokenA, foreign.id, doctor.id), 'PATIENT_NOT_FOUND', 404],
    [() => assign(tokenA, p.id, ghost), 'STAFF_NOT_FOUND', 404],
    [() => assign(tokenA, p.id, neurologist.id), 'DEPARTMENT_MISMATCH', 400],
    [() => assign(tokenA, p.id, doctor.id), 'ALREADY_ASSIGNED', 409],
    [() => api('DELETE', `/admin/patients/${p.id}/assignments/${ghost}`, { token: tokenA }), 'ASSIGNMENT_NOT_FOUND', 404],
    [() => api('POST', `/admin/patients/${foreign.id}/discharge`, { token: tokenA }), 'PATIENT_NOT_FOUND', 404],
  ];
  for (const [run, reason, status] of cases) {
    const res = await run();
    assert.equal(res.status, status, reason);
    const e = await last();
    assert.equal(e.result, 'DENIED', reason);
    assert.equal(e.reason, reason);
    if (status === 404) assert.equal(res.body.error.code, 'NOT_FOUND', 'every not-found looks the same to the caller');
  }
  await api('POST', `/admin/patients/${p.id}/discharge`, { token: tokenA });
  assert.equal((await api('POST', `/admin/patients/${p.id}/discharge`, { token: tokenA })).status, 409);
  const twice = await last();
  assert.deepEqual([twice.result, twice.reason], ['DENIED', 'PATIENT_DISCHARGED']);
  assert.equal((await assign(tokenA, p.id, doctor.id)).status, 409);
  assert.equal((await last()).reason, 'PATIENT_DISCHARGED');
});

test('an action of another hospital\'s admin is logged in that admin\'s hospital only', async () => {
  const p = await newPatient();
  await api('POST', `/admin/patients/${p.id}/discharge`, { token: tokenB }); // refused: not their patient
  assert.equal((await rows(h)).length, 0);
  const [e] = await rows(other);
  assert.deepEqual([e.action, e.result, e.reason, e.patientId], ['DISCHARGE_PATIENT', 'DENIED', 'PATIENT_NOT_FOUND', p.id]);
  assert.equal((await prisma.patient.findUnique({ where: { id: p.id } })).status, 'ADMITTED');
});

test('invalid input and non-admins leave no entry', async () => {
  const doctorToken = (await sessionFor(doctor)).accessToken;
  await api('POST', '/admin/patients', { token: tokenA, body: { name: 'x' } }); // 400
  await api('POST', '/admin/patients/not-a-uuid/discharge', { token: tokenA }); // 400
  await api('POST', `/admin/patients/${crypto.randomUUID()}/discharge`, { token: doctorToken }); // 403
  await api('POST', '/admin/patients', { token: undefined, body: patientBody() }); // 401
  assert.equal((await rows()).length, 0);
});

test('the admin log page shows who and what an admin action was about', async () => {
  const person = await pending({ name: 'Nina Newcomer' });
  await approve(tokenA, person.id, { role: 'NURSE', departmentId: cardio.id });
  const res = await api('GET', '/admin/audit', { token: tokenA });
  const entry = res.body.entries.find((e) => e.action === 'APPROVE_REGISTRATION');
  assert.equal(entry.targetUser.name, 'Nina Newcomer');
  assert.equal(entry.detail, 'role=NURSE; department=Cardiology');
  assert.ok(!JSON.stringify(res.body).includes('targetUserId'));
});

// ---------- no record, no action ----------

test('if the log cannot be written, none of the six admin actions happens', async () => {
  const person = await pending();
  const toReject = await pending();
  const p = await newPatient();
  const second = await createUser({ hospital: h, role: 'NURSE', department: cardio });
  const assigned = await prisma.patientAssignment.create({ data: { hospitalId: h.id, patientId: p.id, userId: doctor.id, assignedById: admin.id } });
  const patientsBefore = await prisma.patient.count();
  await setAuditFailure(true);

  const results = {
    approve: await approve(tokenA, person.id, { role: 'NURSE', departmentId: cardio.id }),
    reject: await api('POST', `/admin/registrations/${toReject.id}/reject`, { token: tokenA }),
    create: await api('POST', '/admin/patients', { token: tokenA, body: patientBody() }),
    assign: await assign(tokenA, p.id, second.id),
    unassign: await api('DELETE', `/admin/patients/${p.id}/assignments/${assigned.id}`, { token: tokenA }),
    discharge: await api('POST', `/admin/patients/${p.id}/discharge`, { token: tokenA }),
  };
  for (const [name, res] of Object.entries(results)) {
    assert.equal(res.status, 503, name);
    assert.equal(res.body.error.code, 'AUDIT_UNAVAILABLE', name);
  }
  assert.equal((await prisma.user.findUnique({ where: { id: person.id } })).status, 'PENDING');
  assert.equal((await prisma.user.findUnique({ where: { id: toReject.id } })).status, 'PENDING');
  assert.equal(await prisma.patient.count(), patientsBefore);
  assert.equal(await prisma.patientAssignment.count({ where: { userId: second.id } }), 0);
  assert.equal((await prisma.patientAssignment.findUnique({ where: { id: assigned.id } })).endedAt, null);
  const row = await prisma.patient.findUnique({ where: { id: p.id } });
  assert.equal(row.status, 'ADMITTED');

  await setAuditFailure(false);
  assert.equal((await approve(tokenA, person.id, { role: 'NURSE', departmentId: cardio.id })).status, 200, 'works once logging works');
});

test('a refusal that cannot be recorded is not silent either', async () => {
  await setAuditFailure(true);
  const res = await api('POST', `/admin/patients/${crypto.randomUUID()}/discharge`, { token: tokenA });
  assert.equal(res.status, 503);
});

test('a failed audit write leaves the chain intact', async () => {
  const p = await newPatient();
  await api('POST', `/admin/patients/${p.id}/discharge`, { token: tokenA });
  await setAuditFailure(true);
  await api('POST', '/admin/patients', { token: tokenA, body: patientBody() });
  await setAuditFailure(false);
  await api('POST', '/admin/patients', { token: tokenA, body: patientBody() });
  assert.deepEqual((await rows()).map((e) => e.seq), [1, 2]);
  assert.equal((await verify()).body.valid, true);
});

// ---------- chain ----------

test('admin actions and patient-record requests share one chain, also when they arrive together', async () => {
  const p = await newPatient();
  await prisma.patientAssignment.create({ data: { hospitalId: h.id, patientId: p.id, userId: doctor.id, assignedById: admin.id } });
  const doctorToken = (await sessionFor(doctor)).accessToken;
  const people = await Promise.all(Array.from({ length: 8 }, () => pending()));
  const calls = [];
  for (const person of people) calls.push(approve(tokenA, person.id, { role: 'NURSE', departmentId: cardio.id }));
  for (let i = 0; i < 8; i++) calls.push(api('POST', '/admin/patients', { token: tokenA, body: patientBody() }));
  for (let i = 0; i < 12; i++) calls.push(api('GET', `/patients/${p.id}`, { token: doctorToken, headers: { 'X-Purpose': 'TREATMENT' } }));
  const results = await Promise.all(calls);
  assert.ok(results.every((r) => r.status === 200 || r.status === 201));
  const all = await rows();
  assert.equal(all.length, 28);
  assert.deepEqual(all.map((e) => e.seq), Array.from({ length: 28 }, (_, i) => i + 1));
  all.forEach((e, i) => i > 0 && assert.equal(e.prevHash, all[i - 1].hash));
  assert.equal((await verify()).body.valid, true);
});

test('parallel duplicate admin actions: one wins, the others are recorded as refused, chain intact', async () => {
  const p = await newPatient();
  const results = await Promise.all(Array.from({ length: 6 }, () => assign(tokenA, p.id, doctor.id)));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  const all = await rows();
  assert.equal(all.filter((e) => e.result === 'ALLOWED').length, 1);
  assert.equal(all.filter((e) => e.reason === 'ALREADY_ASSIGNED').length, 5);
  assert.equal((await verify()).body.valid, true);
});

test('the target and the detail are sealed: changing either is detected', async () => {
  const person = await pending();
  await approve(tokenA, person.id, { role: 'NURSE', departmentId: cardio.id });
  const [e] = await rows();
  await tamper(() => prisma.auditLog.update({ where: { id: e.id }, data: { detail: 'role=DOCTOR; department=Cardiology' } }));
  assert.deepEqual([(await verify()).body.valid, (await verify()).body.brokenAtSeq], [false, 1]);
  await tamper(() => prisma.auditLog.update({ where: { id: e.id }, data: { detail: e.detail, targetUserId: doctor.id } }));
  assert.equal((await verify()).body.valid, false);
  await tamper(() => prisma.auditLog.update({ where: { id: e.id }, data: { targetUserId: e.targetUserId } }));
  assert.equal((await verify()).body.valid, true, 'restoring the original values restores the seal');
});

test('entries without a target or detail keep the seal they always had', async () => {
  // a patient-record entry has neither field: its hash must not depend on them
  const p = await newPatient();
  await prisma.patientAssignment.create({ data: { hospitalId: h.id, patientId: p.id, userId: doctor.id, assignedById: admin.id } });
  const doctorToken = (await sessionFor(doctor)).accessToken;
  await api('GET', `/patients/${p.id}`, { token: doctorToken, headers: { 'X-Purpose': 'TREATMENT' } });
  const [e] = await rows();
  assert.equal(e.targetUserId, null);
  assert.equal(e.detail, null);
  assert.equal((await verify()).body.valid, true);
});
