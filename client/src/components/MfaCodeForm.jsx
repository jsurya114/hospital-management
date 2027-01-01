import { useState } from 'react';
import { publicRequest } from '../api/client.js';
import { ErrorMessage } from './Message.jsx';
import Button from './ui/Button.jsx';
import Input from './ui/Input.jsx';

// Asks for the 6-digit authenticator code. "Use a recovery code" switches the field to accept one of those.
export default function MfaCodeForm({ mfaToken, onSuccess, onExpired, onCancel }) {
  const [useRecovery, setUseRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  function switchMode() {
    setUseRecovery((v) => !v);
    setCode('');
    setError(null);
  }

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
      <p className="lead">
        {useRecovery
          ? 'Enter one of the recovery codes you saved. Each code works only once.'
          : 'Enter the 6-digit code from your authenticator app.'}
      </p>
      <form onSubmit={handleSubmit} noValidate={false}>
        {useRecovery ? (
          <Input
            key="recovery"
            label="Recovery code"
            hint="Example: abcd-efgh-jkmn-pqrs"
            className="mono"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={32}
          />
        ) : (
          <Input
            key="code"
            label="Authentication code"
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
        )}
        <ErrorMessage error={error} />
        <Button type="submit" full busy={busy} busyText="Checking...">Verify</Button>
      </form>
      <div className="links">
        <Button variant="link" onClick={switchMode} disabled={busy}>
          {useRecovery ? 'Use my authenticator app instead' : 'Use a recovery code'}
        </Button>
        <Button variant="link" onClick={onCancel} disabled={busy}>Use a different account</Button>
      </div>
    </>
  );
}
