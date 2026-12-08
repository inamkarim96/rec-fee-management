import { Link } from 'react-router-dom';
import { ArrowLeft, Compass, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { firstAllowedPath } from '../lib/nav';
import { Button } from '../components/ui';

export function ForbiddenPage() {
  const { has, user } = useAuth();
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
        <ShieldAlert className="h-7 w-7" />
      </span>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">Access restricted</h1>
      <p className="mt-1.5 max-w-md text-sm text-slate-500">
        {user ? `Your role (${user.roleLabel}) does not include permission for this page.` : 'You do not have permission to view this page.'}{' '}
        Ask an administrator if you believe you should have access.
      </p>
      <div className="mt-5 flex items-center gap-2">
        <Link to={firstAllowedPath(has)}>
          <Button variant="primary" icon={<ArrowLeft className="h-4 w-4" />}>
            Go to my dashboard
          </Button>
        </Link>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  const { has, user } = useAuth();
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
        <Compass className="h-7 w-7" />
      </span>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">Page not found</h1>
      <p className="mt-1.5 max-w-md text-sm text-slate-500">
        The page you are looking for does not exist, or the link may be out of date.
      </p>
      <div className="mt-5">
        <Link to={user ? firstAllowedPath(has) : '/login'}>
          <Button variant="primary" icon={<ArrowLeft className="h-4 w-4" />}>
            {user ? 'Back to dashboard' : 'Go to sign in'}
          </Button>
        </Link>
      </div>
    </div>
  );
}
