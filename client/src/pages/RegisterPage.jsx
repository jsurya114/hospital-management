import { useState } from 'react';
import { Link } from 'react-router-dom';
import { publicRequest } from '../api/client.js';
import Layout from '../components/Layout.jsx';
import { ErrorMessage, SuccessMessage } from '../components/Message.jsx';

export default function RegisterPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await publicRequest('/auth/register', { method: 'POST', body: { email } });
      setDone(data.message);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Layout title="Register">
      <p>Enter your work email. We will send you a link to finish registering.</p>
      <form onSubmit={handleSubmit}>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>
        <button type="submit" disabled={busy}>{busy ? 'Sending...' : 'Send link'}</button>
      </form>
      <ErrorMessage error={error} />
      <SuccessMessage>{done}</SuccessMessage>
      <p><Link to="/login">Back to login</Link></p>
    </Layout>
  );
}
