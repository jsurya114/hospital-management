import { useEffect, useState } from 'react';
import { publicRequest } from '../api/client.js';
import { ErrorMessage } from './Message.jsx';
import Button from './ui/Button.jsx';
import Input from './ui/Input.jsx';
import Loader from './ui/Loader.jsx';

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
      <p className="lead">Two-step sign-in is required for every account. It takes about a minute.</p>
      <ol className="steps">
        <li>Open an authenticator app on your phone.</li>
        <li>Scan the QR code, or type the key by hand.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      {!setup && !error && <Loader text="Preparing your QR code..." />}
      {setup && (
        <>
          <div className="qr-box">
            <img src={setup.qrCode} alt="QR code for your authenticator app" width="192" height="192" />
          </div>
          <p className="hint">Can't scan? Enter this key in your app:</p>
          <p className="secret" aria-label={`Setup key ${setup.secret}`}>
            {[0, 16].map((start) => (
              <span key={start}>{setup.secret.slice(start, start + 16).match(/.{1,4}/g)?.join(' ')}</span>
            ))}
          </p>
          <form onSubmit={handleSubmit}>
            <Input
              label="6-digit code"
              className="code-input"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
              autoFocus
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              title="6 digits"
            />
            <ErrorMessage error={error} />
            <Button type="submit" full busy={busy} busyText="Checking...">Turn on two-step sign-in</Button>
          </form>
        </>
      )}
      {!setup && <ErrorMessage error={error} />}
      <div className="links">
        <Button variant="link" onClick={onCancel} disabled={busy}>Use a different account</Button>
      </div>
    </>
  );
}
