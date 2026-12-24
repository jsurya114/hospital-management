import { useState } from 'react';
import { publicRequest } from '../api/client.js';
import { ErrorMessage } from './Message.jsx';

// Asks for the 6-digit authenticator code, or a recovery code.
export default function MfaCodeForm({ mfaToken, onSuccess, onExpired, onCancel }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await publicRequest('/auth/mfa/verify', { method: 'POST', body: { mfaToken, code } });
      onSuccess(data);
    } catch (err) {
      if (err.code === 'MFA_EXPIRED') return onExpired(err.message);
      setError(err);
      setBusy(false);
    }
  }

  return (
    <>
      <p>Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
      <form onSubmit={handleSubmit}>
        <label>
          Code
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            autoFocus
            autoComplete="one-time-code"
            inputMode="text"
            maxLength={32}
          />
        </label>
        <button type="submit" disabled={busy}>{busy ? 'Checking...' : 'Verify'}</button>
      </form>
      <ErrorMessage error={error} />
      <p><button type="button" className="link" onClick={onCancel}>Use a different account</button></p>
    </>
  );
}
