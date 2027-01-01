import { useCallback, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import AuthShell from '../components/AuthShell.jsx';
import { ErrorMessage } from '../components/Message.jsx';
import Alert from '../components/ui/Alert.jsx';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';
import Loader from '../components/ui/Loader.jsx';
import PasswordInput from '../components/ui/PasswordInput.jsx';
import OtpForm from '../components/OtpForm.jsx';

// Login has two steps: password, then the 6-digit code that was emailed.
export default function LoginPage() {
  const { user, status, restoreError, login, completeLogin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [challenge, setChallenge] = useState(null); // the server's answer after a correct password; no tokens yet

  const backToPassword = useCallback((message = '') => {
    setChallenge(null);
    setNotice(message);
    setForm((f) => ({ ...f, password: '' }));
    setBusy(false);
  }, []);

  if (status === 'loading') return <main className="auth-page"><Loader text="Checking your session..." /></main>;
  if (user) return <Navigate to="/home" replace />;

  const goHome = () => navigate(location.state?.from ?? '/home', { replace: true });

  function finish(data) {
    completeLogin(data);
    goHome();
  }

  async function handlePassword(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      setChallenge(await login(form.email, form.password));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (challenge) {
    return (
      <AuthShell title="Enter your login code">
        <OtpForm challenge={challenge} onSuccess={finish} onRestart={backToPassword} onCancel={() => backToPassword()} />
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Log in">
      <form onSubmit={handlePassword}>
        {notice && <Alert variant="warning">{notice}</Alert>}
        {restoreError && <Alert variant="error">{restoreError}</Alert>}
        <Input
          label="Email"
          type="email"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          required
          autoComplete="username"
          autoFocus
        />
        <PasswordInput
          label="Password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          required
          autoComplete="current-password"
        />
        <ErrorMessage error={error} />
        <Button type="submit" full busy={busy} busyText="Checking...">Continue</Button>
      </form>
      <p className="footer-note">New here? <Link to="/register">Register with your work email</Link></p>
    </AuthShell>
  );
}
