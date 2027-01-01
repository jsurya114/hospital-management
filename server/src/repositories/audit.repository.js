import { prisma } from '../config/prisma.js';
import { computeEntryHash, GENESIS_HASH } from '../utils/auditHash.js';

// Adds one entry to the hospital's chain. The advisory lock makes "read the last hash, then insert" one step
// per hospital, so parallel requests line up one after another and the chain never forks. Other hospitals are not blocked.
export function appendEntry(fields) {
  const { hospitalId } = fields;
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`audit:${hospitalId}`}))`;
      const last = await tx.auditLog.findFirst({ where: { hospitalId }, orderBy: { seq: 'desc' }, select: { seq: true, hash: true } });
      const entry = { ...fields, seq: (last?.seq ?? 0) + 1, prevHash: last?.hash ?? GENESIS_HASH, createdAt: new Date() };
      entry.hash = computeEntryHash(entry);
      await tx.auditLog.create({ data: entry });
    },
    { maxWait: 10_000, timeout: 10_000 },
  );
}

const USER = { select: { name: true, email: true } };

// Newest first. `beforeSeq` continues after the last row of the previous page.
export async function listEntries({ hospitalId, limit, beforeSeq, result }) {
  const rows = await prisma.auditLog.findMany({
    where: { hospitalId, ...(beforeSeq ? { seq: { lt: beforeSeq } } : {}), ...(result ? { result } : {}) },
    orderBy: { seq: 'desc' },
    take: limit,
    select: {
      seq: true, createdAt: true, userRole: true, patientId: true, action: true, purpose: true, result: true, reason: true,
      ipAddress: true, user: USER,
    },
  });
  // Show the patient's record number and name (admins may see demographics). A refused id from another hospital stays a bare id.
  const ids = [...new Set(rows.map((r) => r.patientId).filter(Boolean))];
  const patients = ids.length
    ? await prisma.patient.findMany({ where: { id: { in: ids }, hospitalId }, select: { id: true, mrn: true, name: true } })
    : [];
  const byId = new Map(patients.map((p) => [p.id, p]));
  return rows.map((r) => ({ ...r, patient: byId.get(r.patientId) ?? null }));
}

// Walks the whole chain of one hospital in order and recomputes every link.
// Returns { valid: true, entries } or { valid: false, entries, brokenAtSeq, problem }.
export async function verifyChain(hospitalId) {
  let expectedSeq = 1;
  let prevHash = GENESIS_HASH;
  for (;;) {
    const batch = await prisma.auditLog.findMany({ where: { hospitalId, seq: { gte: expectedSeq } }, orderBy: { seq: 'asc' }, take: 500 });
    if (batch.length === 0) return { valid: true, entries: expectedSeq - 1 };
    for (const row of batch) {
      const fail = (problem) => ({ valid: false, entries: expectedSeq - 1, brokenAtSeq: expectedSeq, problem });
      if (row.seq !== expectedSeq) return fail('MISSING_ENTRY');
      if (row.prevHash !== prevHash) return fail('BROKEN_LINK');
      if (computeEntryHash(row) !== row.hash) return fail('ENTRY_CHANGED');
      prevHash = row.hash;
      expectedSeq++;
    }
  }
}
