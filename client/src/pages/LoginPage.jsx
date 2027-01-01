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
import MfaCodeForm from '../components/MfaCodeForm.jsx';
import MfaSetup from '../components/MfaSetup.jsx';
import RecoveryCodes from '../components/RecoveryCodes.jsx';

// Login has up to four steps: password -> (MFA setup | MFA code) -> recovery codes (first time only).
export default function LoginPage() {
  const { user, status, restoreError, login, completeLogin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [challenge, setChallenge] = useState(null); // { mfaToken, mfaStatus } after a correct password
  const [setupResult, setSetupResult] = useState(null); // { accessToken, user, recoveryCodes } until codes are saved

  const backToPassword = useCallback((message = '') => {
    setChallenge(null);
    setSetupResult(null);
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

  if (setupResult) {
    return (
      <AuthShell title="Save your recovery codes" wide>
        <RecoveryCodes codes={setupResult.recoveryCodes} onContinue={() => finish(setupResult)} />
      </AuthShell>
    );
  }

  if (challenge?.mfaStatus === 'SETUP_REQUIRED') {
    return (
      <AuthShell title="Set up two-step sign-in">
        <MfaSetup
          mfaToken={challenge.mfaToken}
          onDone={setSetupResult}
          onExpired={backToPassword}
          onCancel={() => backToPassword()}
        />
      </AuthShell>
    );
  }

  if (challenge?.mfaStatus === 'CODE_REQUIRED') {
    return (
      <AuthShell title="Two-step sign-in">
        <MfaCodeForm
          mfaToken={challenge.mfaToken}
          onSuccess={finish}
          onExpired={backToPassword}
          onCancel={() => backToPassword()}
        />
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
