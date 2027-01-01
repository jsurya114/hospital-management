import { useEffect, useState } from 'react';
import { authRequest } from '../api/client.js';
import AppLayout from '../components/AppLayout.jsx';
import { ErrorMessage } from '../components/Message.jsx';
import Card from '../components/ui/Card.jsx';
import Loader from '../components/ui/Loader.jsx';
import Table from '../components/ui/Table.jsx';

export default function AdminStaffPage() {
  const [staff, setStaff] = useState(null); // null = still loading
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    authRequest('/admin/staff')
      .then((data) => !ignore && setStaff(data.staff))
      .catch((err) => !ignore && setError(err));
    return () => {
      ignore = true;
    };
  }, []);

  return (
    <AppLayout title="Staff" description="Approved staff of your hospital." back>
      <ErrorMessage error={error} />
      {staff === null && !error && <Loader text="Loading staff..." />}
      {staff?.length === 0 && (
        <Card className="card-full"><p className="empty">No approved staff yet.</p></Card>
      )}
      {staff?.length > 0 && (
        <Card className="card-full">
          <Table caption="Approved staff">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>Department</th></tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id}>
                  <td data-label="Name">{s.name}</td>
                  <td data-label="Email" className="wrap">{s.email}</td>
                  <td data-label="Role">{s.role.replace('_', ' ')}</td>
                  <td data-label="Department">{s.department ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </AppLayout>
  );
}
