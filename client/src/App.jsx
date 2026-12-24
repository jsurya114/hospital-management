import { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

export default function App() {
  const [status, setStatus] = useState('checking...');

  useEffect(() => {
    fetch(`${API}/health`, { credentials: 'include' })
      .then((r) => r.json())
      .then((d) => setStatus(d.status))
      .catch(() => setStatus('unreachable'));
  }, []);

  return (
    <main>
      <h1>Healthcare Administration Platform</h1>
      <p>API status: {status}</p>
    </main>
  );
}
