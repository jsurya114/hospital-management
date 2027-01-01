// Step 3: the audit log. Every patient-record request is recorded, in a hash chain per hospital.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { prisma } from '../src/config/prisma.js';
import { env } from '../src/config/env.js';
import { api, sessionFor, startServer, stopServer, resetDb, createHospital, createUser } from './helpers.js';

const DEPARTMENTS = ['Cardiology', 'Neurology', { name: 'Pharmacy', kind: 'PHARMACY' }];
let h, other, admin, otherAdmin, doctor, nurse, patient, foreignPatient, tokens;

before(startServer);
after(stopServer);
beforeEach(async () => {
  await resetDb();
  await setAuditFailure(false);
  h = await createHospital('HSPA01', DEPARTMENTS);
  other = await createHospital('HSPB01', DEPARTMENTS);
  const cardio = (x) => x.departments.find((d) => d.name === 'Cardiology');
  admin = await createUser({ hospital: h, role: 'ADMIN' });
  otherAdmin = await createUser({ hospital: other, role: 'ADMIN' });
  doctor = await createUser({ hospital: h, role: 'DOCTOR', department: cardio(h) });
  nurse = await createUser({ hospital: h, role: 'NURSE', department: cardio(h) });
  tokens = {};
  for (const [k, u] of Object.entries({ admin, otherAdmin, doctor, nurse })) tokens[k] = (await sessionFor(u)).accessToken;
  patient = await makePatient(h);
  foreignPatient = await makePatient(other);
  await prisma.patientAssignment.create({ data: { hospitalId: h.id, patientId: patient.id, userId: doctor.id, assignedById: admin.id } });
});

async function makePatient(hospital) {
  return prisma.patient.create({
    data: {
      hospitalId: hospital.id, departmentId: hospital.departments.find((d) => d.name === 'Cardiology').id,
      mrn: `MRN-${Math.floor(Math.random() * 1e9)}`, name: 'Pat Example', dateOfBirth: new Date('1970-01-01T00:00:00Z'), sex: 'MALE', phone: '+91 555 0000',
    },
  });
}

// Makes every new audit row fail, as a broken or full database would.
async function setAuditFailure(on) {
  await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT IF EXISTS "test_no_rows"');
  if (on) await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" ADD CONSTRAINT "test_no_rows" CHECK (false) NOT VALID');
}
// The append-only trigger is switched off only to simulate someone tampering with the database directly.
async function tamper(fn) {
  await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" DISABLE TRIGGER "AuditLog_append_only"');
  try {
    await fn();
  } finally {
    await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" ENABLE TRIGGER "AuditLog_append_only"');
  }
}

const call = (who, method, path, { body, purpose = 'TREATMENT' } = {}) =>
  api(method, path, { token: tokens[who], body, headers: purpose ? { 'X-Purpose': purpose } : {} });
const rows = (hospital = h) => prisma.auditLog.findMany({ where: { hospitalId: hospital.id }, orderBy: { seq: 'asc' } });
const verify = (who = 'admin') => api('GET', '/admin/audit/verify', { token: tokens[who] });

// ---------- what is recorded ----------

test('an allowed request is recorded with user, hospital, patient, time, action, purpose, result and reason', async () => {
  const before = Date.now();
  assert.equal((await call('doctor', 'GET', `/patients/${patient.id}`)).status, 200);
  const [e] = await rows();
  assert.equal(e.hospitalId, h.id);
  assert.equal(e.userId, doctor.id);
  assert.equal(e.userRole, 'DOCTOR');
  assert.equal(e.patientId, patient.id);
  assert.equal(e.action, 'VIEW_RECORD');
  assert.equal(e.purpose, 'TREATMENT');
  assert.equal(e.result, 'ALLOWED');
  assert.equal(e.reason, 'ALLOWED');
  assert.ok(e.ipAddress);
  assert.equal(e.seq, 1);
  assert.equal(e.prevHash, '0'.repeat(64));
  assert.match(e.hash, /^[0-9a-f]{64}$/);
  assert.ok(e.createdAt.getTime() >= before - 1000 && e.createdAt.getTime() <= Date.now() + 1000);
});

