import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { ErrorMessage } from './Message.jsx';
import Badge from './ui/Badge.jsx';
import Button from './ui/Button.jsx';

// Top bar of every signed-in page: product name, who you are, and Log out.
export default function AppHeader() {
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
    <header className="app-header">
      <div className="app-header-inner">
        <Link to="/home" className="app-name">Healthcare Administration Platform</Link>
        <div className="app-user">
          <span className="app-user-name">{user.name}</span>
          <Badge>{user.role.replace('_', ' ')}</Badge>
          <Button variant="secondary" onClick={handleLogout} busy={busy} busyText="Logging out...">Log out</Button>
        </div>
      </div>
      {error && <div className="app-header-alert"><ErrorMessage error={error} /></div>}
    </header>
  );
}
