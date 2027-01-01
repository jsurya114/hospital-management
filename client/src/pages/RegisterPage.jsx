import { useState } from 'react';
import { Link } from 'react-router-dom';
import { publicRequest } from '../api/client.js';
import AuthShell from '../components/AuthShell.jsx';
import { ErrorMessage, SuccessMessage } from '../components/Message.jsx';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';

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
    <AuthShell title="Register">
      {done ? (
        <SuccessMessage>{done}</SuccessMessage>
      ) : (
        <>
          <p className="lead">Enter your work email. We will send you a link to finish registering.</p>
          <form onSubmit={handleSubmit}>
            <Input
              label="Work email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              autoFocus
            />
            <ErrorMessage error={error} />
            <Button type="submit" full busy={busy} busyText="Sending...">Send link</Button>
          </form>
        </>
      )}
      <p className="footer-note"><Link to="/login">Back to login</Link></p>
    </AuthShell>
  );
}
