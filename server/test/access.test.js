// Step 2: who may see or change a patient's record. Deny by default.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/config/prisma.js';
import { api, sessionFor, startServer, stopServer, resetDb, createHospital, createUser } from './helpers.js';

const DEPARTMENTS = [
  'Cardiology', 'Neurology',
  { name: 'Pharmacy', kind: 'PHARMACY' }, { name: 'Laboratory', kind: 'LABORATORY' }, { name: 'Reception', kind: 'RECEPTION' },
];
const PURPOSE = { DOCTOR: 'TREATMENT', NURSE: 'TREATMENT', PHARMACIST: 'MEDICATION_REVIEW', LAB_CHEMIST: 'LAB_WORK', RECEPTIONIST: 'REGISTRATION' };
const SECRET = { allergy: 'ALLERGY-TEXT', doctorNote: 'DOCTOR-NOTE-TEXT', careNote: 'CARE-NOTE-TEXT', drug: 'DRUG-TEXT', test: 'LABTEST-TEXT', result: 'RESULT-TEXT' };

let h, other, patient, people, tokens;

before(startServer);
after(stopServer);
beforeEach(async () => {
  await resetDb();
  h = await createHospital('HSPA01', DEPARTMENTS);
  other = await createHospital('HSPB01', DEPARTMENTS);
  const d = (name, hospital = h) => hospital.departments.find((x) => x.name === name);
  people = {
    ADMIN: await createUser({ hospital: h, role: 'ADMIN' }),
    DOCTOR: await createUser({ hospital: h, role: 'DOCTOR', department: d('Cardiology') }),
    NURSE: await createUser({ hospital: h, role: 'NURSE', department: d('Cardiology') }),
    PHARMACIST: await createUser({ hospital: h, role: 'PHARMACIST', department: d('Pharmacy') }),
    LAB_CHEMIST: await createUser({ hospital: h, role: 'LAB_CHEMIST', department: d('Laboratory') }),
    RECEPTIONIST: await createUser({ hospital: h, role: 'RECEPTIONIST', department: d('Reception') }),
  };
  tokens = {};
  for (const [role, u] of Object.entries(people)) tokens[role] = (await sessionFor(u)).accessToken;

  patient = await makePatient(h, 'Cardiology');
  await prisma.patientAssignment.createMany({
    data: ['DOCTOR', 'NURSE'].map((r) => ({ hospitalId: h.id, patientId: patient.id, userId: people[r].id, assignedById: people.ADMIN.id })),
  });
});

async function makePatient(hospital, departmentName, extra = {}) {
  const p = await prisma.patient.create({
    data: {
      hospitalId: hospital.id, departmentId: hospital.departments.find((x) => x.name === departmentName).id,
      mrn: `MRN-${Math.floor(Math.random() * 1e9)}`, name: 'Pat Example', dateOfBirth: new Date('1970-01-01T00:00:00Z'),
      sex: 'MALE', phone: '+91 555 0000', address: '1 Test Road', ...extra,
    },
  });
  const base = { hospitalId: hospital.id, patientId: p.id };
  await prisma.allergy.create({ data: { ...base, substance: SECRET.allergy, reaction: 'r', severity: 's' } });
  await prisma.vital.create({ data: { ...base, heartRate: 71, bpSystolic: 120, bpDiastolic: 80, tempC: 36.6, spo2: 98 } });
  await prisma.note.create({ data: { ...base, kind: 'DOCTOR', body: SECRET.doctorNote } });
  await prisma.note.create({ data: { ...base, kind: 'CARE', body: SECRET.careNote } });
  await prisma.prescription.create({ data: { ...base, drug: SECRET.drug, dose: '1', route: 'Oral', frequency: 'Daily' } });
  const order = await prisma.labOrder.create({ data: { ...base, test: SECRET.test } });
  await prisma.labResult.create({ data: { hospitalId: hospital.id, labOrderId: order.id, value: SECRET.result, unit: 'u', referenceRange: 'r' } });
  await prisma.labOrder.update({ where: { id: order.id }, data: { status: 'COMPLETED' } }); // the seeded order is done; tests add open ones
  return p;
}

