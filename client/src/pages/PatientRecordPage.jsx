import { useCallback, useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { authRequest } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import AppLayout from '../components/AppLayout.jsx';
import { ErrorMessage, SuccessMessage } from '../components/Message.jsx';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import Card from '../components/ui/Card.jsx';
import Input from '../components/ui/Input.jsx';
import Loader from '../components/ui/Loader.jsx';
import { usePurpose } from './usePurpose.js';

const date = (d) => new Date(d).toLocaleString();

// A small form that posts to one endpoint. `fields` are { name, label, type, ... }.
function AddForm({ title, fields, submitText, onSubmit }) {
  const blank = Object.fromEntries(fields.map((f) => [f.name, '']));
  const [values, setValues] = useState(blank);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const body = Object.fromEntries(fields.map((f) => [f.name, f.type === 'number' ? Number(values[f.name]) : values[f.name]]));
    const ok = await onSubmit(body);
    if (ok) setValues(blank);
    setBusy(false);
  }

  return (
    <form onSubmit={submit}>
      <h3>{title}</h3>
      {fields.map((f) => (
        <Input
          key={f.name} label={f.label} type={f.type ?? 'text'} step={f.step} value={values[f.name]} required
          onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
        />
      ))}
      <Button type="submit" busy={busy} busyText="Saving...">{submitText}</Button>
    </form>
  );
}

const F = (name, label, type) => ({ name, label, type });
const VITAL_FIELDS = [
  F('heartRate', 'Heart rate (bpm)', 'number'), F('bpSystolic', 'Blood pressure, top number', 'number'),
  F('bpDiastolic', 'Blood pressure, bottom number', 'number'), { ...F('tempC', 'Temperature (°C)', 'number'), step: '0.1' },
  F('spo2', 'Oxygen saturation (%)', 'number'),
];

