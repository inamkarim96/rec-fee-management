import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../lib/api';
import type { Bootstrap, User } from '../lib/types';

interface AuthContextValue {
  user: User | null;
  bootstrap: Bootstrap | null;
  loading: boolean;
  orgName: string;
  login: (username: string, password: string) => Promise<User>;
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
  const [loading, setLoading] = useState(true);

  const loadBootstrap = useCallback(async () => {
    const data = await api<Bootstrap>('/meta/bootstrap');
    setBootstrap(data);
    if (data.orgName) setOrgName(data.orgName);
    return data;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const publicMeta = await api<{ orgName: string }>('/meta/public');
        if (!cancelled && publicMeta.orgName) setOrgName(publicMeta.orgName);
      } catch {
        // The API may be starting; the sign-in screen still works with defaults.
      }
      try {
        const me = await api<{ user: User }>('/auth/me');
        if (cancelled) return;
        setUser(me.user);
        await loadBootstrap();
      } catch {
        if (!cancelled) {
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
      login,
      logout,
      refresh,
      refreshBootstrap: async () => {
        await loadBootstrap();
      },
      has,
    }),
    [user, bootstrap, loading, orgName, login, logout, refresh, loadBootstrap, has],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
