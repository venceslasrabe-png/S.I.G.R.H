import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { loadUserSession, logoutUser, SessionContext, translateAuthError } from '../services/authService';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  session: SessionContext | null;
  loadingSession: boolean;
  authError: string | null;
  setSessionDirect: (session: SessionContext | null) => void;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [session, setSession] = useState<SessionContext | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const fetchSessionForUser = useCallback(async (user: User | null) => {
    if (!user) {
      setSession(null);
      setLoadingSession(false);
      return;
    }
    setLoadingSession(true);
    setAuthError(null);
    try {
      const loaded = await loadUserSession(user.uid);
      setSession(loaded);
    } catch (err) {
      setSession(null);
      setAuthError(translateAuthError(err));
    } finally {
      setLoadingSession(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      void fetchSessionForUser(user);
    });
    return unsubscribe;
  }, [fetchSessionForUser]);

  const refreshSession = useCallback(async () => {
    if (auth.currentUser) {
      await fetchSessionForUser(auth.currentUser);
    }
  }, [fetchSessionForUser]);

  const setSessionDirect = useCallback((next: SessionContext | null) => {
    setSession(next);
    setAuthError(null);
    setLoadingSession(false);
  }, []);

  const logout = useCallback(async () => {
    await logoutUser();
    setSession(null);
    setAuthError(null);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        session,
        loadingSession,
        authError,
        setSessionDirect,
        refreshSession,
        logout,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth doit être utilisé dans un AuthProvider.');
  }
  return ctx;
}
