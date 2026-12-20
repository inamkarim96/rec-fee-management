import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, errorDetails } from '../lib/api';
import { firstAllowedPath } from '../lib/nav';
import { Button, Field, Input } from '../components/ui';

function formatRetry(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: Record<string, string | number>,
          ) => void;
        };
      };
    };
  }
}

export default function LoginPage() {
  const { user, login, loginWithGoogle, googleClientId, orgName, has } = useAuth();
  const navigate = useNavigate();
  const googleButtonRef = useRef<HTMLDivElement>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [googleWidth, setGoogleWidth] = useState(0);

  // Keep the Google Sign-In button inside narrow phone viewports (it clips at 340px).
  useEffect(() => {
    if (!googleClientId || user) return;
    const node = googleButtonRef.current;
    if (!node) return;
    const measure = () => {
      const available = Math.floor(node.clientWidth || 0);
      if (available <= 0) return;
      const next = Math.min(340, Math.max(200, available));
      setGoogleWidth((prev) => (prev === next ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [googleClientId, user]);

  useEffect(() => {
    if (!lockedUntil) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [lockedUntil]);

  const lockRemaining = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - nowTick) / 1000)) : 0;
  useEffect(() => {
    if (lockedUntil && lockRemaining <= 0) {
      setLockedUntil(null);
      setError(null);
    }
  }, [lockedUntil, lockRemaining]);

  const handleLoginError = (err: unknown) => {
    if (
      err instanceof ApiError &&
      err.code === 'ACCOUNT_TEMPORARILY_BLOCKED' &&
      err.retryAfterSeconds
    ) {
      setLockedUntil(Date.now() + err.retryAfterSeconds * 1000);
      setNowTick(Date.now());
      return;
    }
    setError(errorDetails(err));
  };

  useEffect(() => {
    if (!googleClientId || user) return;
    let cancelled = false;
    const renderGoogle = () => {
      if (cancelled || !googleButtonRef.current) return;
      const gsi = window.google?.accounts?.id;
      if (!gsi) return;
      const containerWidth = Math.floor(googleButtonRef.current.clientWidth || 0);
      const width = Math.min(340, Math.max(200, googleWidth || containerWidth || 340));
      googleButtonRef.current.innerHTML = '';
      gsi.initialize({
        client_id: googleClientId,
        callback: async (response) => {
          if (!response?.credential) return;
          setLoading(true);
          setError(null);
          try {
            await loginWithGoogle(response.credential);
            navigate('/', { replace: true });
          } catch (err) {
            if (
              err instanceof ApiError &&
              err.code === 'ACCOUNT_TEMPORARILY_BLOCKED' &&
              err.retryAfterSeconds
            ) {
              setLockedUntil(Date.now() + err.retryAfterSeconds * 1000);
              setNowTick(Date.now());
            } else {
              setError(errorDetails(err));
            }
          } finally {
            setLoading(false);
          }
        },
      });
      gsi.renderButton(googleButtonRef.current, {
        theme: 'outline',
        size: 'large',
        width,
        text: 'signin_with',
      });
    };

    if (window.google?.accounts?.id) {
      renderGoogle();
      return () => {
        cancelled = true;
      };
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    if (existingScript) {
      existingScript.addEventListener('load', renderGoogle);
      return () => {
        cancelled = true;
        existingScript.removeEventListener('load', renderGoogle);
      };
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.addEventListener('load', renderGoogle);
    document.head.appendChild(script);
    return () => {
      cancelled = true;
      script.removeEventListener('load', renderGoogle);
    };
  }, [googleClientId, googleWidth, loginWithGoogle, navigate, user]);

  if (user) return <Navigate to={firstAllowedPath(has)} replace />;

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await login(username.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      handleLoginError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-slate-50">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_-10%,rgba(99,102,241,0.12),transparent_55%)]" />

      <div className="relative flex flex-1 items-center justify-center px-4 py-8 sm:px-8 sm:py-10">
        <div className="w-full min-w-0 max-w-sm">
          <div className="mb-9 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-600/25">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight text-slate-900">{orgName}</p>
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">
                Contribution Management System
              </p>
            </div>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Welcome back</h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Sign in to manage student contributions and collections.
          </p>

          {googleClientId ? (
            <div className="mt-6">
              <div ref={googleButtonRef} className="flex min-h-[44px] w-full min-w-0 max-w-full justify-center overflow-hidden" />
              <div className="relative my-5 flex items-center">
                <div className="flex-1 border-t border-slate-200" />
                <span className="px-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Or sign in with username
                </span>
                <div className="flex-1 border-t border-slate-200" />
              </div>
            </div>
          ) : null}

          <form onSubmit={submit} className={googleClientId ? 'space-y-4' : 'mt-8 space-y-4'}>
            <Field label="Username" required htmlFor="login-username">
              <div className="relative">
                <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="login-username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="e.g. admin"
                  autoComplete="username"
                  autoFocus
                  className="pl-10"
                />
              </div>
            </Field>

            {lockRemaining > 0 ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
                Too many failed sign-in attempts. This account or network is temporarily blocked.
                Try again in <strong>{formatRetry(lockRemaining)}</strong>.
              </div>
            ) : null}
            <Field label="Password" required htmlFor="login-password" error={lockRemaining > 0 ? null : error}>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="pl-10 pr-12"
                  invalid={Boolean(error)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-0 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:text-slate-600 sm:right-1"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              loading={loading}
              disabled={lockRemaining > 0}
            >
              Sign in
              {!loading ? <ArrowRight className="h-4 w-4" /> : null}
            </Button>
          </form>

          <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Administrator access
            </p>
            <p className="mt-2.5 text-sm text-slate-600">
              Use the administrator credentials configured for this deployment.
            </p>
          </div>

          <p className="mt-6 text-center text-xs text-slate-400">
            Protected by role-based access control and audit logging.
          </p>
        </div>
      </div>

      <p className="relative px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center text-xs text-slate-400">
        © {new Date().getFullYear()} {orgName}. All financial records are preserved.
      </p>
    </div>
  );
}
