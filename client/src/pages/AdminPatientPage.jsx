import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { authRequest } from '../api/client.js';
import AppLayout from '../components/AppLayout.jsx';
import { ErrorMessage, SuccessMessage } from '../components/Message.jsx';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import Card from '../components/ui/Card.jsx';
import Loader from '../components/ui/Loader.jsx';
import Select from '../components/ui/Select.jsx';
import Table from '../components/ui/Table.jsx';

const label = (role) => role.replace('_', ' ');

export default function AdminPatientPage() {
  const { id } = useParams();
  const [patient, setPatient] = useState(null); // null = still loading
  const [assignable, setAssignable] = useState([]);
  const [userId, setUserId] = useState('');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(''); // what is running: 'assign', 'discharge' or an assignment id

  const load = useCallback(async () => {
    const [p, s] = await Promise.all([authRequest(`/admin/patients/${id}`), authRequest(`/admin/patients/${id}/assignable-staff`)]);
    setPatient(p.patient);
    setAssignable(s.staff);
    setUserId('');
  }, [id]);

  useEffect(() => {
    load().catch(setError);
  }, [load]);

  // Runs one change, then reloads so the page always shows what the server has.
  async function run(what, request, doneText) {
    setBusy(what);
    setError(null);
    setNotice('');
    try {
      await request();
      await load();
      setNotice(doneText);
    } catch (err) {
      setError(err);
    } finally {
      setBusy('');
    }
  }

  const assign = () =>
    run('assign', () => authRequest(`/admin/patients/${id}/assignments`, { method: 'POST', body: { userId } }), 'Staff member assigned.');
  const unassign = (a) =>
    run(a.id, () => authRequest(`/admin/patients/${id}/assignments/${a.id}`, { method: 'DELETE' }), `${a.user.name} was removed.`);
  const discharge = () =>
    run('discharge', () => authRequest(`/admin/patients/${id}/discharge`, { method: 'POST' }), 'Patient discharged. All assignments ended.');

  const admitted = patient?.status === 'ADMITTED';

  return (
    <AppLayout title={patient?.name ?? 'Patient'} description="Demographics and assigned staff. Clinical records are not shown to administrators." back>
      <ErrorMessage error={error} />
      <SuccessMessage>{notice}</SuccessMessage>
      {patient === null && !error && <Loader text="Loading patient..." />}

      {patient && (
        <>
          <Card className="card-full" title="Demographics" headingLevel={2}>
            <dl className="details">
              <div><dt>Record no.</dt><dd>{patient.mrn}</dd></div>
              <div><dt>Date of birth</dt><dd>{patient.dateOfBirth}</dd></div>
              <div><dt>Sex</dt><dd>{patient.sex.charAt(0) + patient.sex.slice(1).toLowerCase()}</dd></div>
              <div><dt>Phone</dt><dd>{patient.phone}</dd></div>
              <div><dt>Address</dt><dd>{patient.address ?? '-'}</dd></div>
              <div><dt>Emergency contact</dt><dd>{patient.emergencyContactName ?? '-'} {patient.emergencyContactPhone ?? ''}</dd></div>
              <div><dt>Department</dt><dd>{patient.department.name}</dd></div>
              <div>
                <dt>Status</dt>
                <dd><Badge tone={admitted ? 'success' : 'neutral'}>{admitted ? 'Admitted' : 'Discharged'}</Badge></dd>
              </div>
            </dl>
            {admitted && (
              <div className="row" style={{ marginTop: 'var(--space-4)' }}>
                <Button variant="danger" busy={busy === 'discharge'} busyText="Discharging..." disabled={Boolean(busy)} onClick={discharge}>
                  Discharge patient
                </Button>
              </div>
            )}
          </Card>

          <Card className="card-full" title="Assigned staff" headingLevel={2}>
            {patient.assignments.length === 0 ? (
              <p className="empty">No staff assigned.</p>
            ) : (
              <Table caption="Assigned staff">
                <thead><tr><th>Name</th><th>Role</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {patient.assignments.map((a) => (
                    <tr key={a.id}>
                      <td data-label="Name">{a.user.name}</td>
                      <td data-label="Role">{label(a.user.role)}</td>
                      <td data-label="Actions">
                        <Button variant="danger" busy={busy === a.id} busyText="Removing..." disabled={Boolean(busy)} onClick={() => unassign(a)}>
                          Remove
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}

            {admitted && (
              <div className="row" style={{ marginTop: 'var(--space-4)' }}>
                <Select label={`Doctors and nurses of ${patient.department.name}`} value={userId} onChange={(e) => setUserId(e.target.value)}>
                  <option value="">{assignable.length ? 'Select staff member' : 'No one available'}</option>
                  {assignable.map((s) => <option key={s.id} value={s.id}>{s.name} ({label(s.role)})</option>)}
                </Select>
                <Button busy={busy === 'assign'} busyText="Assigning..." disabled={!userId || Boolean(busy)} onClick={assign}>
                  Assign
                </Button>
              </div>
            )}
          </Card>
        </>
      )}
    </AppLayout>
  );
}
