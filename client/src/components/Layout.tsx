import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Building2,
  ChevronDown,
  CircleHelp,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  ReceiptText,
  Search,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorDetails } from '../lib/api';
import { cx, formatDate } from '../lib/format';
import { findNavTitle, NAV_SECTIONS } from '../lib/nav';
import { Avatar, Button, Field, Input, Modal } from './ui';
import GuideDrawer from './GuideDrawer';
import SearchPalette from './SearchPalette';

function SidebarBody({
  onNavigate,
  onOpenGuide,
}: {
  onNavigate?: () => void;
  onOpenGuide: () => void;
}) {
  const { has, user, orgName, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center gap-3 px-5 pt-[env(safe-area-inset-top)] lg:pt-0">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-600/25">
          <Building2 className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold leading-tight tracking-tight text-slate-900">
            {orgName}
          </p>
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-400">
            Contribution Management
          </p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {NAV_SECTIONS.map((section) => {
          const items = section.items.filter((item) => has(item.permission));
          if (!items.length) return null;
          return (
            <div key={section.title} className="mb-5">
              <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                {section.title}
              </p>
              <div className="space-y-0.5">
                {items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cx(
                        'group relative flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition lg:min-h-9',
                        isActive
                          ? 'bg-indigo-50 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-100'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive ? (
                          <span
                            className="absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-indigo-600"
                            aria-hidden="true"
                          />
                        ) : null}
                        <item.icon
                          className={cx(
                            'h-4 w-4 shrink-0 transition',
                            isActive ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-600',
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-slate-100 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pb-3">
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            onOpenGuide();
          }}
          className="mb-2 flex min-h-12 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
            <BookOpen className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate">Help &amp; Guide</span>
            <span className="block truncate text-[11px] font-normal text-slate-400">
              How to use this system
            </span>
          </span>
        </button>
        <div className="flex items-center gap-2.5 rounded-xl px-2 py-1">
          <Avatar name={user?.fullName ?? 'User'} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-slate-800">{user?.fullName}</p>
            <p className="truncate text-[11px] text-slate-400">{user?.roleLabel}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function BottomNav({ onMore }: { onMore: () => void }) {
  const { has } = useAuth();
  const location = useLocation();

  const items = [
    { to: '/', label: 'Home', icon: LayoutDashboard, permission: 'dashboard.view', end: true },
    { to: '/students', label: 'Students', icon: Users, permission: 'students.view', end: false },
    { to: '/collect', label: 'Collect', icon: Wallet, permission: 'payments.create', end: false },
    { to: '/receipts', label: 'Receipts', icon: ReceiptText, permission: 'receipts.view', end: false },
  ].filter((item) => has(item.permission));

  const isItemActive = (item: (typeof items)[number]) =>
    item.end
      ? location.pathname === item.to
      : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);

  const moreActive = !items.some(isItemActive);

  return (
    <nav
      className="mobile-bottom-nav no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white/95 shadow-[0_-4px_16px_-8px_rgba(15,23,42,0.12)] backdrop-blur-md lg:hidden"
      aria-label="Primary"
    >
      <div className="tabbar-safe mx-auto flex max-w-lg items-stretch justify-around px-1 pt-1">
        {items.map((item) => {
          const active = isItemActive(item);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={cx(
                'flex min-h-[54px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-medium transition',
                active ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-slate-500 active:bg-slate-100',
              )}
            >
              <item.icon className={cx('h-5 w-5', active ? 'text-indigo-600' : 'text-slate-400')} />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={onMore}
          className={cx(
            'flex min-h-[54px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-medium transition',
            moreActive ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-slate-500 active:bg-slate-100',
          )}
          aria-label="More navigation"
        >
          <MoreHorizontal className={cx('h-5 w-5', moreActive ? 'text-indigo-600' : 'text-slate-400')} />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
}

function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirm('');
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    if (newPassword.length < 12) {
      setError('New password must be at least 12 characters.');
      return;
    }
    if (newPassword !== confirm) {
      setError('The new passwords do not match.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      toast.success('Password updated', 'Use your new password next time you sign in.');
      onClose();
    } catch (err) {
      setError(errorDetails(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Change password"
      description="Choose a new password for your account."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            Update password
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Current password" required htmlFor="current-password">
          <Input
            id="current-password"
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            autoComplete="current-password"
          />
        </Field>
        <Field label="New password" required hint="At least 12 characters." htmlFor="new-password">
          <Input
            id="new-password"
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            autoComplete="new-password"
          />
        </Field>
        <Field label="Confirm new password" required htmlFor="confirm-password" error={error}>
          <Input
            id="confirm-password"
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            autoComplete="new-password"
            invalid={Boolean(error)}
          />
        </Field>
      </div>
    </Modal>
  );
}

export default function Layout() {
  const { user, bootstrap } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const openGuide = useCallback(() => {
    setSearchOpen(false);
    setMenuOpen(false);
    setGuideOpen(true);
  }, []);
  const closeGuide = useCallback(() => setGuideOpen(false), []);

  useEffect(() => {
    const viewport = window.visualViewport;
    let fullHeight = Math.max(window.innerHeight, viewport?.height ?? 0);
    let keyboardOpen = false;

    const updateKeyboardState = () => {
      const active = document.activeElement;
      const isEditing =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement;
      const viewportHeight = viewport?.height ?? window.innerHeight;
      if (!isEditing && viewportHeight >= fullHeight * 0.85) fullHeight = viewportHeight;
      const nextOpen = isEditing && viewportHeight < fullHeight * 0.78;
      if (nextOpen === keyboardOpen) return;
      keyboardOpen = nextOpen;
      document.body.classList.toggle('keyboard-open', keyboardOpen);
      if (keyboardOpen) {
        window.setTimeout(() => {
          const focused = document.activeElement;
          if (focused instanceof HTMLElement) focused.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }, 80);
      }
    };

    const handleFocusOut = () => window.setTimeout(updateKeyboardState, 0);
    document.addEventListener('focusin', updateKeyboardState);
    document.addEventListener('focusout', handleFocusOut);
    viewport?.addEventListener('resize', updateKeyboardState);
    window.addEventListener('resize', updateKeyboardState);
    return () => {
      document.removeEventListener('focusin', updateKeyboardState);
      document.removeEventListener('focusout', handleFocusOut);
      viewport?.removeEventListener('resize', updateKeyboardState);
      window.removeEventListener('resize', updateKeyboardState);
      document.body.classList.remove('keyboard-open');
    };
  }, []);
  const menuRef = useRef<HTMLDivElement>(null);

  const pageTitle = findNavTitle(location.pathname);

  useEffect(() => {
    setMobileOpen(false);
    setMenuOpen(false);
    setGuideOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  return (
    <div className="min-h-screen bg-slate-50">
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-slate-200/80 bg-white lg:block">
        <SidebarBody onOpenGuide={openGuide} />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="animate-fade-in absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
            role="presentation"
          />
          <aside className="animate-slide-up absolute inset-y-0 left-0 w-[86vw] max-w-[300px] border-r border-slate-200 bg-white shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-2 top-3 inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
            <SidebarBody onNavigate={() => setMobileOpen(false)} onOpenGuide={openGuide} />
          </aside>
        </div>
      ) : null}

      <div className="min-w-0 lg:pl-[264px]">
        <header className="mobile-app-header no-print sticky top-0 z-20 border-b border-slate-200/70 bg-white/85 backdrop-blur-md">
          <div className="flex items-center gap-1 px-1.5 pt-[env(safe-area-inset-top)] sm:h-16 sm:gap-2 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="-ml-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold tracking-tight text-slate-900">
                {pageTitle}
              </p>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                {bootstrap?.today ? formatDate(bootstrap.today) : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden h-9 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm text-slate-400 transition hover:border-slate-300 hover:bg-white hover:text-slate-600 sm:flex sm:w-64"
            >
              <Search className="h-4 w-4" />
              <span className="flex-1 text-left">Search…</span>
              <span className="kbd">Ctrl K</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 sm:hidden"
              aria-label="Search"
            >
              <Search className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={openGuide}
              className="hidden h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-medium text-slate-600 transition hover:border-slate-300 hover:bg-white hover:text-slate-900 sm:inline-flex"
              title="Open user guide"
            >
              <CircleHelp className="h-4 w-4" />
              <span>Guide</span>
            </button>

            <div className="relative shrink-0" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((value) => !value)}
                className="inline-flex h-11 items-center gap-2 rounded-xl p-1 pr-1.5 transition hover:bg-slate-100"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                <Avatar name={user?.fullName ?? 'User'} size="sm" />
                <span className="hidden max-w-[130px] truncate text-[13px] font-medium text-slate-700 md:block">
                  {user?.fullName}
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 md:block" />
              </button>

              {menuOpen ? (
                <div
                  role="menu"
                  className="animate-slide-up absolute right-0 top-12 w-60 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
                >
                  <div className="border-b border-slate-100 px-4 py-3">
                    <p className="truncate text-sm font-semibold text-slate-900">{user?.fullName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {user?.roleLabel} · @{user?.username}
                    </p>
                  </div>
                  <div className="p-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setPasswordOpen(true);
                      }}
                      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                    >
                      <KeyRound className="h-4 w-4 text-slate-400" />
                      Change password
                    </button>
                    <LogoutButton />
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="app-shell-main mx-auto w-full min-w-0 max-w-[1500px] px-3 py-4 sm:px-6 sm:py-5 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>

      <BottomNav onMore={() => setMobileOpen(true)} />

      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      <GuideDrawer open={guideOpen} onClose={closeGuide} />
      <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </div>
  );
}

function LogoutButton() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={async () => {
        await logout();
        navigate('/login', { replace: true });
      }}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-rose-600 transition hover:bg-rose-50"
    >
      <LogOut className="h-4 w-4" />
      Sign out
    </button>
  );
}
