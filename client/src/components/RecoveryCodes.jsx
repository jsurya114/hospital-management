import { useState } from 'react';

// Shown once, right after MFA is turned on. They are never stored in the browser.
export default function RecoveryCodes({ codes, onContinue }) {
  const [saved, setSaved] = useState(false);

  return (
    <>
      <p>
        <strong>Save these recovery codes now.</strong> They are shown only once. Each works one time if you lose
        your authenticator app.
      </p>
      <ul className="recovery">
        {codes.map((c) => (
          <li key={c}><code>{c}</code></li>
        ))}
      </ul>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        I have saved these codes somewhere safe
      </label>
      <button onClick={onContinue} disabled={!saved}>Continue</button>
    </>
  );
}
