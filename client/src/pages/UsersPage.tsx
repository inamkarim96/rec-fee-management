import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  KeyRound,
  Pencil,
  Plus,
  ShieldCheck,
  UserCog,
  UserRound,
  UserX,
} from 'lucide-react';
import { api, errorDetails, qs, useApi, useDebounced } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { cx, formatDateTime, statusLabel } from '../lib/format';
import type { Paged, PermissionInfo, Role } from '../lib/types';
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  TableSkeleton,
  Tabs,
} from '../components/ui';
import { DataTable, type DataTableColumn } from '../components/DataTable';

interface UserRow {
  id: number;
  username: string;
  fullName: string;
  email?: string | null;
  authProvider?: 'local' | 'google' | 'both' | string;
  superAdminApproved?: boolean;
  isSuperAdmin?: boolean;
  roleId: number;
  role: string;
  roleLabel: string;
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

interface UsersResponse extends Paged<UserRow> {
  googleUsersCount?: number;
  maxGoogleUsers?: number;
  adminGmailConfigured?: boolean;
  canApproveExtraGmail?: boolean;
}

interface LockoutRow {
  id: number;
  keyType: 'username' | 'email' | 'ip' | string;
  keyValue: string;
  failedCount: number;
  lastFailedAt: string | null;
  lockedUntil: string | null;
  lockCount: number;
  locked: boolean;
}

export default function UsersPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<'users' | 'roles' | 'security'>('users');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const debounced = useDebounced(search, 300);
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [resetting, setResetting] = useState<UserRow | null>(null);
  const [deactivating, setDeactivating] = useState<UserRow | null>(null);
  const [savingDeactivate, setSavingDeactivate] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debounced]);

  const users = useApi<UsersResponse>(`/users${qs({ search: debounced, status, page, pageSize: 20 })}`);
  const roles = useApi<{ roles: Role[]; permissions: PermissionInfo[] }>('/roles');
  const lockouts = useApi<{ rows: LockoutRow[] }>(
    tab === 'security' ? '/users/login-lockouts?status=locked' : null,
  );

  const deactivate = async () => {
    if (!deactivating) return;
    setSavingDeactivate(true);
    try {
      await api(`/users/${deactivating.id}`, { method: 'DELETE', body: JSON.stringify({}) });
      toast.success('User deactivated', `${deactivating.fullName} can no longer sign in.`);
      setDeactivating(null);
      users.refetch();
    } catch (err) {
      toast.error('Could not deactivate user', errorDetails(err));
    } finally {
      setSavingDeactivate(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Users & roles"
        subtitle="Manage who can sign in and exactly what they are allowed to do."
        actions={
          <Button
            variant="primary"
            icon={<Plus className="h-4 w-4" />}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            Add user
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-xs leading-relaxed text-indigo-800">
        <span>
            Administrators and the Super Admin always have full access. The Super Admin can promote another member to
            Administrator and can grant <strong>Manage users &amp; role permissions</strong> to other roles so they can
            manage accounts and permissions.
        </span>
        {users.data?.maxGoogleUsers != null ? (
          <Badge tone={(users.data.googleUsersCount ?? 0) >= users.data.maxGoogleUsers ? 'amber' : 'indigo'}>
            {users.data.googleUsersCount ?? 0} / {users.data.maxGoogleUsers} Gmail accounts
          </Badge>
        ) : null}
      </div>

      <div className="mb-5">
        <Tabs
          items={[
            { key: 'users', label: 'Users', count: users.data?.total },
            { key: 'roles', label: 'Roles & permissions', count: roles.data?.roles.length },
            { key: 'security', label: 'Login security', count: lockouts.data?.rows.length },
          ]}
          value={tab}
          onChange={(value) => setTab(value as 'users' | 'roles' | 'security')}
        />
      </div>

      {tab === 'users' ? (
        <>
          <div className="card mb-4 p-3">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_190px]">
              <SearchInput value={search} onChange={setSearch} placeholder="Search by username or full name…" />
              <Select
                aria-label="Filter users by status"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as 'active' | 'inactive' | 'all');
                  setPage(1);
                }}
              >
                <option value="active">Active users</option>
                <option value="inactive">Inactive users</option>
                <option value="all">All users</option>
              </Select>
            </div>
          </div>

          <div className="card overflow-hidden">
            {users.loading && !users.data ? (
              <TableSkeleton rows={5} cols={6} />
            ) : users.error && !users.data ? (
              <div className="p-4">
                <ErrorState message={users.error} onRetry={users.refetch} />
              </div>
            ) : !users.data || users.data.rows.length === 0 ? (
              <EmptyState icon={UserRound} title="No users found" description="Add a user to give someone access." />
            ) : (
              <>
                <DataTable
                  rows={users.data.rows}
                  rowKey={(row) => row.id}
                  columns={userColumns({
                    currentUserId: user?.id ?? null,
                    canManageAdmins: Boolean(user?.isSuperAdmin),
                    onEdit: (row) => {
                      setEditing(row);
                      setFormOpen(true);
                    },
                    onReset: (row) => setResetting(row),
                    onDeactivate: (row) => setDeactivating(row),
                  })}
                />
                <Pagination
                  page={users.data.page}
                  totalPages={users.data.totalPages}
                  total={users.data.total}
                  pageSize={users.data.pageSize}
                  onPageChange={setPage}
                  label="users"
                />
              </>
            )}
          </div>
        </>
      ) : tab === 'roles' ? (
        <div>
          {roles.loading && !roles.data ? (
            <div className="card p-8 text-center text-sm text-slate-400">Loading roles…</div>
          ) : roles.error && !roles.data ? (
            <ErrorState message={roles.error} onRetry={roles.refetch} />
          ) : roles.data ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {roles.data.roles.map((role) => (
                <div key={role.id} className="card p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', role.name === 'admin' ? 'bg-violet-50 text-violet-600' : 'bg-indigo-50 text-indigo-600')}>
                        <ShieldCheck className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900" title={role.label}>{role.label}</p>
                        <p className="text-[11px] text-slate-400">{role.userCount} active users</p>
                      </div>
                    </div>
                    {role.immutable ? <Badge tone="violet" className="shrink-0">Full access</Badge> : null}
                  </div>
                  <p className="mt-3 min-h-[36px] text-xs leading-relaxed text-slate-500">
                    {role.description || 'No description.'}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <span className="text-[11px] font-medium text-slate-500">
                      {role.permissions.length} permissions
                    </span>
                    {role.immutable ? (
                      <span className="text-[11px] text-slate-400">Always full access</span>
                    ) : (
                      <Button size="sm" variant="secondary" icon={<UserCog className="h-3.5 w-3.5" />} onClick={() => setEditingRole(role)}>
                        Edit permissions
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          <div className="mt-5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs leading-relaxed text-slate-500">
            <strong className="text-slate-700">Correction and reversal rights</strong> are controlled here.
            Grant <span className="font-mono text-[11px]">payments.reverse</span> or{' '}
            <span className="font-mono text-[11px]">payments.correct</span> to a role to allow those actions.
            Administrators always have full access. Only the Super Admin can grant{' '}
            <span className="font-mono text-[11px]">users.manage</span> or assign the Administrator role.
          </div>
        </div>
      ) : (
        <LoginSecurityPanel
          rows={lockouts.data?.rows ?? []}
          loading={lockouts.loading}
          error={lockouts.error}
          onRetry={lockouts.refetch}
          onUnlocked={lockouts.refetch}
        />
      )}

      <UserFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        user={editing}
        roles={roles.data?.roles ?? []}
        googleUsersCount={users.data?.googleUsersCount ?? 0}
        maxGoogleUsers={users.data?.maxGoogleUsers ?? 4}
        canApproveExtraGmail={Boolean(users.data?.canApproveExtraGmail)}
        onSaved={() => users.refetch()}
      />
      <ResetPasswordModal
        user={resetting}
        onClose={() => setResetting(null)}
      />
      <RolePermissionsModal
        role={editingRole}
        permissions={roles.data?.permissions ?? []}
        onClose={() => setEditingRole(null)}
        onSaved={() => {
          roles.refetch();
          users.refetch();
        }}
      />
      <ConfirmDialog
        open={Boolean(deactivating)}
        onClose={() => setDeactivating(null)}
        onConfirm={deactivate}
        title="Deactivate user"
        description={
          <span>
            Deactivate <strong>{deactivating?.fullName}</strong>? Their sessions will be revoked and they
            will no longer be able to sign in. Historical audit entries are retained.
          </span>
        }
        confirmLabel="Deactivate"
        tone="danger"
        loading={savingDeactivate}
      />
    </div>
  );
}

function LoginSecurityPanel({
  rows,
  loading,
  error,
  onRetry,
  onUnlocked,
}: {
  rows: LockoutRow[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onUnlocked: () => void;
}) {
  const toast = useToast();
  const [unlockingId, setUnlockingId] = useState<number | null>(null);

  const unlock = async (row: LockoutRow) => {
    setUnlockingId(row.id);
    try {
      await api(`/users/login-lockouts/${row.id}/unlock`, { method: 'POST', body: JSON.stringify({}) });
      toast.success('Access restored', `${row.keyType}: ${row.keyValue} can sign in again.`);
      onUnlocked();
    } catch (err) {
      toast.error('Could not unlock', errorDetails(err));
    } finally {
      setUnlockingId(null);
    }
  };

  if (loading && !rows.length) {
    return <div className="card p-8 text-center text-sm text-slate-400">Loading login security…</div>;
  }
  if (error && !rows.length) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }

  return (
    <div>
      <div className="mb-4 rounded-xl border border-amber-100 bg-amber-50/70 px-4 py-3 text-xs leading-relaxed text-amber-800">
        Accounts, Gmail addresses and IP addresses are blocked after repeated failed or unauthorized sign-in attempts.
        Unlock a record to reset its failure counter and allow sign-in again.
      </div>
      <div className="card overflow-hidden">
        {!rows.length ? (
          <EmptyState
            icon={ShieldCheck}
            title="No active blocks"
            description="There are currently no blocked accounts or networks."
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {rows.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge tone="rose" className="shrink-0">{row.keyType}</Badge>
                    <span className="min-w-0 truncate font-mono text-sm text-slate-800">{row.keyValue}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Blocked until {row.lockedUntil ? formatDateTime(row.lockedUntil) : '—'}
                    {' · '}
                    {row.lockCount} block{row.lockCount === 1 ? '' : 's'}
                    {row.lastFailedAt ? ` · last attempt ${formatDateTime(row.lastFailedAt)}` : ''}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={unlockingId === row.id}
                  onClick={() => unlock(row)}
                >
                  Unlock
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function userColumns({
  currentUserId,
  canManageAdmins,
  onEdit,
  onReset,
  onDeactivate,
}: {
  currentUserId: number | null;
  canManageAdmins: boolean;
  onEdit: (row: UserRow) => void;
  onReset: (row: UserRow) => void;
  onDeactivate: (row: UserRow) => void;
}): DataTableColumn<UserRow>[] {
  return [
    {
      key: 'user',
      header: 'User',
      primary: true,
      cell: (row) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={row.fullName} size="sm" />
          <div className="min-w-0">
            <p className="break-words font-medium text-slate-900">
              {row.fullName}
              {row.isSuperAdmin ? (
                <Badge tone="violet" className="ml-2">
                  Super Admin
                </Badge>
              ) : null}
              {row.id === currentUserId ? (
                <Badge tone="indigo" className="ml-2">
                  You
                </Badge>
              ) : null}
            </p>
            <p className="truncate text-[11px] text-slate-400">
              @{row.username}
              {row.email ? ` · ${row.email}` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      cell: (row) => (
        <Badge tone={row.role === 'admin' ? 'violet' : row.role === 'accountant' ? 'indigo' : 'slate'}>
          {row.roleLabel}
        </Badge>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      highlight: true,
      cell: (row) => (
        <StatusBadge status={row.active ? 'active' : 'inactive'} label={row.active ? 'Active' : 'Inactive'} />
      ),
    },
    {
      key: 'lastSignIn',
      header: 'Last sign-in',
      showFrom: 'md',
      cell: (row) => (
        <span className="text-xs text-slate-500">
          {row.lastLoginAt ? formatDateTime(row.lastLoginAt) : 'Never'}
        </span>
      ),
    },
    {
      key: 'created',
      header: 'Created',
      showFrom: 'lg',
      hideOnMobile: true,
      cell: (row) => <span className="text-xs text-slate-500">{formatDateTime(row.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      srOnlyHeader: true,
      cell: (row) => {
        const protectedAdmin = row.role === 'admin' && !canManageAdmins && row.id !== currentUserId;
        return (
        <div className="flex items-center justify-end gap-1">
          {!protectedAdmin ? (
            <>
              <IconButton label="Edit user" icon={Pencil} variant="secondary" onClick={() => onEdit(row)} />
              <IconButton label="Reset password" icon={KeyRound} variant="secondary" onClick={() => onReset(row)} />
              {row.id !== currentUserId && row.active && !row.isSuperAdmin ? (
                <IconButton label="Deactivate user" icon={UserX} variant="danger" onClick={() => onDeactivate(row)} />
              ) : null}
            </>
          ) : (
            <span className="pr-1 text-[11px] text-slate-400">Super Admin only</span>
          )}
        </div>
        );
      },
    },
  ];
}

/* -------------------------------------------------------------------------- */
/* User form                                                                  */
/* -------------------------------------------------------------------------- */

function UserFormModal({
  open,
  onClose,
  user,
  roles,
  googleUsersCount,
  maxGoogleUsers,
  canApproveExtraGmail,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  user: UserRow | null;
  roles: Role[];
  googleUsersCount: number;
  maxGoogleUsers: number;
  canApproveExtraGmail: boolean;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { user: currentUser } = useAuth();
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState('');
  const [active, setActive] = useState(true);
  const [superAdminApproved, setSuperAdminApproved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canAssignAdmin = Boolean(currentUser?.isSuperAdmin);
  const selectableRoles = roles.filter(
    (role) => role.name !== 'admin' || canAssignAdmin || user?.role === 'admin',
  );

  useEffect(() => {
    if (!open) return;
    setUsername(user?.username ?? '');
    setFullName(user?.fullName ?? '');
    setEmail(user?.email ?? '');
    setPassword('');
    setRoleId(
      String(
        user?.roleId ??
          selectableRoles.find((role) => role.name === 'accountant')?.id ??
          selectableRoles.find((role) => role.name !== 'admin')?.id ??
          selectableRoles[0]?.id ??
          '',
      ),
    );
    setActive(user?.active ?? true);
    setSuperAdminApproved(false);
    setError(null);
  }, [open, user, roles]);

  const addsNewGmailSlot = Boolean(email.trim()) && !user?.email;
  const atGmailLimit = googleUsersCount >= maxGoogleUsers && addsNewGmailSlot;

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      if (user) {
        await api(`/users/${user.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            username: username.trim(),
            fullName: fullName.trim(),
            email: email.trim() || null,
            roleId: Number(roleId),
            active,
            superAdminApproved: atGmailLimit ? superAdminApproved : undefined,
          }),
        });
        toast.success('User updated', `${fullName} was saved.`);
      } else {
        await api('/users', {
          method: 'POST',
          body: JSON.stringify({
            username: username.trim(),
            fullName: fullName.trim(),
            email: email.trim() || null,
            password: password || null,
            roleId: Number(roleId),
            active,
            superAdminApproved: atGmailLimit ? superAdminApproved : undefined,
          }),
        });
        toast.success('User created', `${fullName} can now sign in.`);
      }
      onSaved();
      onClose();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      toast.error('Could not save user', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={user ? 'Edit user' : 'Add user'}
      description={
        user
          ? `Update ${user.fullName}'s account, Gmail sign-in access, and role.`
          : 'Create an account with Gmail sign-in access and/or an initial password.'
      }
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            {user ? 'Save changes' : 'Create user'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Full name" required error={error} htmlFor="user-fullname">
          <Input id="user-fullname" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="e.g. Ayesha Khan" autoFocus />
        </Field>
        <Field label="Username" required htmlFor="user-username">
          <Input id="user-username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="e.g. ayesha.khan" autoComplete="off" />
        </Field>
        <Field
          label="Gmail address (Google Sign-In)"
          hint={`Administrator-configured limit: ${googleUsersCount}/${maxGoogleUsers} Gmail accounts used.`}
          htmlFor="user-email"
        >
          <Input
            id="user-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="staff@gmail.com"
            disabled={Boolean(user?.isSuperAdmin)}
            autoComplete="off"
          />
        </Field>
        {atGmailLimit ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
            <p className="font-medium">
              {maxGoogleUsers}-Gmail limit reached ({googleUsersCount}/{maxGoogleUsers}).
            </p>
            {canApproveExtraGmail ? (
              <label className="mt-2 flex cursor-pointer items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={superAdminApproved}
                  onChange={(event) => setSuperAdminApproved(event.target.checked)}
                  className="h-3.5 w-3.5 rounded border-amber-400"
                />
                Super Admin approval: allow adding extra Gmail
              </label>
            ) : (
              <p className="mt-1">
                Additional Gmail accounts are blocked until approved by the Super Admin.
              </p>
            )}
          </div>
        ) : null}
        {!user ? (
          <Field
            label="Initial password"
            required={!email.trim()}
            hint={email.trim() ? 'Optional for Gmail sign-in; min 12 chars if set.' : 'At least 12 characters.'}
            htmlFor="user-password"
          >
            <Input id="user-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
          </Field>
        ) : null}
        <Field label="Role" required htmlFor="user-role">
          <Select
            id="user-role"
            value={roleId}
            onChange={(event) => setRoleId(event.target.value)}
            disabled={Boolean(user?.isSuperAdmin) || selectableRoles.length === 0}
            aria-describedby="user-role-help"
          >
            {selectableRoles.length === 0 ? <option value="">No roles available</option> : null}
            {selectableRoles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.label}
              </option>
            ))}
          </Select>
          {selectableRoles.length === 0 ? (
            <p id="user-role-help" className="mt-1.5 text-xs text-rose-600">
              No assignable roles are available. Add or configure a role in the Roles &amp; permissions
              tab before creating the account.
            </p>
          ) : null}
        </Field>
        <Field label="Account status" htmlFor="user-active">
          <Select id="user-active" value={active ? 'active' : 'inactive'} onChange={(event) => setActive(event.target.value === 'active')} disabled={Boolean(user?.isSuperAdmin)}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Reset password                                                             */
/* -------------------------------------------------------------------------- */

function ResetPasswordModal({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setPassword('');
      setConfirm('');
      setError(null);
    }
  }, [user]);

  const submit = async () => {
    if (!user) return;
    if (password.length < 12) {
      setError('Password must be at least 12 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api(`/users/${user.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: password }),
      });
      toast.success('Password reset', `${user.fullName}'s sessions have been revoked.`);
      onClose();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      toast.error('Could not reset password', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(user)}
      onClose={onClose}
      title="Reset password"
      description={user ? `Set a new password for ${user.fullName}.` : undefined}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            Reset password
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="New password" required htmlFor="reset-password">
          <Input id="reset-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" autoFocus />
        </Field>
        <Field label="Confirm password" required error={error} htmlFor="reset-confirm">
          <Input id="reset-confirm" type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" invalid={Boolean(error)} />
        </Field>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Role permissions                                                           */
/* -------------------------------------------------------------------------- */

function RolePermissionsModal({
  role,
  permissions,
  onClose,
  onSaved,
}: {
  role: Role | null;
  permissions: PermissionInfo[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { user: currentUser } = useAuth();
  const canGrantUserManagement = Boolean(currentUser?.isSuperAdmin);
  const isLockedKey = (key: string) => key === 'users.manage' && !canGrantUserManagement;
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (role) {
      setChecked(new Set(role.permissions));
      setError(null);
    }
  }, [role]);

  const groups = useMemo(() => {
    const map = new Map<string, PermissionInfo[]>();
    for (const permission of permissions) {
      if (!map.has(permission.group)) map.set(permission.group, []);
      map.get(permission.group)!.push(permission);
    }
    return [...map.entries()];
  }, [permissions]);

  const toggle = (key: string) => {
    if (isLockedKey(key)) return;
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const save = async () => {
    if (!role) return;
    setSaving(true);
    setError(null);
    try {
      await api(`/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissions: [...checked] }),
      });
      toast.success('Permissions updated', `${role.label} now has ${checked.size} permissions.`);
      onSaved();
      onClose();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      toast.error('Could not update permissions', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(role)}
      onClose={onClose}
      title={role ? `${role.label} permissions` : 'Permissions'}
      description="Choose exactly what this role can view and change. Changes take effect immediately."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={saving}>
            Save permissions
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5">
          <p className="text-xs text-slate-500">
            <span className="font-semibold text-slate-800">{checked.size}</span> of {permissions.length}{' '}
            permissions selected
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setChecked((current) => {
                  const next = new Set(current);
                  for (const permission of permissions) {
                    if (!isLockedKey(permission.key)) next.add(permission.key);
                  }
                  return next;
                })
              }
            >
              Select all
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setChecked((current) => {
                  const next = new Set<string>();
                  for (const permission of permissions) {
                    if (isLockedKey(permission.key) && current.has(permission.key)) {
                      next.add(permission.key);
                    }
                  }
                  return next;
                })
              }
            >
              Clear all
            </Button>
          </div>
        </div>
        {!canGrantUserManagement ? (
          <p className="rounded-xl border border-amber-100 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800">
            Only the Super Admin can grant or remove{' '}
            <span className="font-mono text-[11px]">users.manage</span>.
          </p>
        ) : null}

        {groups.map(([group, list]) => (
          <div key={group}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{group}</h3>
              <button
                type="button"
                onClick={() => {
                  const allChecked = list.every((permission) => checked.has(permission.key));
                  setChecked((current) => {
                    const next = new Set(current);
                    for (const permission of list) {
                      if (isLockedKey(permission.key)) continue;
                      if (allChecked) next.delete(permission.key);
                      else next.add(permission.key);
                    }
                    return next;
                  });
                }}
                className="-mr-1 inline-flex min-h-10 items-center px-2 text-xs font-medium text-indigo-600 hover:underline"
              >
                Toggle group
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {list.map((permission) => {
                const isChecked = checked.has(permission.key);
                const locked = isLockedKey(permission.key);
                return (
                  <button
                    key={permission.key}
                    type="button"
                    onClick={() => toggle(permission.key)}
                    disabled={locked}
                    title={locked ? 'Only the Super Admin can change this permission' : undefined}
                    className={cx(
                      'flex items-start gap-2.5 rounded-xl border p-3 text-left transition',
                      isChecked
                        ? 'border-indigo-200 bg-indigo-50/60'
                        : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50',
                      locked && 'cursor-not-allowed opacity-60 hover:border-slate-200 hover:bg-transparent',
                    )}
                  >
                    <span
                      className={cx(
                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition',
                        isChecked ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white',
                      )}
                    >
                      {isChecked ? <Check className="h-3 w-3" /> : null}
                    </span>
                    <span className="min-w-0">
                      <span className="block break-words text-[13px] font-medium text-slate-800">{permission.label}</span>
                      <span className="mt-0.5 block break-all font-mono text-[10px] text-slate-400">{permission.key}</span>
                      {locked ? (
                        <span className="mt-0.5 block text-[10px] font-medium text-amber-700">Super Admin only</span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {error ? <p className="text-sm font-medium text-rose-600">{error}</p> : null}
      </div>
    </Modal>
  );
}
