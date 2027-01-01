import { useEffect, useRef, useState } from 'react';
import { publicRequest } from '../api/client.js';
import { ErrorMessage } from './Message.jsx';
import Alert from './ui/Alert.jsx';
import Button from './ui/Button.jsx';
import Input from './ui/Input.jsx';

const MAX_TRIES = 5; // same limit as the server
const RESEND_WAIT_SECONDS = 60; // same cooldown as the server

// After these errors the login cannot continue: go back to the password step and say why.
const RESTART_CODES = ['OTP_EXPIRED', 'OTP_TOO_MANY_TRIES', 'ACCOUNT_LOCKED'];

// Asks for the 6-digit code that was emailed. `challenge` is the server's answer to the password step.
export default function OtpForm({ challenge, onSuccess, onRestart, onCancel }) {
  const [info, setInfo] = useState(challenge); // replaced after a resend (new demoOtp, resendsLeft)
  const [code, setCode] = useState('');
  const [triesLeft, setTriesLeft] = useState(MAX_TRIES);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const inputRef = useRef(null);
  const [wait, setWait] = useState(RESEND_WAIT_SECONDS); // seconds until "Resend" works

  // Counts the resend wait down once a second. It restarts whenever a new code is sent.
  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      const data = await publicRequest('/auth/otp/verify', {
        method: 'POST',
        body: { challengeToken: challenge.challengeToken, code },
      });
      onSuccess(data);
    } catch (err) {
      if (RESTART_CODES.includes(err.code)) return onRestart(err.message);
      if (err.code === 'INVALID_OTP_CODE') {
        setTriesLeft((n) => Math.max(0, n - 1));
        setError({ message: 'Invalid code.' });
        setCode('');
        inputRef.current?.focus(); // ready to type the next try
      } else {
        setError(err);
      }
      setBusy(false);
    }
  }

  async function handleResend() {
    setResending(true);
    setError(null);
    setNotice('');
    try {
      const data = await publicRequest('/auth/otp/resend', {
        method: 'POST',
        body: { challengeToken: challenge.challengeToken },
      });
      setInfo((old) => ({ ...old, ...data })); // keeps maskedEmail and challengeToken
      setCode('');
      setWait(RESEND_WAIT_SECONDS);
      setNotice('A new code was sent. The earlier code no longer works.');
    } catch (err) {
      if (RESTART_CODES.includes(err.code)) return onRestart(err.message);
      if (err.code === 'OTP_RESEND_LIMIT') setInfo((old) => ({ ...old, resendsLeft: 0 }));
      setError(err);
    } finally {
      setResending(false);
    }
  }

  const canResend = wait <= 0 && info.resendsLeft > 0;
  const resendLabel = wait > 0 ? `Resend code in ${wait}s` : 'Resend code';

  return (
    <>
      <p className="lead">
        We sent a 6-digit code to <strong>{info.maskedEmail}</strong>. It works once and expires in 5 minutes.
      </p>
      {info.demoOtp && (
        <Alert variant="warning" title="Demo mode: this code is shown only for testing.">
          <span className="demo-code">{info.demoOtp}</span>
        </Alert>
      )}
      {notice && <Alert variant="success">{notice}</Alert>}
      <form onSubmit={handleSubmit}>
        <Input
          label="Login code"
          hint={`${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left`}
          ref={inputRef}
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
        <Button type="submit" full busy={busy} busyText="Checking..." disabled={resending}>Verify</Button>
      </form>
      <div className="links otp-links">
        <Button variant="secondary" onClick={handleResend} busy={resending} busyText="Sending..." disabled={!canResend || busy}>
          {resendLabel}
        </Button>
        <p className="hint" role="status">
          {info.resendsLeft > 0
            ? `${info.resendsLeft} ${info.resendsLeft === 1 ? 'resend' : 'resends'} left`
            : 'No more resends. If the code does not arrive, go back and log in again.'}
        </p>
        <Button variant="link" onClick={onCancel} disabled={busy || resending}>Back to log in</Button>
      </div>
    </>
  );
}