test('denied requests are recorded with the real reason (which the client never sees)', async () => {
  const foreign = crypto.randomUUID();
  const cases = [
    [() => call('doctor', 'GET', `/patients/${patient.id}`, { purpose: null }), 'PURPOSE_MISSING', patient.id, null],
    [() => call('doctor', 'GET', `/patients/${patient.id}`, { purpose: 'LAB_WORK' }), 'PURPOSE_NOT_ALLOWED', patient.id, 'LAB_WORK'],
    [() => call('nurse', 'GET', `/patients/${patient.id}`), 'NOT_ASSIGNED', patient.id, 'TREATMENT'],
    [() => call('doctor', 'GET', `/patients/${foreignPatient.id}`), 'PATIENT_NOT_FOUND', foreignPatient.id, 'TREATMENT'],
    [() => call('doctor', 'GET', `/patients/${foreign}`), 'PATIENT_NOT_FOUND', foreign, 'TREATMENT'],
    [() => call('doctor', 'GET', '/patients/not-a-uuid'), 'PATIENT_NOT_FOUND', null, 'TREATMENT'],
    [() => call('admin', 'GET', `/patients/${patient.id}`), 'ROLE_NOT_ALLOWED', patient.id, 'TREATMENT'],
    [() => call('doctor', 'POST', `/patients/${patient.id}/vitals`, { body: {} }), 'ACTION_NOT_ALLOWED', patient.id, 'TREATMENT'],
  ];
  for (const [run, reason, patientId, purpose] of cases) {
    const res = await run(); // one after the other, so the newest entry is the one just made
    assert.equal(res.status, 403);
    assert.ok(!JSON.stringify(res.body).includes(reason), `${reason} leaked to the client`);
    const last = (await prisma.auditLog.findMany({ where: { hospitalId: h.id }, orderBy: { seq: 'desc' }, take: 1 }))[0];
    assert.equal(last.result, 'DENIED');
    assert.equal(last.reason, reason);
    assert.equal(last.patientId, patientId, reason);
    assert.equal(last.purpose, purpose, reason);
  }
});

test('a request for another hospital\'s patient is logged in the requester\'s hospital, not the patient\'s', async () => {
  await call('doctor', 'GET', `/patients/${foreignPatient.id}`);
  assert.equal((await rows(h)).length, 1);
  assert.equal((await rows(other)).length, 0);
});

test('every action type is recorded', async () => {
  await prisma.user.update({ where: { id: nurse.id }, data: {} });
  await prisma.patientAssignment.create({ data: { hospitalId: h.id, patientId: patient.id, userId: nurse.id, assignedById: admin.id } });
  await call('doctor', 'GET', '/patients');
  await call('doctor', 'GET', `/patients/${patient.id}`);
  await call('doctor', 'POST', `/patients/${patient.id}/notes`, { body: { body: 'n' } });
  await call('doctor', 'POST', `/patients/${patient.id}/prescriptions`, { body: { drug: 'a', dose: 'b', route: 'c', frequency: 'd' } });
  await call('doctor', 'POST', `/patients/${patient.id}/lab-orders`, { body: { test: 't' } });
  await call('nurse', 'POST', `/patients/${patient.id}/vitals`, { body: { heartRate: 80, bpSystolic: 120, bpDiastolic: 80, tempC: 37, spo2: 97 } });
  const actions = (await rows()).map((r) => r.action);
  assert.deepEqual(actions, ['LIST_PATIENTS', 'VIEW_RECORD', 'ADD_NOTE', 'ADD_PRESCRIPTION', 'ADD_LAB_ORDER', 'ADD_VITAL']);
  assert.ok((await rows()).every((r) => r.result === 'ALLOWED'));
});

test('a purpose header that is not a known purpose is never stored', async () => {
  await call('doctor', 'GET', `/patients/${patient.id}`, { purpose: '<script>alert(1)</script>'.repeat(20) });
  const [e] = await rows();
  assert.equal(e.purpose, null);
  assert.equal(e.result, 'DENIED');
});