export default function PatientRecordPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const role = user.role;
  const fromList = useLocation().state?.purpose;
  const { purpose: defaultPurpose, error: purposeError } = usePurpose();
  const purpose = fromList ?? defaultPurpose;

  const [patient, setPatient] = useState(null); // null = still loading
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [closed, setClosed] = useState(false); // the server has closed access to this patient

  const load = useCallback(async () => {
    if (!purpose) return;
    setPatient((await authRequest(`/patients/${id}`, { purpose })).patient);
  }, [id, purpose]);

  // A refusal is shown as "no access", not as an error box: it is the normal end when the last open item is done.
  const fail = useCallback((err) => (err.code === 'ACCESS_DENIED' ? setClosed(true) : setError(err)), []);

  useEffect(() => {
    load().catch(fail);
  }, [load, fail]);

  // Sends one change, then reloads. Returns true when it worked.
  async function send(path, body, doneText) {
    setError(null);
    setNotice('');
    try {
      await authRequest(`/patients/${id}${path}`, { method: 'POST', body, purpose });
      setNotice(doneText);
    } catch (err) {
      fail(err);
      return false;
    }
    await load().catch(fail);
    return true;
  }

  return (
    <AppLayout title={patient?.name ?? 'Patient'} description={purpose ? `Purpose: ${purpose.replace('_', ' ').toLowerCase()}` : undefined} back>
      <ErrorMessage error={purposeError ?? error} />
      <SuccessMessage>{notice}</SuccessMessage>
      {patient === null && !error && <Loader text="Loading patient..." />}
      {closed && <Card className="card-full"><p className="empty">You no longer have access to this patient.</p></Card>}

      {patient && !closed && (
        <>
          <Card className="card-full" title="Patient" headingLevel={2}>
            <dl className="details">
              <div><dt>Record no.</dt><dd>{patient.mrn}</dd></div>
              {patient.dateOfBirth && <div><dt>Date of birth</dt><dd>{patient.dateOfBirth}</dd></div>}
              {patient.sex && <div><dt>Sex</dt><dd>{patient.sex.toLowerCase()}</dd></div>}
              {patient.phone && <div><dt>Phone</dt><dd>{patient.phone}</dd></div>}
              {patient.address && <div><dt>Address</dt><dd>{patient.address}</dd></div>}
              {patient.emergencyContactName && <div><dt>Emergency contact</dt><dd>{patient.emergencyContactName} {patient.emergencyContactPhone}</dd></div>}
              <div><dt>Department</dt><dd>{patient.department.name}</dd></div>
              <div><dt>Status</dt><dd><Badge tone="success">Admitted</Badge></dd></div>
            </dl>
          </Card>

          {patient.allergies && (
            <Card className="card-full" title="Allergies" headingLevel={2}>
              {patient.allergies.length === 0 ? <p className="empty">None recorded.</p> : (
                <ul>{patient.allergies.map((a) => <li key={a.id}>{a.substance}: {a.reaction} ({a.severity})</li>)}</ul>
              )}
            </Card>
          )}

          {patient.vitals && (
            <Card className="card-full" title="Vitals" headingLevel={2}>
              {patient.vitals.length === 0 ? <p className="empty">No vitals yet.</p> : (
                <ul>
                  {patient.vitals.map((v) => (
                    <li key={v.id}>{date(v.recordedAt)}: pulse {v.heartRate}, BP {v.bpSystolic}/{v.bpDiastolic}, {v.tempC} °C, SpO2 {v.spo2}%</li>
                  ))}
                </ul>
              )}
              {role === 'NURSE' && <AddForm title="Add vitals" fields={VITAL_FIELDS} submitText="Save vitals" onSubmit={(b) => send('/vitals', b, 'Vitals saved.')} />}
            </Card>
          )}

          {patient.notes && (
            <Card className="card-full" title={role === 'NURSE' ? 'Care notes' : 'Notes'} headingLevel={2}>
              {patient.notes.length === 0 ? <p className="empty">No notes yet.</p> : (
                <ul>{patient.notes.map((n) => <li key={n.id}>{date(n.createdAt)} ({n.kind === 'CARE' ? 'care' : 'doctor'}): {n.body}</li>)}</ul>
              )}
              {(role === 'DOCTOR' || role === 'NURSE') && (
                <AddForm title="Add a note" fields={[F('body', 'Note')]} submitText="Save note" onSubmit={(b) => send('/notes', b, 'Note saved.')} />
              )}
            </Card>
          )}

          {(patient.prescriptions || patient.medications) && (
            <Card className="card-full" title={role === 'NURSE' ? 'Medications' : 'Prescriptions'} headingLevel={2}>
              {(patient.prescriptions ?? patient.medications).length === 0 ? <p className="empty">None.</p> : (
                <ul>
                  {(patient.prescriptions ?? patient.medications).map((p) => (
                    <li key={p.id}>
                      {p.drug} {p.dose}, {p.route}, {p.frequency} <Badge tone={p.status === 'PENDING' ? 'warning' : 'neutral'}>{p.status.toLowerCase()}</Badge>
                      {role === 'PHARMACIST' && p.status === 'PENDING' && (
                        <> <Button variant="secondary" onClick={() => send(`/prescriptions/${p.id}/dispense`, undefined, 'Marked as dispensed.')}>Mark dispensed</Button></>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {role === 'DOCTOR' && (
                <AddForm
                  title="Add a prescription" submitText="Save prescription"
                  fields={[F('drug', 'Drug'), F('dose', 'Dose'), F('route', 'Route'), F('frequency', 'Frequency')]}
                  onSubmit={(b) => send('/prescriptions', b, 'Prescription saved.')}
                />
              )}
            </Card>
          )}

          {patient.labOrders && (
            <Card className="card-full" title="Lab orders" headingLevel={2}>
              {patient.labOrders.length === 0 ? <p className="empty">No lab orders.</p> : patient.labOrders.map((o) => (
                <div key={o.id}>
                  <p>
                    <strong>{o.test}</strong> <Badge tone={o.status === 'ORDERED' ? 'warning' : 'success'}>{o.status.toLowerCase()}</Badge>
                  </p>
                  {o.results.map((r) => <p key={r.id}>Result: {r.value} {r.unit} (reference {r.referenceRange})</p>)}
                  {role === 'LAB_CHEMIST' && o.status === 'ORDERED' && (
                    <AddForm
                      title={`Result for ${o.test}`} submitText="Save result"
                      fields={[F('value', 'Value'), F('unit', 'Unit'), F('referenceRange', 'Reference range')]}
                      onSubmit={(b) => send(`/lab-orders/${o.id}/results`, b, 'Result saved.')}
                    />
                  )}
                </div>
              ))}
              {role === 'DOCTOR' && <AddForm title="Order a lab test" fields={[F('test', 'Test')]} submitText="Order test" onSubmit={(b) => send('/lab-orders', b, 'Lab test ordered.')} />}
            </Card>
          )}
        </>
      )}
    </AppLayout>
  );
}
