import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import AppLayout from '../components/AppLayout.jsx';
import Badge from '../components/ui/Badge.jsx';
import Card from '../components/ui/Card.jsx';

export default function HomePage() {
  const { user } = useAuth();

  return (
    <AppLayout title="Home">
      <Card className="card-full">
        <dl className="details">
          <div><dt>Name</dt><dd>{user.name}</dd></div>
          <div><dt>Role</dt><dd><Badge>{user.role.replace('_', ' ')}</Badge></dd></div>
          <div><dt>Department</dt><dd>{user.department ?? 'Not assigned'}</dd></div>
        </dl>
      </Card>
      {user.role !== 'ADMIN' && (
        <Card className="card-full" title="Patients" headingLevel={2}>
          <Link to="/patients" className="btn btn-secondary">Open patient list</Link>
        </Card>
      )}
      {user.role === 'ADMIN' && (
        <Card className="card-full" title="Administration" headingLevel={2}>
          <div className="row">
            <Link to="/admin/registrations" className="btn btn-secondary">Review registrations</Link>
            <Link to="/admin/staff" className="btn btn-secondary">Manage staff</Link>
            <Link to="/admin/patients" className="btn btn-secondary">Patients</Link>
            <Link to="/admin/audit" className="btn btn-secondary">Audit log</Link>
          </div>
        </Card>
      )}
    </AppLayout>
  );
}
