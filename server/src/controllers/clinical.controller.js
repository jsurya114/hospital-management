import * as service from '../services/clinical.service.js';
import { POLICY } from '../config/access.js';

// Each handler runs after the access guard. `next(err)` sends every error to the shared error handler.
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    next(err);
  }
};

export const purposes = handle(async (req, res) => {
  res.json({ purposes: POLICY[req.user.role]?.purposes ?? [] });
});

export const list = handle(async (req, res) => res.json({ patients: await service.patientsFor(req.user) }));
export const show = handle(async (req, res) => res.json({ patient: await service.recordFor(req.user, req.params.id) }));
export const note = handle(async (req, res) => res.status(201).json({ note: await service.addNote(req.user, req.params.id, req.body) }));
export const vital = handle(async (req, res) => res.status(201).json({ vital: await service.addVital(req.user, req.params.id, req.body) }));
export const prescription = handle(async (req, res) =>
  res.status(201).json({ prescription: await service.addPrescription(req.user, req.params.id, req.body) }));
export const labOrder = handle(async (req, res) =>
  res.status(201).json({ labOrder: await service.addLabOrder(req.user, req.params.id, req.body) }));
export const dispense = handle(async (req, res) => {
  await service.dispense(req.user, req.params.id, req.params.prescriptionId);
  res.status(204).end();
});
export const labResult = handle(async (req, res) =>
  res.status(201).json({ result: await service.addResult(req.user, req.params.id, req.params.orderId, req.body) }));
