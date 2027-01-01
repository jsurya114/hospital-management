import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { publicRequest } from '../api/client.js';
import AuthShell from '../components/AuthShell.jsx';
import { ErrorMessage, SuccessMessage } from '../components/Message.jsx';
import Alert from '../components/ui/Alert.jsx';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';
import PasswordInput from '../components/ui/PasswordInput.jsx';
import Select from '../components/ui/Select.jsx';

const ROLES = ['DOCTOR', 'NURSE', 'PHARMACIST', 'LAB_CHEMIST', 'RECEPTIONIST'];

// Reading is pure; the URL is cleaned in an effect (StrictMode runs initializers twice).
function readTokenFromHash() {
  return new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
}

export default function RegisterCompletePage() {
  const [token] = useState(readTokenFromHash);
  const [form, setForm] = useState({ name: '', password: '', hospitalCode: '', role: 'NURSE' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState('');

  // Remove the token from the address bar right away (it stays only in memory).
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await publicRequest('/auth/register/complete', {
        method: 'POST',
        body: { token, ...form },
      });
      setDone(data.message);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthShell title="Complete registration">
        <Alert variant="error">This link is missing its token. Please request a new link.</Alert>
        <p className="footer-note"><Link to="/register">Request a new link</Link></p>
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell title="Complete registration">
        <SuccessMessage>{done}</SuccessMessage>
        <p className="footer-note"><Link to="/login">Go to login</Link></p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Complete registration" wide>
      <p className="lead">Your email is verified. Add your details. A hospital admin will review your request.</p>
      <form onSubmit={handleSubmit}>
        <Input label="Full name" value={form.name} onChange={update('name')} required minLength={2} maxLength={100} autoComplete="name" autoFocus />
        <PasswordInput
          label="Password"
          hint="At least 12 characters."
          value={form.password}
          onChange={update('password')}
          required
          minLength={12}
          maxLength={128}
          autoComplete="new-password"
        />
        <Input label="Hospital ID" value={form.hospitalCode} onChange={update('hospitalCode')} required placeholder="e.g. HSP001" autoCapitalize="characters" />
        <Select label="Role" hint="This is a request. The admin confirms your role and department." value={form.role} onChange={update('role')}>
          {ROLES.map((r) => (
            <option key={r} value={r}>{r.replace('_', ' ')}</option>
          ))}
        </Select>
        <ErrorMessage error={error} />
        {error?.code === 'INVALID_LINK' && <p className="footer-note"><Link to="/register">Request a new link</Link></p>}
        <Button type="submit" full busy={busy} busyText="Saving...">Complete registration</Button>
      </form>
    </AuthShell>
  );
}