// Calls the API as one of the people. purpose: the role's own by default, or given (null = send none).
function as(role, method, path, { body, purpose = PURPOSE[role], token = tokens[role] } = {}) {
  return api(method, path, { token, body, headers: purpose ? { 'X-Purpose': purpose } : {} });
}
const view = (role, id = patient.id, opts) => as(role, 'GET', `/patients/${id}`, opts);
const openWork = async () => {
  const rx = await prisma.prescription.findFirst({ where: { patientId: patient.id } });
  const order = await prisma.labOrder.create({ data: { hospitalId: h.id, patientId: patient.id, test: 'Open test' } });
  return { rx, order };
};
const keys = (o) => Object.keys(o).sort();
const DENIED = { status: 403, code: 'ACCESS_DENIED' };
function assertDenied(res, note = '') {
  assert.equal(res.status, DENIED.status, note);
  assert.equal(res.body.error.code, DENIED.code, note);
  assert.equal(res.body.patient, undefined);
}

// ---------- what each role sees ----------

const IDENTITY = ['dateOfBirth', 'department', 'id', 'mrn', 'name', 'sex', 'status'];
const text = (res) => JSON.stringify(res.body);

test('DOCTOR sees all clinical data', async () => {
  await openWork();
  const res = await view('DOCTOR');
  assert.equal(res.status, 200);
  assert.deepEqual(keys(res.body.patient), [...IDENTITY, 'allergies', 'labOrders', 'notes', 'prescriptions', 'vitals'].sort());
  const t = text(res);
  for (const s of [SECRET.allergy, SECRET.doctorNote, SECRET.careNote, SECRET.drug, SECRET.test, SECRET.result]) assert.ok(t.includes(s), s);
});

test('NURSE sees vitals, care notes and medications, and nothing else', async () => {
  const res = await view('NURSE');
  assert.equal(res.status, 200);
  assert.deepEqual(keys(res.body.patient), [...IDENTITY, 'medications', 'notes', 'vitals'].sort());
  const t = text(res);
  assert.ok(t.includes(SECRET.careNote) && t.includes(SECRET.drug));
  for (const s of [SECRET.doctorNote, SECRET.allergy, SECRET.test, SECRET.result]) assert.ok(!t.includes(s), `nurse saw ${s}`);
  assert.ok(res.body.patient.notes.every((n) => n.kind === 'CARE'));
  assert.deepEqual(keys(res.body.patient.medications[0]), ['dose', 'drug', 'frequency', 'id', 'route', 'status']);
});

test('PHARMACIST (with an open prescription) sees prescriptions and allergies only', async () => {
  const res = await view('PHARMACIST');
  assert.equal(res.status, 200);
  assert.deepEqual(keys(res.body.patient), [...IDENTITY, 'allergies', 'prescriptions'].sort());
  const t = text(res);
  assert.ok(t.includes(SECRET.drug) && t.includes(SECRET.allergy));
  for (const s of [SECRET.doctorNote, SECRET.careNote, SECRET.test, SECRET.result]) assert.ok(!t.includes(s), s);
  assert.equal(res.body.patient.vitals, undefined);
});

test('LAB_CHEMIST (with an open order) sees lab orders only', async () => {
  await openWork();
  const res = await view('LAB_CHEMIST');
  assert.equal(res.status, 200);
  assert.deepEqual(keys(res.body.patient), [...IDENTITY, 'labOrders'].sort());
  const t = text(res);
  assert.ok(t.includes(SECRET.test));
  for (const s of [SECRET.doctorNote, SECRET.careNote, SECRET.drug, SECRET.allergy]) assert.ok(!t.includes(s), s);
});

test('RECEPTIONIST sees name, contact and admission, and no medical data', async () => {
  const res = await view('RECEPTIONIST');
  assert.equal(res.status, 200);
  assert.deepEqual(keys(res.body.patient), [
    'address', 'admittedAt', 'department', 'dischargedAt', 'emergencyContactName', 'emergencyContactPhone', 'id', 'mrn', 'name', 'phone', 'status',
  ]);
  const t = text(res);
  for (const s of Object.values(SECRET)) assert.ok(!t.includes(s), s);
  assert.ok(!t.includes('1970-01-01'), 'no date of birth');
});

