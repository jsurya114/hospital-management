import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { authRequest } from '../api/client.js';
import Layout from '../components/Layout.jsx';
import { ErrorMessage } from '../components/Message.jsx';

// The admin may assign any of these. ADMIN is not offered (and the backend refuses it anyway).
const ROLES = ['DOCTOR', 'NURSE', 'PHARMACIST', 'LAB_CHEMIST', 'RECEPTIONIST'];

const label = (role) => role.replace('_', ' ');

// One pending person. The role starts as what they requested, but the admin can change it.
function RegistrationRow({ registration, departments, busy, onApprove, onReject }) {
  const [role, setRole] = useState(registration.requestedRole);
  const [departmentId, setDepartmentId] = useState('');

  return (
    <tr>
      <td>{registration.name}</td>
      <td>{registration.email}</td>
      <td>
        <select value={role} onChange={(e) => setRole(e.target.value)} aria-label={`Role for ${registration.name}`}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {label(r)}{r === registration.requestedRole ? ' (requested)' : ''}
            </option>
          ))}
        </select>
      </td>
      <td>
        <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} aria-label={`Department for ${registration.name}`}>
          <option value="">Select department</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </td>
      <td>
        <button onClick={() => onApprove(registration.id, role, departmentId)} disabled={busy || !departmentId}>
          Approve
        </button>{' '}
        <button className="danger" onClick={() => onReject(registration.id)} disabled={busy}>
          Reject
        </button>
      </td>
    </tr>
  );
}

export default function AdminRegistrationsPage() {
  const [registrations, setRegistrations] = useState(null); // null = still loading
  const [departments, setDepartments] = useState([]);
  const [error, setError] = useState(null);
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

  async function review(id, action, body) {
    setBusyId(id);
    setError(null);
    try {
      await authRequest(`/admin/registrations/${id}/${action}`, { method: 'POST', body });
      setRegistrations((list) => list.filter((r) => r.id !== id));
    } catch (err) {
      setError(err);
    } finally {
      setBusyId('');
    }
  }

  const approve = (id, role, departmentId) => review(id, 'approve', { role, departmentId });
  const reject = (id) => review(id, 'reject');

  return (
    <Layout title="Pending registrations">
      <ErrorMessage error={error} />
      {registrations === null && !error && <p className="message">Loading...</p>}
      {registrations?.length === 0 && <p>No pending registrations.</p>}
      {registrations?.length > 0 && (
        <>
          <p>The role below is what the person asked for. Confirm or change it, and choose a department, before approving.</p>
          <table>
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
          </table>
        </>
      )}
      <p><Link to="/home">Back to home</Link></p>
    </Layout>
  );
}
