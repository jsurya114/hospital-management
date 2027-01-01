import { useState } from 'react';
import Alert from './ui/Alert.jsx';
import Button from './ui/Button.jsx';

// Shown once, right after MFA is turned on. The codes live only in this component's props: never in storage.
export default function RecoveryCodes({ codes, onContinue }) {
  const [saved, setSaved] = useState(false);
  const [copy, setCopy] = useState(''); // '', 'done' or 'failed'

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopy('done');
    } catch {
      setCopy('failed');
    }
  }

  return (
    <>
      <Alert variant="warning" title="These codes are shown only once">
        <p>Save them now in a safe place, such as a password manager. Each code works one time if you lose your authenticator app.</p>
      </Alert>
      <ul className="recovery" aria-label="Recovery codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="row">
        <Button variant="secondary" onClick={copyAll}>Copy all</Button>
        <span role="status" className="hint">
          {copy === 'done' && 'Copied to the clipboard.'}
          {copy === 'failed' && 'Could not copy. Select the codes and copy them by hand.'}
        </span>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        I have saved these codes somewhere safe
      </label>
      <Button full onClick={onContinue} disabled={!saved}>Continue</Button>
    </>
  );
}