// ---------- deny by default ----------

test('no login is 401; an ADMIN is refused everywhere', async () => {
  assert.equal((await api('GET', `/patients/${patient.id}`)).status, 401);
  const adminCalls = [
    ['GET', '/patients'], ['GET', `/patients/${patient.id}`], ['POST', `/patients/${patient.id}/notes`, { body: 'x' }],
    ['POST', `/patients/${patient.id}/prescriptions`, { drug: 'a', dose: 'b', route: 'c', frequency: 'd' }],
  ];
  for (const [method, path, body] of adminCalls) {
    for (const purpose of [...Object.values(PURPOSE), null]) {
      assertDenied(await as('ADMIN', method, path, { body, purpose }), `${method} ${path} ${purpose}`);
    }
  }
  assert.deepEqual((await as('ADMIN', 'GET', '/patients/purposes')).body.purposes, []);
});

test('a missing, unknown or foreign purpose is refused for every role', async () => {
  await openWork();
  for (const role of Object.keys(PURPOSE)) {
    assertDenied(await view(role, patient.id, { purpose: null }), `${role} without purpose`);
    assertDenied(await view(role, patient.id, { purpose: 'CURIOSITY' }), `${role} unknown purpose`);
    assertDenied(await view(role, patient.id, { purpose: 'treatment' }), `${role} wrong case`);
    for (const p of Object.values(PURPOSE).filter((x) => x !== PURPOSE[role])) {
      assertDenied(await view(role, patient.id, { purpose: p }), `${role} with ${p}`);
    }
  }
});

test('a patient of another hospital and a patient that does not exist give the same refusal', async () => {
  const foreign = await makePatient(other, 'Cardiology');
  const a = await view('DOCTOR', foreign.id);
  const b = await view('DOCTOR', crypto.randomUUID());
  assertDenied(a);
  assertDenied(b);
  assert.deepEqual(a.body, b.body);
  for (const role of Object.keys(PURPOSE)) assertDenied(await view(role, foreign.id), role);
  assertDenied(await as('DOCTOR', 'POST', `/patients/${foreign.id}/notes`, { body: { body: 'x' } }));
  assert.equal(await prisma.note.count({ where: { patientId: foreign.id, body: 'x' } }), 0);
});

test('a doctor or nurse needs an active assignment', async () => {
  const unassigned = await makePatient(h, 'Cardiology');
  assertDenied(await view('DOCTOR', unassigned.id));
  assertDenied(await view('NURSE', unassigned.id));
  await prisma.patientAssignment.updateMany({ data: { endedAt: new Date() } });
  assertDenied(await view('DOCTOR'));
  assertDenied(await view('NURSE'));
});

test('an assignment does not help across departments', async () => {
  const neuro = await makePatient(h, 'Neurology');
  await prisma.patientAssignment.create({ data: { hospitalId: h.id, patientId: neuro.id, userId: people.DOCTOR.id, assignedById: people.ADMIN.id } });
  assertDenied(await view('DOCTOR', neuro.id), 'Cardiology doctor, Neurology patient, even with an assignment row');
  assertDenied(await as('DOCTOR', 'POST', `/patients/${neuro.id}/notes`, { body: { body: 'x' } }));
});

test('staff whose own department is the wrong kind, or missing, are refused', async () => {
  await openWork();
  const cardiology = h.departments.find((d) => d.name === 'Cardiology');
  for (const role of ['PHARMACIST', 'LAB_CHEMIST', 'RECEPTIONIST']) {
    await prisma.user.update({ where: { id: people[role].id }, data: { departmentId: cardiology.id } });
    assertDenied(await view(role), `${role} in a clinical department`);
  }
  for (const role of ['DOCTOR', 'NURSE']) {
    await prisma.user.update({ where: { id: people[role].id }, data: { departmentId: h.departments.find((d) => d.name === 'Pharmacy').id } });
    assertDenied(await view(role), `${role} in the pharmacy`);
    await prisma.user.update({ where: { id: people[role].id }, data: { departmentId: null } });
    assertDenied(await view(role), `${role} without department`);
  }
});

