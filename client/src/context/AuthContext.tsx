import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, cachedGet } from '../lib/api';
import { setPaymentMethodLabels, sortClassesBySchoolSequence } from '../lib/format';
import type { Bootstrap, User } from '../lib/types';

interface AuthContextValue {
  user: User | null;
  bootstrap: Bootstrap | null;
  loading: boolean;
  orgName: string;
  googleClientId: string | null;
  login: (username: string, password: string) => Promise<User>;
  loginWithGoogle: (credential: string) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  has: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [orgName, setOrgName] = useState('REC Islamabad (JK)');
  const [googleClientId, setGoogleClientId] = useState<string | null>(
    (import.meta.env.GOOGLE_CLIENT_ID || import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim() ||
      null,
  );
  const [loading, setLoading] = useState(true);

  const loadBootstrap = useCallback(async () => {
    const data = await cachedGet<Bootstrap>('/meta/bootstrap');
    setBootstrap({ ...data, classes: sortClassesBySchoolSequence(data.classes) });
    setPaymentMethodLabels(data.allPaymentMethods ?? data.paymentMethods);
    if (data.orgName) setOrgName(data.orgName);
    return data;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Public metadata and the session check are independent, so fetch them
      // together. cachedGet also collapses StrictMode's duplicate mount effects
      // into one network request.
      const publicMetaPromise = cachedGet<{ orgName: string; googleClientId?: string | null }>(
        '/meta/public',
      ).catch(() => null);
      try {
        const me = await cachedGet<{ user: User }>('/auth/me');
        if (cancelled) return;
        setUser(me.user);
        const [publicMeta] = await Promise.all([
          publicMetaPromise,
          loadBootstrap(),
        ]);
        if (publicMeta && !cancelled) {
          if (publicMeta.orgName) setOrgName(publicMeta.orgName);
          if (publicMeta.googleClientId) setGoogleClientId(publicMeta.googleClientId);
        }
      } catch {
        const publicMeta = await publicMetaPromise;
        if (!cancelled) {
          if (publicMeta?.orgName) setOrgName(publicMeta.orgName);
          if (publicMeta?.googleClientId) setGoogleClientId(publicMeta.googleClientId);
          setUser(null);
          setBootstrap(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadBootstrap]);

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
      setBootstrap(null);
    };
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      const result = await api<{ user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setUser(result.user);
      await loadBootstrap();
      return result.user;
    },
    [loadBootstrap],
  );

  const loginWithGoogle = useCallback(
    async (credential: string) => {
      const result = await api<{ user: User }>('/auth/google', {
        method: 'POST',
        body: JSON.stringify({ credential }),
      });
      setUser(result.user);
      await loadBootstrap();
      return result.user;
    },
    [loadBootstrap],
  );

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setBootstrap(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    const me = await api<{ user: User }>('/auth/me');
    setUser(me.user);
    await loadBootstrap();
  }, [loadBootstrap]);

  const has = useCallback(
    (permission: string) => {
      if (!user) return false;
      if (user.role === 'admin') return true;
      return user.permissions.includes(permission);
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      bootstrap,
      loading,
      orgName,
      googleClientId,
      login,
      loginWithGoogle,
      logout,
      refresh,
      refreshBootstrap: async () => {
        await loadBootstrap();
      },
      has,
    }),
    [user, bootstrap, loading, orgName, googleClientId, login, loginWithGoogle, logout, refresh, loadBootstrap, has],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
