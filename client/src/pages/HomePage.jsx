import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import Layout from '../components/Layout.jsx';
import { ErrorMessage } from '../components/Message.jsx';

export default function HomePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function handleLogout() {
    setBusy(true);
    setError(null);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch {
      setError({ message: 'Logout did not complete on the server. You are still logged in. Please try again.' });
      setBusy(false);
    }
  }

  return (
    <Layout title="Home">
      <p>Name: <strong>{user.name}</strong></p>
      <p>Role: <strong>{user.role}</strong></p>
      {user.department && <p>Department: <strong>{user.department}</strong></p>}
      {user.role === 'ADMIN' && <p><Link to="/admin/registrations">Review registrations</Link></p>}
      {user.role === 'ADMIN' && <p><Link to="/admin/staff">Manage staff</Link></p>}
      <ErrorMessage error={error} />
      <button onClick={handleLogout} disabled={busy}>{busy ? 'Logging out...' : 'Log out'}</button>
    </Layout>
  );
}