test('pharmacist and lab chemist need open work; it ends when the work is done', async () => {
  // the seeded order is completed, so the lab chemist has nothing open yet
  assertDenied(await view('LAB_CHEMIST'));
  const { rx, order } = await openWork();
  assert.equal((await view('LAB_CHEMIST')).status, 200);

  const done = await as('PHARMACIST', 'POST', `/patients/${patient.id}/prescriptions/${rx.id}/dispense`);
  assert.equal(done.status, 204);
  assert.equal((await prisma.prescription.findUnique({ where: { id: rx.id } })).status, 'DISPENSED');
  assertDenied(await view('PHARMACIST'), 'no pending prescription left');

  const res = await as('LAB_CHEMIST', 'POST', `/patients/${patient.id}/lab-orders/${order.id}/results`, { body: { value: '5', unit: 'mg', referenceRange: '1-9' } });
  assert.equal(res.status, 201);
  assert.equal((await prisma.labOrder.findUnique({ where: { id: order.id } })).status, 'COMPLETED');
  assertDenied(await view('LAB_CHEMIST'), 'no open order left');
});

test('a discharged patient is closed to everyone', async () => {
  await openWork();
  await prisma.patient.update({ where: { id: patient.id }, data: { status: 'DISCHARGED', dischargedAt: new Date() } });
  for (const role of Object.keys(PURPOSE)) assertDenied(await view(role), role);
});

test('every refusal looks the same, whatever the reason', async () => {
  const foreign = await makePatient(other, 'Cardiology');
  const bodies = [
    await view('DOCTOR', foreign.id), await view('DOCTOR', patient.id, { purpose: null }), await view('ADMIN'),
    await view('PHARMACIST', patient.id, { purpose: 'TREATMENT' }), await as('NURSE', 'POST', `/patients/${patient.id}/prescriptions`, { body: {} }),
  ].map((r) => JSON.stringify(r.body));
  assert.equal(new Set(bodies).size, 1);
});

// ---------- writes ----------

test('DOCTOR adds notes, prescriptions and lab orders', async () => {
  const n = await as('DOCTOR', 'POST', `/patients/${patient.id}/notes`, { body: { body: '  Review tomorrow ' } });
  assert.equal(n.status, 201);
  const note = await prisma.note.findUnique({ where: { id: n.body.note.id } });
  assert.equal(note.kind, 'DOCTOR');
  assert.equal(note.body, 'Review tomorrow');
  assert.equal(note.authorId, people.DOCTOR.id);
  assert.equal(note.hospitalId, h.id);

  const rx = await as('DOCTOR', 'POST', `/patients/${patient.id}/prescriptions`, { body: { drug: 'Aspirin', dose: '75 mg', route: 'Oral', frequency: 'Daily' } });
  assert.equal(rx.status, 201);
  assert.equal(rx.body.prescription.status, 'PENDING');
  const lab = await as('DOCTOR', 'POST', `/patients/${patient.id}/lab-orders`, { body: { test: 'INR' } });
  assert.equal(lab.status, 201);
  assert.equal(lab.body.labOrder.status, 'ORDERED');
  assert.equal((await prisma.labOrder.findUnique({ where: { id: lab.body.labOrder.id } })).orderedById, people.DOCTOR.id);
});

test('NURSE adds vitals and care notes', async () => {
  const v = await as('NURSE', 'POST', `/patients/${patient.id}/vitals`, { body: { heartRate: 80, bpSystolic: 121, bpDiastolic: 79, tempC: 37.2, spo2: 97 } });
  assert.equal(v.status, 201);
  const n = await as('NURSE', 'POST', `/patients/${patient.id}/notes`, { body: { body: 'Slept well' } });
  assert.equal(n.status, 201);
  assert.equal((await prisma.note.findUnique({ where: { id: n.body.note.id } })).kind, 'CARE');
  assert.equal((await prisma.vital.count({ where: { patientId: patient.id, recordedById: people.NURSE.id } })), 1);
});