test('requests without a login are not patient-record requests by anyone, and leave no entry', async () => {
  assert.equal((await api('GET', `/patients/${patient.id}`)).status, 401);
  assert.equal((await rows()).length, 0);
});

test('no clinical text and no code ever ends up in the log', async () => {
  await prisma.note.create({ data: { hospitalId: h.id, patientId: patient.id, kind: 'DOCTOR', body: 'CLINICAL-SECRET-TEXT' } });
  await call('doctor', 'GET', `/patients/${patient.id}`);
  await call('doctor', 'POST', `/patients/${patient.id}/notes`, { body: { body: 'ANOTHER-SECRET-TEXT' } });
  assert.ok(!JSON.stringify(await rows()).includes('SECRET-TEXT'));
});

// ---------- the hash chain ----------

const sealed = (e) => JSON.stringify([
  e.hospitalId, e.seq, e.prevHash, e.createdAt.toISOString(), e.userId, e.userRole, e.patientId, e.action, e.purpose, e.result, e.reason, e.ipAddress,
]);
const keyedHash = (e) => crypto.createHmac('sha256', env.AUDIT_HMAC_KEY).update(sealed(e)).digest('hex');

test('each entry is sealed with a keyed hash of itself and the one before', async () => {
  for (let i = 0; i < 4; i++) await call('doctor', 'GET', `/patients/${patient.id}`, { purpose: i % 2 ? 'TREATMENT' : null });
  const all = await rows();
  all.forEach((e, i) => {
    assert.equal(e.seq, i + 1);
    assert.equal(e.prevHash, i === 0 ? '0'.repeat(64) : all[i - 1].hash);
    assert.equal(e.hash, keyedHash(e));
    assert.notEqual(e.hash, crypto.createHash('sha256').update(sealed(e)).digest('hex'), 'not a plain, forgeable hash');
  });
  const v = await verify();
  assert.equal(v.status, 200);
  assert.equal(v.body.valid, true);
});

test('every hospital has its own chain', async () => {
  const otherDoctor = await createUser({ hospital: other, role: 'DOCTOR', department: other.departments[0] });
  tokens.od = (await sessionFor(otherDoctor)).accessToken;
  await call('doctor', 'GET', `/patients/${patient.id}`);
  await call('doctor', 'GET', `/patients/${patient.id}`);
  await call('od', 'GET', `/patients/${foreignPatient.id}`);
  const a = await rows(h);
  const b = await rows(other);
  assert.deepEqual(a.map((e) => e.seq), [1, 2]);
  assert.deepEqual(b.map((e) => e.seq), [1]);
  assert.equal(b[0].prevHash, '0'.repeat(64));
  assert.equal((await verify('admin')).body.valid, true);
  assert.equal((await verify('otherAdmin')).body.valid, true);
});

test('parallel requests never fork or skip the chain', async () => {
  const calls = [];
  for (let i = 0; i < 40; i++) {
    calls.push(call(i % 2 ? 'doctor' : 'nurse', 'GET', `/patients/${patient.id}`)); // half allowed, half denied
  }
  await Promise.all(calls);
  const all = await rows();
  assert.equal(all.length, 40);
  assert.deepEqual(all.map((e) => e.seq), Array.from({ length: 40 }, (_, i) => i + 1));
  all.forEach((e, i) => assert.equal(e.prevHash, i === 0 ? '0'.repeat(64) : all[i - 1].hash));
  assert.equal(all.filter((e) => e.result === 'ALLOWED').length, 20);
  const v = await verify();
  assert.equal(v.body.valid, true);
});

// ---------- tampering ----------

async function seed(n = 6) {
  for (let i = 0; i < n; i++) await call('doctor', 'GET', `/patients/${patient.id}`);
}

test('the database refuses to change or delete an entry', async () => {
  await seed(2);
  const [first] = await rows();
  await assert.rejects(prisma.auditLog.update({ where: { id: first.id }, data: { reason: 'EDITED' } }), /cannot be changed or deleted/);
  await assert.rejects(prisma.auditLog.delete({ where: { id: first.id } }), /cannot be changed or deleted/);
  await assert.rejects(prisma.auditLog.deleteMany({ where: { hospitalId: h.id } }), /cannot be changed or deleted/);
  assert.equal((await rows()).length, 2);
});

