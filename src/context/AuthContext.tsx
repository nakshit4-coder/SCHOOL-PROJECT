import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authFetch, logOut, resolveApiUrl, setSessionToken, signInWithGoogle } from '../lib/firebase';
import { fetchAuthProviders, getSupabaseBrowserClient } from '../lib/supabase';
import type { AuthUser, SchoolMeta } from '../types/erp';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  school: SchoolMeta | null;
  loading: boolean;
  darkMode: boolean;
  supabaseEnabled: boolean;
  toggleDarkMode: () => void;
  loginWithCredentials: (email: string, password: string) => Promise<void>;
  loginWithSupabaseCredentials: (email: string, password: string) => Promise<void>;
  loginWithGooglePopup: () => Promise<void>;
  registerParentAccount: (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    address?: string;
  }) => Promise<void>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
  toasts: ToastMessage[];
  pushToast: (type: ToastMessage['type'], message: string) => void;
  dismissToast: (id: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [school, setSchool] = useState<SchoolMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [supabaseEnabled, setSupabaseEnabled] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('ris_theme') === 'dark';
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    fetchAuthProviders()
      .then((p) => setSupabaseEnabled(Boolean(p.supabase?.enabled)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ris_theme', darkMode ? 'dark' : 'light');
    }
  }, [darkMode]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (type: ToastMessage['type'], message: string) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const refreshProfile = useCallback(async () => {
    const res = await authFetch('/api/auth/me');
    if (!res.ok) {
      throw new Error('Failed to load user session');
    }
    const data = await res.json();
    setUser(data.user);
    setSchool(data.school);
  }, []);

  const loginWithCredentials = useCallback(
    async (email: string, password: string) => {
      setLoading(true);
      try {
        const res = await fetch(resolveApiUrl('/api/auth/login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Sign-in failed');
        }
        setSessionToken(data.token);
        setUser(data.user);
        await refreshProfile();
        pushToast('success', `Welcome back, ${data.user.fullName}`);
      } finally {
        setLoading(false);
      }
    },
    [pushToast, refreshProfile]
  );

  const loginWithSupabaseCredentials = useCallback(
    async (email: string, password: string) => {
      setLoading(true);
      try {
        const sb = await getSupabaseBrowserClient();
        if (!sb) {
          throw new Error('Supabase Auth is not configured in server secrets yet.');
        }
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error || !data.session?.access_token) {
          throw new Error(error?.message || 'Supabase sign-in failed.');
        }
        setSessionToken(data.session.access_token);
        const res = await authFetch('/api/auth/supabase', {
          method: 'POST',
          headers: { 'x-auth-provider': 'supabase' },
        });
        const json = await res.json();
        if (!res.ok) {
          setSessionToken(null);
          throw new Error(json.error || 'Supabase authentication denied.');
        }
        setUser(json.user);
        await refreshProfile();
        pushToast('success', `Signed in via Supabase as ${json.user.fullName}`);
      } finally {
        setLoading(false);
      }
    },
    [pushToast, refreshProfile]
  );

  const loginWithGooglePopup = useCallback(async () => {
    setLoading(true);
    try {
      setSessionToken(null);
      await signInWithGoogle();
      const res = await authFetch('/api/auth/google', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        await logOut();
        throw new Error(data.error || 'Google authentication denied');
      }
      setUser(data.user);
      await refreshProfile();
      pushToast('success', `Signed in as ${data.user.fullName}`);
    } finally {
      setLoading(false);
    }
  }, [pushToast, refreshProfile]);

  const registerParentAccount = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      phone: string;
      password: string;
      address?: string;
    }) => {
      setLoading(true);
      try {
        const res = await fetch(resolveApiUrl('/api/auth/register-parent'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Registration failed');
        }
        setSessionToken(data.token);
        setUser(data.user);
        await refreshProfile();
        pushToast('success', 'Parent portal account created');
      } finally {
        setLoading(false);
      }
    },
    [pushToast, refreshProfile]
  );

  const logout = useCallback(async () => {
    await logOut();
    setUser(null);
    setSchool(null);
    pushToast('info', 'Signed out of Royal International School ERP');
  }, [pushToast]);

  return (
    <AuthContext.Provider
      value={{
        user,
        school,
        loading,
        darkMode,
        supabaseEnabled,
        toggleDarkMode,
        loginWithCredentials,
        loginWithSupabaseCredentials,
        loginWithGooglePopup,
        registerParentAccount,
        refreshProfile,
        logout,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