test('every role can do only its own actions', async () => {
  await openWork();
  const { rx, order } = await openWork();
  const P = `/patients/${patient.id}`;
  const calls = {
    note: ['POST', `${P}/notes`, { body: 'x' }],
    vital: ['POST', `${P}/vitals`, { heartRate: 80, bpSystolic: 120, bpDiastolic: 80, tempC: 37, spo2: 97 }],
    prescription: ['POST', `${P}/prescriptions`, { drug: 'a', dose: 'b', route: 'c', frequency: 'd' }],
    labOrder: ['POST', `${P}/lab-orders`, { test: 't' }],
    result: ['POST', `${P}/lab-orders/${order.id}/results`, { value: '1', unit: 'u', referenceRange: 'r' }],
    dispense: ['POST', `${P}/prescriptions/${rx.id}/dispense`],
  };
  const allowed = {
    DOCTOR: ['note', 'prescription', 'labOrder'], NURSE: ['vital', 'note'], PHARMACIST: ['dispense'], LAB_CHEMIST: ['result'], RECEPTIONIST: [],
  };
  for (const [role, ok] of Object.entries(allowed)) {
    for (const [name, [method, path, body]] of Object.entries(calls)) {
      if (ok.includes(name)) continue; // the allowed ones are covered by their own tests
      assertDenied(await as(role, method, path, { body }), `${role} must not ${name}`);
    }
  }
  assert.equal(await prisma.prescription.count({ where: { drug: 'a' } }), 0);
  assert.equal(await prisma.labOrder.count({ where: { test: 't' } }), 0);
});

test('a refused person learns nothing from validation: no access gives 403, not 400', async () => {
  assertDenied(await as('NURSE', 'POST', `/patients/${patient.id}/prescriptions`, { body: { nonsense: true } }));
  assertDenied(await as('RECEPTIONIST', 'POST', `/patients/${patient.id}/notes`, { body: {} }));
});

test('bad input is refused after access is granted', async () => {
  const bads = [
    ['DOCTOR', 'notes', { body: '' }], ['DOCTOR', 'notes', { body: 'x'.repeat(2001) }], ['DOCTOR', 'notes', {}],
    ['DOCTOR', 'prescriptions', { drug: 'a' }], ['DOCTOR', 'lab-orders', { test: '' }],
    ['NURSE', 'vitals', { heartRate: 5000, bpSystolic: 120, bpDiastolic: 80, tempC: 37, spo2: 97 }],
    ['NURSE', 'vitals', { heartRate: '80', bpSystolic: 120, bpDiastolic: 80, tempC: 37, spo2: 97 }],
    ['NURSE', 'vitals', { heartRate: 80, bpSystolic: 120, bpDiastolic: 80, tempC: 37, spo2: 101 }],
  ];
  for (const [role, route, body] of bads) {
    assert.equal((await as(role, 'POST', `/patients/${patient.id}/${route}`, { body })).status, 400, `${role} ${route}`);
  }
  assert.equal((await api('GET', '/patients/not-a-uuid', { token: tokens.DOCTOR, headers: { 'X-Purpose': 'TREATMENT' } })).status, 400);
});

test('a hospital or author sent in the body is ignored', async () => {
  const res = await as('DOCTOR', 'POST', `/patients/${patient.id}/notes`, { body: { body: 'hi', hospitalId: other.id, authorId: people.ADMIN.id, kind: 'CARE' } });
  const note = await prisma.note.findUnique({ where: { id: res.body.note.id } });
  assert.equal(note.hospitalId, h.id);
  assert.equal(note.authorId, people.DOCTOR.id);
  assert.equal(note.kind, 'DOCTOR');
});