test('verify finds an edited entry', async () => {
  await seed();
  const target = (await rows())[2];
  await tamper(() => prisma.auditLog.update({ where: { id: target.id }, data: { result: 'ALLOWED', reason: 'EDITED', action: 'VIEW_RECORD' } }));
  const v = await verify();
  assert.deepEqual([v.body.valid, v.body.brokenAtSeq, v.body.problem], [false, 3, 'ENTRY_CHANGED']);
});

test('verify finds a deleted entry', async () => {
  await seed();
  const target = (await rows())[2];
  await tamper(() => prisma.auditLog.delete({ where: { id: target.id } }));
  const v = await verify();
  assert.deepEqual([v.body.valid, v.body.brokenAtSeq, v.body.problem], [false, 3, 'MISSING_ENTRY']);
});

test('verify finds a broken link', async () => {
  await seed();
  const target = (await rows())[3];
  await tamper(() => prisma.auditLog.update({ where: { id: target.id }, data: { prevHash: 'f'.repeat(64) } }));
  const v = await verify();
  assert.deepEqual([v.body.valid, v.body.brokenAtSeq, v.body.problem], [false, 4, 'BROKEN_LINK']);
});

test('someone who edits an entry and recomputes the hash without the key is still caught', async () => {
  await seed();
  const target = (await rows())[1];
  const edited = { ...target, reason: 'EDITED' };
  const forged = crypto.createHash('sha256').update(sealed(edited)).digest('hex');
  await tamper(() => prisma.auditLog.update({ where: { id: target.id }, data: { reason: 'EDITED', hash: forged } }));
  const v = await verify();
  assert.equal(v.body.valid, false);
  assert.equal(v.body.brokenAtSeq, 2);
});

test('verify also catches tampering in the middle of a long chain', async () => {
  await seed(30);
  const target = (await rows())[20];
  await tamper(() => prisma.auditLog.update({ where: { id: target.id }, data: { userRole: 'ADMIN' } }));
  assert.equal((await verify()).body.brokenAtSeq, 21);
});

// ---------- no record, no access ----------

test('if the log cannot be written, access is refused: reads, writes, denials and the admin view', async () => {
  await seed(1);
  await setAuditFailure(true);
  const view = await call('doctor', 'GET', `/patients/${patient.id}`);
  assert.equal(view.status, 503);
  assert.equal(view.body.error.code, 'AUDIT_UNAVAILABLE');
  assert.equal(view.body.patient, undefined);
  assert.ok(!JSON.stringify(view.body).includes('Pat Example'));

  const write = await call('doctor', 'POST', `/patients/${patient.id}/notes`, { body: { body: 'must not be saved' } });
  assert.equal(write.status, 503);
  assert.equal(await prisma.note.count({ where: { body: 'must not be saved' } }), 0);

  assert.equal((await call('nurse', 'GET', `/patients/${patient.id}`)).status, 503, 'a denial that cannot be recorded is not silent either');
  assert.equal((await call('doctor', 'GET', '/patients')).status, 503);
  assert.equal((await api('GET', '/admin/audit', { token: tokens.admin })).status, 503);
  assert.equal((await verify()).status, 503);

  await setAuditFailure(false);
  assert.equal((await call('doctor', 'GET', `/patients/${patient.id}`)).status, 200, 'works again once logging works');
  assert.equal((await verify()).body.valid, true);
});

test('a failed audit write leaves no half entry and does not break the chain', async () => {
  await seed(2);
  await setAuditFailure(true);
  await call('doctor', 'GET', `/patients/${patient.id}`);
  await setAuditFailure(false);
  await call('doctor', 'GET', `/patients/${patient.id}`);
  assert.deepEqual((await rows()).map((e) => e.seq), [1, 2, 3]);
  assert.equal((await verify()).body.valid, true);
});

// ---------- the admin log view ----------

