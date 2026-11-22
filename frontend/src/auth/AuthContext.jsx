import { createContext, useCallback, useContext, useMemo, useState } from 'react';

const STORAGE_KEY = 'br.session';
const AuthContext = createContext(null);

function readSession() {
  try {
    const session = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (session?.token && session.expiresAt > Date.now()) return session;
  } catch { /* storage unavailable or corrupt */ }
  return null;
}

function writeSession(session) {
  try {
    if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEY);
  } catch { /* storage unavailable */ }
}

export function homeFor(role) {
  return role === 'Admin' ? '/admin' : '/student';
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession);

  const signIn = useCallback(({ token, expiresIn, user }) => {
    const next = { token, user, expiresAt: Date.now() + expiresIn * 1000 };
    writeSession(next);
    setSession(next);
  }, []);

  const signOut = useCallback(() => {
    writeSession(null);
    setSession(null);
  }, []);

  const value = useMemo(() => ({ session, signIn, signOut }), [session, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
