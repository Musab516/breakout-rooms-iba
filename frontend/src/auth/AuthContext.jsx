import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api';

const STORAGE_KEY = 'br.session';
const AuthContext = createContext(null);
export const EXPIRED_NOTICE = 'Your session expired. Please sign in again.';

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
  return role === 'Admin' ? '/admin' : '/dashboard';
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession);
  const [endNotice, setEndNotice] = useState(null);

  const signIn = useCallback(({ token, expiresIn, user }) => {
    const next = { token, user, expiresAt: Date.now() + expiresIn * 1000 };
    writeSession(next);
    setEndNotice(null);
    setSession(next);
  }, []);

  const signOut = useCallback((notice = null) => {
    writeSession(null);
    setEndNotice(notice);
    setSession(null);
  }, []);

  useEffect(() => {
    if (!session) return undefined;
    const timer = setTimeout(() => signOut(EXPIRED_NOTICE), Math.max(0, session.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [session, signOut]);

  useEffect(() => {
    function syncTabs(event) {
      if (event.key === STORAGE_KEY) setSession(readSession());
    }
    window.addEventListener('storage', syncTabs);
    return () => window.removeEventListener('storage', syncTabs);
  }, []);

  const authedRequest = useCallback(async (path, options = {}) => {
    const res = await apiRequest(path, { ...options, token: session?.token });
    if (res.status === 401) signOut(EXPIRED_NOTICE);
    return res;
  }, [session, signOut]);

  const value = useMemo(
    () => ({ session, endNotice, signIn, signOut, authedRequest }),
    [session, endNotice, signIn, signOut, authedRequest]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
