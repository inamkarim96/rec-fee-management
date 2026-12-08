import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Building2,
  Eye,
  EyeOff,
  LockKeyhole,
  ShieldCheck,
  UserRound,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { errorDetails } from '../lib/api';
import { firstAllowedPath } from '../lib/nav';
import { Button, Field, Input } from '../components/ui';

const DEMO = [
  { username: 'admin', password: 'admin123', label: 'Administrator', hint: 'Full access' },
  { username: 'accountant', password: 'accountant123', label: 'Accountant', hint: 'Collection & reports' },
  { username: 'viewer', password: 'viewer123', label: 'Report viewer', hint: 'Read-only' },
];

export default function LoginPage() {
  const { user, login, orgName, has } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
      setError(errorDetails(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-slate-950 p-10 text-white lg:flex xl:p-14">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-indigo-600/25 blur-3xl" />
        <div className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-violet-600/20 blur-3xl" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(99,102,241,0.16),transparent_55%)]" />

        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-900/40">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight">{orgName}</p>
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
                Fee Management System
              </p>
            </div>
          </div>

          <h1 className="mt-16 max-w-md text-[40px] font-semibold leading-[1.1] tracking-tight">
            Fee collection,
            <br />
            <span className="bg-gradient-to-r from-indigo-300 to-violet-300 bg-clip-text text-transparent">
              without the paperwork.
            </span>
          </h1>
          <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-slate-400">
            Record payments, print receipts, track outstanding balances and produce board-ready reports
            — all from one secure workspace.
          </p>

          <div className="mt-10 grid max-w-md gap-3">
            {[
              { icon: Wallet, title: 'Fast fee entry', text: 'Monthly or per-class-day fees calculated automatically.' },
              { icon: ShieldCheck, title: 'Audit-safe records', text: 'Corrections and reversals never delete history.' },
              { icon: BarChart3, title: 'Reports in seconds', text: 'Daily, monthly and class-wise — export to PDF, Excel or CSV.' },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-indigo-200">
                  <item.icon className="h-4.5 w-4.5" />
                </span>
                <div>
                  <p className="text-sm font-medium text-white">{item.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{item.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="relative text-xs text-slate-500">
          © {new Date().getFullYear()} {orgName}. All financial records are preserved.
        </p>
      </div>

      <div className="flex w-full flex-col justify-center px-5 py-10 sm:px-10 lg:w-1/2 xl:px-20">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">{orgName}</p>
                <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">
                  Fee Management
                </p>
              </div>
            </div>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Welcome back</h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Sign in to manage student fees and collections.
          </p>

          <form onSubmit={submit} className="mt-8 space-y-4">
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

            <Field label="Password" required htmlFor="login-password" error={error}>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="pl-10 pr-10"
                  invalid={Boolean(error)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:text-slate-600"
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
            >
              Sign in
              {!loading ? <ArrowRight className="h-4 w-4" /> : null}
            </Button>
          </form>

          <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Demo accounts
            </p>
            <div className="mt-2.5 space-y-1">
              {DEMO.map((account) => (
                <button
                  key={account.username}
                  type="button"
                  onClick={() => {
                    setUsername(account.username);
                    setPassword(account.password);
                    setError(null);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-slate-50"
                >
                  <span>
                    <span className="text-sm font-medium text-slate-800">{account.label}</span>
                    <span className="ml-2 text-xs text-slate-400">{account.hint}</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {account.username} / {account.password}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-slate-400">
            Protected by role-based access control and audit logging.
          </p>
        </div>
      </div>
    </div>
  );
}
