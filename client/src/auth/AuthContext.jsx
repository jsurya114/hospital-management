import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  publicRequest,
  logoutRequest,
  refreshAccessToken,
  setAccessToken,
  setOnAuthLost,
} from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready'
  const [restoreError, setRestoreError] = useState('');

  // The API client calls this when a session cannot be saved by a refresh.
  useEffect(() => {
    setOnAuthLost(() => setUser(null));
  }, []);

  // On page load, try to restore the session with the refresh cookie.
  // StrictMode runs this twice in development; refreshAccessToken() shares one request between both.
  useEffect(() => {
    let ignore = false;
    refreshAccessToken()
      .then((data) => !ignore && setUser(data.user))
      .catch((err) => {
        if (ignore) return;
        setUser(null);
        // 401 just means "not logged in". Anything else means the server could not be reached.
        if (err.status !== 401) setRestoreError('Could not reach the server. Please try again.');
      })
      .finally(() => !ignore && setStatus('ready'));
    return () => {
      ignore = true;
    };
  }, []);

  // Step 1: a correct password only returns an MFA challenge ({ mfaToken, mfaStatus }). No tokens yet.
  const login = useCallback(
    (email, password) => publicRequest('/auth/login', { method: 'POST', body: { email, password } }),
    [],
  );

  // Step 2: called after the MFA code was accepted. Only now do we hold an access token.
  const completeLogin = useCallback((data) => {
    setAccessToken(data.accessToken);
    setUser(data.user);
    setRestoreError('');
  }, []);

  const logout = useCallback(async () => {
    await logoutRequest(); // throws if the server did not end the session; the user stays logged in
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, status, restoreError, login, completeLogin, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
