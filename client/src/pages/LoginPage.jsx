import { useCallback, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import Layout from '../components/Layout.jsx';
import { ErrorMessage } from '../components/Message.jsx';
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

  if (status === 'loading') return <p className="message">Loading...</p>;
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
      <Layout title="Save your recovery codes">
        <RecoveryCodes codes={setupResult.recoveryCodes} onContinue={() => finish(setupResult)} />
      </Layout>
    );
  }

  if (challenge?.mfaStatus === 'SETUP_REQUIRED') {
    return (
      <Layout title="Set up two-step sign-in">
        <MfaSetup
          mfaToken={challenge.mfaToken}
          onDone={setSetupResult}
          onExpired={backToPassword}
          onCancel={() => backToPassword()}
        />
      </Layout>
    );
  }

  if (challenge?.mfaStatus === 'CODE_REQUIRED') {
    return (
      <Layout title="Two-step sign-in">
        <MfaCodeForm
          mfaToken={challenge.mfaToken}
          onSuccess={finish}
          onExpired={backToPassword}
          onCancel={() => backToPassword()}
        />
      </Layout>
    );
  }

  return (
    <Layout title="Log in">
      <form onSubmit={handlePassword}>
        <label>
          Email
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required autoComplete="username" />
        </label>
        <label>
          Password
          <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required autoComplete="current-password" />
        </label>
        <button type="submit" disabled={busy}>{busy ? 'Checking...' : 'Continue'}</button>
      </form>
      {notice && <p className="error" role="alert">{notice}</p>}
      <ErrorMessage error={error} />
      {restoreError && <p className="error">{restoreError}</p>}
      <p><Link to="/register">Register</Link></p>
    </Layout>
  );
}
