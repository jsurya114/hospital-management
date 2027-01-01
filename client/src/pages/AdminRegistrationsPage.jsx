import { useEffect, useState } from 'react';
import { authRequest } from '../api/client.js';
import AppLayout from '../components/AppLayout.jsx';
import { ErrorMessage, SuccessMessage } from '../components/Message.jsx';
import Button from '../components/ui/Button.jsx';
import Card from '../components/ui/Card.jsx';
import Loader from '../components/ui/Loader.jsx';
import Select from '../components/ui/Select.jsx';
import Table from '../components/ui/Table.jsx';

// The admin may assign any of these. ADMIN is not offered (and the backend refuses it anyway).
const ROLES = ['DOCTOR', 'NURSE', 'PHARMACIST', 'LAB_CHEMIST', 'RECEPTIONIST'];

// Each role belongs to one kind of department (the server checks this too).
const KIND_FOR_ROLE = { DOCTOR: 'CLINICAL', NURSE: 'CLINICAL', PHARMACIST: 'PHARMACY', LAB_CHEMIST: 'LABORATORY', RECEPTIONIST: 'RECEPTION' };

const label = (role) => role.replace('_', ' ');

// One pending person. The role starts as what they requested, but the admin can change it.
function RegistrationRow({ registration, departments, busy, onApprove, onReject }) {
  const [role, setRole] = useState(registration.requestedRole);
  const [departmentId, setDepartmentId] = useState('');

  return (
    <tr>
      <td data-label="Name">{registration.name}</td>
      <td data-label="Email" className="wrap">{registration.email}</td>
      <td data-label="Role">
        <Select label={`Role for ${registration.name}`} hideLabel value={role} onChange={(e) => { setRole(e.target.value); setDepartmentId(''); }}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {label(r)}{r === registration.requestedRole ? ' (requested)' : ''}
            </option>
          ))}
        </Select>
      </td>
      <td data-label="Department">
        <Select label={`Department for ${registration.name}`} hideLabel value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
          <option value="">Select department</option>
          {departments.filter((d) => d.kind === KIND_FOR_ROLE[role]).map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </Select>
      </td>
      <td data-label="Actions">
        <div className="actions">
          <Button busy={busy} busyText="Working..." disabled={!departmentId} onClick={() => onApprove(registration, role, departmentId)}>
            Approve
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => onReject(registration)}>Reject</Button>
        </div>
      </td>
    </tr>
  );
}

export default function AdminRegistrationsPage() {
  const [registrations, setRegistrations] = useState(null); // null = still loading
  const [departments, setDepartments] = useState([]);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');

  useEffect(() => {
    let ignore = false;
    Promise.all([authRequest('/admin/registrations'), authRequest('/admin/departments')])
      .then(([regs, depts]) => {
        if (ignore) return;
        setRegistrations(regs.registrations);
        setDepartments(depts.departments);
      })
      .catch((err) => !ignore && setError(err));
    return () => {
      ignore = true;
    };
  }, []);

  async function review(person, action, body, doneText) {
    setBusyId(person.id);
    setError(null);
    setNotice('');
    try {
      await authRequest(`/admin/registrations/${person.id}/${action}`, { method: 'POST', body });
      setRegistrations((list) => list.filter((r) => r.id !== person.id));
      setNotice(`${person.name} ${doneText}.`);
    } catch (err) {
      setError(err);
    } finally {
      setBusyId('');
    }
  }

  const approve = (person, role, departmentId) => review(person, 'approve', { role, departmentId }, 'was approved');
  const reject = (person) => review(person, 'reject', undefined, 'was rejected');

  return (
    <AppLayout
      title="Pending registrations"
      description="The role is what the person asked for. Confirm or change it, and choose a department, before approving."
      back
    >
      <ErrorMessage error={error} />
      <SuccessMessage>{notice}</SuccessMessage>
      {registrations === null && !error && <Loader text="Loading registrations..." />}
      {registrations?.length === 0 && (
        <Card className="card-full"><p className="empty">No pending registrations.</p></Card>
      )}
      {registrations?.length > 0 && (
        <Card className="card-full">
          <Table caption="Pending registrations">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>Department</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {registrations.map((r) => (
                <RegistrationRow
                  key={r.id}
                  registration={r}
                  departments={departments}
                  busy={busyId === r.id}
                  onApprove={approve}
                  onReject={reject}
                />
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </AppLayout>
  );
}
