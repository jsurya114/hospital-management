import {
  registerPatient, getPatients, getPatient, getAssignableStaff, assignToPatient, removeAssignment, discharge,
} from '../services/patient.service.js';

export async function createPatient(req, res, next) {
  try {
    res.status(201).json({ patient: await registerPatient({ admin: req.user, ip: req.ip, data: req.body }) });
  } catch (err) {
    next(err);
  }
}

export async function listPatients(req, res, next) {
  try {
    res.json({ patients: await getPatients(req.user) });
  } catch (err) {
    next(err);
  }
}

export async function showPatient(req, res, next) {
  try {
    res.json({ patient: await getPatient({ admin: req.user, patientId: req.params.id }) });
  } catch (err) {
    next(err);
  }
}

export async function listAssignable(req, res, next) {
  try {
    res.json({ staff: await getAssignableStaff({ admin: req.user, patientId: req.params.id }) });
  } catch (err) {
    next(err);
  }
}

export async function assign(req, res, next) {
  try {
    const assignment = await assignToPatient({ admin: req.user, ip: req.ip, patientId: req.params.id, userId: req.body.userId });
    res.status(201).json({ assignment });
  } catch (err) {
    next(err);
  }
}

export async function unassign(req, res, next) {
  try {
    await removeAssignment({ admin: req.user, ip: req.ip, patientId: req.params.id, assignmentId: req.params.assignmentId });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function dischargePatient(req, res, next) {
  try {
    await discharge({ admin: req.user, ip: req.ip, patientId: req.params.id });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
