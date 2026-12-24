import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { authRequest } from '../api/client.js';
import Layout from '../components/Layout.jsx';
import { ErrorMessage } from '../components/Message.jsx';

export default function AdminStaffPage() {
  const [staff, setStaff] = useState(null); // null = still loading
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');

  useEffect(() => {
    let ignore = false;
    authRequest('/admin/staff')
      .then((data) => !ignore && setStaff(data.staff))
      .catch((err) => !ignore && setError(err));
    return () => {
      ignore = true;
    };
  }, []);

  async function resetMfa(person) {
    const ok = window.confirm(
      `Reset two-step sign-in for ${person.name}? They will be logged out everywhere and must set it up again.`
    );
    if (!ok) return;

    setBusyId(person.id);
    setError(null);
    setNotice('');
    try {
      await authRequest(`/admin/users/${person.id}/reset-mfa`, { method: 'POST' });
      setStaff((list) => list.map((s) => (s.id === person.id ? { ...s, mfaEnabled: false } : s)));
      setNotice(`Two-step sign-in was reset for ${person.name}.`);
    } catch (err) {
      setError(err);
    } finally {
      setBusyId('');
    }
  }

  return (
    <Layout title="Staff">
      <ErrorMessage error={error} />
      {notice && <p className="message" role="status">{notice}</p>}
      {staff === null && !error && <p className="message">Loading...</p>}
      {staff?.length === 0 && <p>No approved staff yet.</p>}
      {staff?.length > 0 && (
        <table>
          <thead>
            <tr><th>Name</th><th>Email</th><th>Role</th><th>Department</th><th>Two-step</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {staff.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td>{s.email}</td>
                <td>{s.role}</td>
                <td>{s.department ?? '-'}</td>
                <td>{s.mfaEnabled ? 'On' : 'Not set up'}</td>
                <td>
                  <button className="danger" onClick={() => resetMfa(s)} disabled={busyId === s.id}>
                    Reset two-step
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>An admin who loses their authenticator cannot be reset here. It is done on the server with a command.</p>
      <p><Link to="/home">Back to home</Link></p>
    </Layout>
  );
}
