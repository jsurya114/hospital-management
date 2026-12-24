import { useEffect, useState } from 'react';
import { publicRequest } from '../api/client.js';
import { ErrorMessage } from './Message.jsx';

// First login: show a QR code. MFA is switched on only after one valid code.
export default function MfaSetup({ mfaToken, onDone, onExpired, onCancel }) {
  const [setup, setSetup] = useState(null); // { qrCode, secret }
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    publicRequest('/auth/mfa/setup/start', { method: 'POST', body: { mfaToken } })
      .then((data) => !ignore && setSetup(data))
      .catch((err) => {
        if (ignore) return;
        if (err.code === 'MFA_EXPIRED') onExpired(err.message);
        else setError(err);
      });
    return () => {
      ignore = true;
    };
  }, [mfaToken, onExpired]);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await publicRequest('/auth/mfa/setup/confirm', { method: 'POST', body: { mfaToken, code } });
      onDone(data); // includes the recovery codes, shown once
    } catch (err) {
      if (err.code === 'MFA_EXPIRED') return onExpired(err.message);
      setError(err);
      setBusy(false);
    }
  }

  return (
    <>
      <p>Two-step sign-in is required. Set it up now:</p>
      <ol>
        <li>Open an authenticator app (for example Google Authenticator or Authy).</li>
        <li>Scan this QR code, or type the key by hand.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      {!setup && !error && <p className="message">Loading...</p>}
      {setup && (
        <>
          <img className="qr" src={setup.qrCode} alt="QR code for your authenticator app" width="200" height="200" />
          <p>Key for manual entry: <code>{setup.secret}</code></p>
          <form onSubmit={handleSubmit}>
            <label>
              6-digit code
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                autoFocus
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
              />
            </label>
            <button type="submit" disabled={busy}>{busy ? 'Checking...' : 'Turn on two-step sign-in'}</button>
          </form>
        </>
      )}
      <ErrorMessage error={error} />
      <p><button type="button" className="link" onClick={onCancel}>Use a different account</button></p>
    </>
  );
}
