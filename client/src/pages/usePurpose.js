import { useEffect, useState } from 'react';
import { authRequest } from '../api/client.js';

// The purpose a user states when opening patient data. The server lists what their role may choose
// and checks the choice again on every request.
export function usePurpose() {
  const [purposes, setPurposes] = useState(null); // null = loading
  const [purpose, setPurpose] = useState('');
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    authRequest('/patients/purposes')
      .then((d) => {
        if (ignore) return;
        setPurposes(d.purposes);
        setPurpose(d.purposes[0] ?? '');
      })
      .catch((err) => !ignore && setError(err));
    return () => {
      ignore = true;
    };
  }, []);

  return { purposes, purpose, setPurpose, error };
}

export const purposeLabel = (p) => p.replace('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
