import { useEffect, useState } from 'react';
import { authRequest } from '../api/client.js';
import AppLayout from '../components/AppLayout.jsx';
import { ErrorMessage, SuccessMessage } from '../components/Message.jsx';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import Card from '../components/ui/Card.jsx';
import Loader from '../components/ui/Loader.jsx';
import Table from '../components/ui/Table.jsx';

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
    <AppLayout
      title="Staff"
      description="Approved staff of your hospital. An admin who loses their authenticator cannot be reset here. It is done on the server with a command."
      back
    >
      <ErrorMessage error={error} />
      <SuccessMessage>{notice}</SuccessMessage>
      {staff === null && !error && <Loader text="Loading staff..." />}
      {staff?.length === 0 && (
        <Card className="card-full"><p className="empty">No approved staff yet.</p></Card>
      )}
      {staff?.length > 0 && (
        <Card className="card-full">
          <Table caption="Approved staff">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>Department</th><th>Two-step</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id}>
                  <td data-label="Name">{s.name}</td>
                  <td data-label="Email" className="wrap">{s.email}</td>
                  <td data-label="Role">{s.role.replace('_', ' ')}</td>
                  <td data-label="Department">{s.department ?? '-'}</td>
                  <td data-label="Two-step">
                    <Badge tone={s.mfaEnabled ? 'success' : 'warning'}>{s.mfaEnabled ? 'On' : 'Not set up'}</Badge>
                  </td>
                  <td data-label="Actions">
                    <Button variant="danger" busy={busyId === s.id} busyText="Resetting..." onClick={() => resetMfa(s)}>
                      Reset two-step
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </AppLayout>
  );
}