test('only an ADMIN can read the log or verify it', async () => {
  for (const path of ['/admin/audit', '/admin/audit/verify']) {
    assert.equal((await api('GET', path)).status, 401);
    assert.equal((await call('doctor', 'GET', path)).status, 403);
  }
});

test('the admin sees newest entries first, with names and record numbers but no hashes', async () => {
  await call('doctor', 'GET', `/patients/${patient.id}`);
  await call('nurse', 'GET', `/patients/${patient.id}`);
  const res = await api('GET', '/admin/audit', { token: tokens.admin });
  assert.equal(res.status, 200);
  const [newest, older] = res.body.entries;
  assert.ok(newest.seq > older.seq);
  assert.equal(older.user.name, 'Test User');
  assert.equal(older.patient.mrn, patient.mrn);
  assert.deepEqual(Object.keys(older).sort(), ['action', 'createdAt', 'detail', 'ipAddress', 'patient', 'patientId', 'purpose', 'reason', 'result', 'seq', 'targetUser', 'user', 'userRole']);
  assert.ok(!JSON.stringify(res.body).includes('hash'));
  assert.ok(!JSON.stringify(res.body).includes(doctor.email.replace('@', '@x')), 'no password hash or secrets');
  assert.ok(!JSON.stringify(res.body).includes('passwordHash'));
});

test('the admin log is paged and can be filtered', async () => {
  await seed(5);
  await call('nurse', 'GET', `/patients/${patient.id}`); // denied
  const page1 = await api('GET', '/admin/audit?limit=4', { token: tokens.admin });
  assert.equal(page1.body.entries.length, 4);
  const lastSeq = page1.body.entries.at(-1).seq;
  const page2 = await api('GET', `/admin/audit?limit=4&beforeSeq=${lastSeq}`, { token: tokens.admin });
  assert.ok(page2.body.entries.every((e) => e.seq < lastSeq));
  const denied = await api('GET', '/admin/audit?result=DENIED', { token: tokens.admin });
  assert.ok(denied.body.entries.length >= 1 && denied.body.entries.every((e) => e.result === 'DENIED'));
});

test('an admin sees only their own hospital\'s log', async () => {
  await call('doctor', 'GET', `/patients/${patient.id}`);
  const res = await api('GET', '/admin/audit', { token: tokens.otherAdmin });
  assert.ok(res.body.entries.every((e) => e.action === 'VIEW_AUDIT_LOG'), 'the other admin sees no doctor entries');
  assert.ok(!JSON.stringify(res.body).includes(patient.id));
  assert.equal((await verify('otherAdmin')).body.entries, 2);
});

test('reading or verifying the log is itself recorded', async () => {
  await api('GET', '/admin/audit', { token: tokens.admin });
  await verify();
  const all = await rows();
  assert.deepEqual(all.map((e) => e.action), ['VIEW_AUDIT_LOG', 'VERIFY_AUDIT_LOG']);
  assert.ok(all.every((e) => e.userId === admin.id && e.userRole === 'ADMIN' && e.result === 'ALLOWED' && e.patientId === null));
});

test('bad log queries are refused', async () => {
  for (const q of ['limit=0', 'limit=101', 'limit=abc', 'beforeSeq=0', 'beforeSeq=x', 'result=MAYBE']) {
    assert.equal((await api('GET', `/admin/audit?${q}`, { token: tokens.admin })).status, 400, q);
  }
});

// ---------- review fixes ----------

test('an id written in capital letters is logged and sealed the same way the database returns it', async () => {
  const res = await call('doctor', 'GET', `/patients/${patient.id.toUpperCase()}`);
  assert.equal(res.status, 200);
  const [e] = await rows();
  assert.equal(e.patientId, patient.id);
  assert.equal((await verify()).body.valid, true, 'a capital-letter id must not make the chain look tampered with');
});

test('the database refuses to empty the audit table', async () => {
  await seed(2);
  await assert.rejects(prisma.$executeRawUnsafe('TRUNCATE "AuditLog"'), /cannot be changed or deleted/);
  await assert.rejects(prisma.$executeRawUnsafe('TRUNCATE "Hospital" CASCADE'), /cannot be changed or deleted/);
  assert.equal((await rows()).length, 2);
});
