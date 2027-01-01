import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/config/prisma.js';
import { api, sessionFor, startServer, stopServer, resetDb, createHospital, createUser } from './helpers.js';

let a, b; // two hospitals
let adminA, adminB, tokenA, tokenB;

before(startServer);
after(stopServer);
beforeEach(async () => {
  await resetDb();
  a = await createHospital('HSPA01');
  b = await createHospital('HSPB01');
  adminA = await createUser({ hospital: a, role: 'ADMIN', name: 'Admin A' });
  adminB = await createUser({ hospital: b, role: 'ADMIN', name: 'Admin B' });
  tokenA = (await sessionFor(adminA)).accessToken;
  tokenB = (await sessionFor(adminB)).accessToken;
});

const pendingIn = (hospital, extra = {}) => createUser({ hospital, status: 'PENDING', requestedRole: 'NURSE', ...extra });
const approve = (token, id, body) => api('POST', `/admin/registrations/${id}/approve`, { token, body });

test('admin routes need a login and the ADMIN role', async () => {
  const doctor = await createUser({ hospital: a, role: 'DOCTOR' });
  const doctorToken = (await sessionFor(doctor)).accessToken;
  for (const [method, path] of [
    ['GET', '/admin/registrations'], ['GET', '/admin/departments'], ['GET', '/admin/staff'],
    ['POST', `/admin/registrations/${doctor.id}/approve`], ['POST', `/admin/registrations/${doctor.id}/reject`],
  ]) {
    assert.equal((await api(method, path)).status, 401, `${path} without a token`);
    assert.equal((await api(method, path, { token: doctorToken })).status, 403, `${path} as a doctor`);
  }
});

test('the list shows only verified, pending people of the admin\'s own hospital, without secrets', async () => {
  const mine = await pendingIn(a);
  await pendingIn(b); // another hospital
  await pendingIn(a, { verified: false }); // email never verified
  await createUser({ hospital: a, status: 'REJECTED' });
  const res = await api('GET', '/admin/registrations', { token: tokenA });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.registrations.map((r) => r.id), [mine.id]);
  assert.ok(!JSON.stringify(res.body).includes('passwordHash'));
  assert.ok(!JSON.stringify(res.body).includes('argon2'));
});

test('approve: the admin sets the role and department; the requested role is not forced', async () => {
  const person = await pendingIn(a);
  const dept = a.departments[0];
  const res = await approve(tokenA, person.id, { role: 'DOCTOR', departmentId: dept.id });
  assert.equal(res.status, 200);
  const row = await prisma.user.findUnique({ where: { id: person.id } });
  assert.equal(row.status, 'APPROVED');
  assert.equal(row.role, 'DOCTOR');
  assert.equal(row.requestedRole, 'NURSE');
  assert.equal(row.departmentId, dept.id);
  assert.equal(row.reviewedById, adminA.id);
  assert.ok(row.reviewedAt);
});

test('approve: ADMIN cannot be assigned, and bad input is refused', async () => {
  const person = await pendingIn(a);
  const dept = a.departments[0];
  assert.equal((await approve(tokenA, person.id, { role: 'ADMIN', departmentId: dept.id })).status, 400);
  assert.equal((await approve(tokenA, person.id, { role: 'DOCTOR' })).status, 400);
  assert.equal((await approve(tokenA, 'not-a-uuid', { role: 'DOCTOR', departmentId: dept.id })).status, 400);
  assert.equal((await prisma.user.findUnique({ where: { id: person.id } })).status, 'PENDING');
});

test('a person who asked to be ADMIN can never be approved', async () => {
  const sneaky = await pendingIn(a, { requestedRole: 'ADMIN' });
  const res = await approve(tokenA, sneaky.id, { role: 'DOCTOR', departmentId: a.departments[0].id });
  assert.equal(res.status, 404);
  assert.equal((await prisma.user.findUnique({ where: { id: sneaky.id } })).status, 'PENDING');
});

