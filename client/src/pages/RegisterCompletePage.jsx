import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { publicRequest } from '../api/client.js';
import Layout from '../components/Layout.jsx';
import { ErrorMessage, SuccessMessage } from '../components/Message.jsx';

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
      <Layout title="Complete registration">
        <p className="error">This link is missing its token. Please request a new link.</p>
        <p><Link to="/register">Request a new link</Link></p>
      </Layout>
    );
  }

  if (done) {
    return (
      <Layout title="Complete registration">
        <SuccessMessage>{done}</SuccessMessage>
        <p><Link to="/login">Go to login</Link></p>
      </Layout>
    );
  }

  return (
    <Layout title="Complete registration">
      <form onSubmit={handleSubmit}>
        <label>
          Full name
          <input value={form.name} onChange={update('name')} required minLength={2} maxLength={100} autoComplete="name" />
        </label>
        <label>
          Password (at least 12 characters)
          <input type="password" value={form.password} onChange={update('password')} required minLength={12} maxLength={128} autoComplete="new-password" />
        </label>
        <label>
          Hospital ID
          <input value={form.hospitalCode} onChange={update('hospitalCode')} required placeholder="e.g. HSP001" />
        </label>
        <label>
          Role
          <select value={form.role} onChange={update('role')}>
            {ROLES.map((r) => (
              <option key={r} value={r}>{r.replace('_', ' ')}</option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Complete registration'}</button>
      </form>
      <ErrorMessage error={error} />
      {error?.code === 'INVALID_LINK' && <p><Link to="/register">Request a new link</Link></p>}
    </Layout>
  );
}