test('dispensing: only a pending prescription of this patient; parallel requests have one winner', async () => {
  const { rx } = await openWork();
  const second = await prisma.prescription.create({ data: { hospitalId: h.id, patientId: patient.id, drug: 'Two', dose: '1', route: 'Oral', frequency: 'Daily' } });
  const path = (id) => `/patients/${patient.id}/prescriptions/${id}/dispense`;
  const results = await Promise.all([1, 2, 3, 4].map(() => as('PHARMACIST', 'POST', path(rx.id))));
  assert.equal(results.filter((r) => r.status === 204).length, 1);
  assert.ok(results.filter((r) => r.status !== 204).every((r) => r.status === 409));
  assert.equal((await as('PHARMACIST', 'POST', path(crypto.randomUUID()))).status, 404);
  // a prescription of another patient is not found under this patient
  const otherPatient = await makePatient(h, 'Cardiology');
  const foreignRx = await prisma.prescription.findFirst({ where: { patientId: otherPatient.id } });
  assert.equal((await as('PHARMACIST', 'POST', path(foreignRx.id))).status, 404);
  assert.equal((await prisma.prescription.findUnique({ where: { id: foreignRx.id } })).status, 'PENDING');
  assert.equal((await prisma.prescription.findUnique({ where: { id: second.id } })).status, 'PENDING');
});

test('a lab result completes the order; parallel results have one winner', async () => {
  const { order } = await openWork();
  const second = await prisma.labOrder.create({ data: { hospitalId: h.id, patientId: patient.id, test: 'Second' } });
  const path = `/patients/${patient.id}/lab-orders/${order.id}/results`;
  const body = { value: '7', unit: 'mg/dL', referenceRange: '1-9' };
  const results = await Promise.all([1, 2, 3, 4].map(() => as('LAB_CHEMIST', 'POST', path, { body })));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(await prisma.labResult.count({ where: { labOrderId: order.id } }), 1);
  assert.equal((await prisma.labOrder.findUnique({ where: { id: order.id } })).status, 'COMPLETED');
  assert.equal((await as('LAB_CHEMIST', 'POST', path, { body })).status, 409);
  assert.equal((await as('LAB_CHEMIST', 'POST', `/patients/${patient.id}/lab-orders/${crypto.randomUUID()}/results`, { body })).status, 404);
  assert.equal((await prisma.labOrder.findUnique({ where: { id: second.id } })).status, 'ORDERED');
});

// ---------- lists ----------

test('each role lists only the patients it may open', async () => {
  const unassigned = await makePatient(h, 'Cardiology');
  const neuro = await makePatient(h, 'Neurology');
  const foreign = await makePatient(other, 'Cardiology');
  const discharged = await makePatient(h, 'Cardiology', { status: 'DISCHARGED' });
  await prisma.patientAssignment.create({ data: { hospitalId: h.id, patientId: discharged.id, userId: people.DOCTOR.id, assignedById: people.ADMIN.id } });
  const ids = async (role) => (await as(role, 'GET', '/patients')).body.patients.map((p) => p.id).sort();

  assert.deepEqual(await ids('DOCTOR'), [patient.id]);
  assert.deepEqual(await ids('NURSE'), [patient.id]);
  // all four seeded patients have a pending prescription; only admitted patients of this hospital count
  assert.deepEqual(await ids('PHARMACIST'), [patient.id, unassigned.id, neuro.id].sort());
  assert.deepEqual(await ids('LAB_CHEMIST'), []);
  assert.deepEqual(await ids('RECEPTIONIST'), [patient.id, unassigned.id, neuro.id].sort());
  assert.ok(!(await ids('RECEPTIONIST')).includes(foreign.id));
  const first = (await as('DOCTOR', 'GET', '/patients')).body.patients[0];
  assert.deepEqual(keys(first), ['department', 'id', 'mrn', 'name']);
  assertDenied(await as('DOCTOR', 'GET', '/patients', { purpose: null }));
});

test('a doctor without a department lists nothing', async () => {
  await prisma.user.update({ where: { id: people.DOCTOR.id }, data: { departmentId: null } });
  assertDenied(await as('DOCTOR', 'GET', '/patients'));
});

test('the purposes each role may choose', async () => {
  for (const role of Object.keys(PURPOSE)) {
    assert.deepEqual((await as(role, 'GET', '/patients/purposes')).body.purposes, [PURPOSE[role]]);
  }
  assert.equal((await api('GET', '/patients/purposes')).status, 401);
});

test('the admin patient routes still hide clinical data', async () => {
  const res = await api('GET', `/admin/patients/${patient.id}`, { token: tokens.ADMIN });
  for (const s of Object.values(SECRET)) assert.ok(!JSON.stringify(res.body).includes(s), s);
});