test('hospital isolation: another hospital\'s user, department and unknown ids all look the same (404)', async () => {
  const theirs = await pendingIn(b);
  const mine = await pendingIn(a);
  const ghost = '00000000-0000-4000-8000-000000000000';

  const other = await approve(tokenA, theirs.id, { role: 'DOCTOR', departmentId: a.departments[0].id });
  const unknown = await approve(tokenA, ghost, { role: 'DOCTOR', departmentId: a.departments[0].id });
  assert.equal(other.status, 404);
  assert.deepEqual(other.body, unknown.body);
  assert.equal((await api('POST', `/admin/registrations/${theirs.id}/reject`, { token: tokenA })).status, 404);

  // my user, but a department of the other hospital
  const wrongDept = await approve(tokenA, mine.id, { role: 'DOCTOR', departmentId: b.departments[0].id });
  assert.equal(wrongDept.status, 404);

  assert.equal((await prisma.user.findUnique({ where: { id: theirs.id } })).status, 'PENDING');
  assert.equal((await prisma.user.findUnique({ where: { id: mine.id } })).status, 'PENDING');
  // and each admin can act on their own
  assert.equal((await approve(tokenB, theirs.id, { role: 'DOCTOR', departmentId: b.departments[0].id })).status, 200);
});

test('an unverified email cannot be approved even by id', async () => {
  const unverified = await pendingIn(a, { verified: false });
  assert.equal((await approve(tokenA, unverified.id, { role: 'DOCTOR', departmentId: a.departments[0].id })).status, 404);
});

test('already reviewed people give the same 404', async () => {
  const person = await pendingIn(a);
  const body = { role: 'DOCTOR', departmentId: a.departments[0].id };
  assert.equal((await approve(tokenA, person.id, body)).status, 200);
  assert.equal((await approve(tokenA, person.id, body)).status, 404);
  assert.equal((await api('POST', `/admin/registrations/${person.id}/reject`, { token: tokenA })).status, 404);
});

test('reject: the person stays rejected and cannot log in', async () => {
  const person = await pendingIn(a);
  assert.equal((await api('POST', `/admin/registrations/${person.id}/reject`, { token: tokenA })).status, 200);
  const row = await prisma.user.findUnique({ where: { id: person.id } });
  assert.equal(row.status, 'REJECTED');
  assert.equal(row.reviewedById, adminA.id);
  const res = await api('POST', '/auth/login', { body: { email: person.email, password: person.password } });
  assert.equal(res.status, 401);
});

test('parallel approve and reject of one person: exactly one wins', async () => {
  const person = await pendingIn(a);
  const results = await Promise.all([
    approve(tokenA, person.id, { role: 'DOCTOR', departmentId: a.departments[0].id }),
    api('POST', `/admin/registrations/${person.id}/reject`, { token: tokenA }),
    approve(tokenA, person.id, { role: 'NURSE', departmentId: a.departments[1].id }),
  ]);
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 404).length, 2);
});

test('departments: an admin sees only their own hospital\'s', async () => {
  const res = await api('GET', '/admin/departments', { token: tokenA });
  assert.deepEqual(res.body.departments.map((d) => d.id).sort(), a.departments.map((d) => d.id).sort());
});

test('an approved person can start a login (they reach the code step)', async () => {
  const person = await pendingIn(a);
  await approve(tokenA, person.id, { role: 'NURSE', departmentId: a.departments[0].id });
  const res = await api('POST', '/auth/login', { body: { email: person.email, password: person.password } });
  assert.equal(res.status, 200);
  assert.ok(res.body.challengeToken);
});

test('the department must be of the kind the role needs', async () => {
  const h = await createHospital('HSPK01', [
    'Cardiology', { name: 'Pharmacy', kind: 'PHARMACY' }, { name: 'Laboratory', kind: 'LABORATORY' }, { name: 'Reception', kind: 'RECEPTION' },
  ]);
  const admin = await createUser({ hospital: h, role: 'ADMIN' });
  const token = (await sessionFor(admin)).accessToken;
  const id = (name) => h.departments.find((d) => d.name === name).id;
  const allowed = { DOCTOR: 'Cardiology', NURSE: 'Cardiology', PHARMACIST: 'Pharmacy', LAB_CHEMIST: 'Laboratory', RECEPTIONIST: 'Reception' };

  for (const [role, right] of Object.entries(allowed)) {
    for (const name of Object.keys({ Cardiology: 1, Pharmacy: 1, Laboratory: 1, Reception: 1 })) {
      const person = await pendingIn(h, { requestedRole: role });
      const res = await approve(token, person.id, { role, departmentId: id(name) });
      if (name === right) {
        assert.equal(res.status, 200, `${role} in ${name}`);
      } else {
        assert.equal(res.status, 400, `${role} in ${name}`);
        assert.equal(res.body.error.code, 'ROLE_DEPARTMENT_MISMATCH');
        assert.equal((await prisma.user.findUnique({ where: { id: person.id } })).status, 'PENDING');
      }
    }
  }
});
