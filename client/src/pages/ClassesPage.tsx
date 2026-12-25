import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronRight,
  GraduationCap,
  Pencil,
  Plus,
  Power,
  PowerOff,
  TrendingUp,
  UserRound,
  Wallet,
} from 'lucide-react';
import { api, errorDetails, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatMoney, formatMoneyShort, monthLabel, percent } from '../lib/format';
import type { ClassInfo } from '../lib/types';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  Modal,
  Money,
  PageHeader,
  PageLoader,
  ProgressBar,
  Select,
  StatCard,
  Textarea,
} from '../components/ui';

interface ClassesResponse {
  rows: ClassInfo[];
  today: string;
  month: string;
}

export default function ClassesPage() {
  const { has, refreshBootstrap } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useApi<ClassesResponse>('/classes');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ClassInfo | null>(null);
  const [deactivating, setDeactivating] = useState<ClassInfo | null>(null);
  const [savingDeactivate, setSavingDeactivate] = useState(false);
  const [reactivating, setReactivating] = useState<number | null>(null);

  const deactivate = async () => {
    if (!deactivating) return;
    setSavingDeactivate(true);
    try {
      await api(`/classes/${deactivating.id}`, { method: 'DELETE', body: JSON.stringify({}) });
      toast.success('Class deactivated', `${deactivating.name} is hidden from new enrollments. History is preserved.`);
      setDeactivating(null);
      refetch();
      await refreshBootstrap();
    } catch (err) {
      toast.error('Could not deactivate class', errorDetails(err));
    } finally {
      setSavingDeactivate(false);
    }
  };

  const reactivate = async (klass: ClassInfo) => {
    setReactivating(klass.id);
    try {
      await api(`/classes/${klass.id}`, {
        method: 'PUT',
        body: JSON.stringify({ active: true }),
      });
      toast.success('Class reactivated', `${klass.name} is available for enrollments again.`);
      refetch();
      await refreshBootstrap();
    } catch (err) {
      toast.error('Could not reactivate class', errorDetails(err));
    } finally {
      setReactivating(null);
    }
  };

  if (loading && !data) return <PageLoader label="Loading classes…" />;
  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const totalStudents = data.rows.reduce((acc, row) => acc + (row.totalStudents ?? 0), 0);
  const monthCollection = data.rows.reduce((acc, row) => acc + (row.monthCollectionPaisa ?? 0), 0);
  const outstanding = data.rows.reduce((acc, row) => acc + (row.outstandingPaisa ?? 0), 0);

  return (
    <div>
      <PageHeader
        eyebrow="School setup"
        title="Classes"
        subtitle={`Class-wise contribution performance for ${monthLabel(data.month)}.`}
        actions={
          has('classes.manage') ? (
            <Button
              variant="primary"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              Add class
            </Button>
          ) : null
        }
      />

      <div className="mb-5 grid gap-3 min-[380px]:grid-cols-2 sm:gap-4 sm:grid-cols-3">
        <StatCard
          label="Active students"
          value={totalStudents.toLocaleString()}
          icon={UserRound}
          tone="sky"
          sub={`${data.rows.length} classes`}
        />
        <StatCard
          label="This month"
          value={<Money value={monthCollection} />}
          icon={TrendingUp}
          tone="emerald"
          sub={monthLabel(data.month)}
        />
        <StatCard
          label="Outstanding"
          value={<Money value={outstanding} tone={outstanding > 0 ? 'negative' : 'default'} />}
          icon={Wallet}
          tone={outstanding > 0 ? 'due' : 'emerald'}
          sub="Across all classes"
          className="min-[380px]:col-span-2 sm:col-span-1"
        />
      </div>

      {data.rows.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={GraduationCap}
            title="No classes yet"
            description="Create your first class to start adding students and contribution structures."
            action={
              has('classes.manage') ? (
                <Button variant="primary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setFormOpen(true)}>
                  Add class
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.rows.map((klass) => {
            const rate = klass.overallExpectedPaisa
              ? ((klass.overallCollectionPaisa ?? 0) / klass.overallExpectedPaisa) * 100
              : 0;
            return (
              <div key={klass.id} className="card group relative p-4 transition hover:shadow-md sm:p-5">
                <Link to={`/classes/${klass.id}`} className="absolute inset-0 rounded-xl" aria-label={`Open ${klass.name}`} />
                <div className="pointer-events-none relative">
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                        <GraduationCap className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="break-words text-base font-semibold text-ink group-hover:text-primary">
                          {klass.name}
                        </h3>
                        <p className="break-words text-sm text-muted">
                          {klass.code ? `${klass.code} · ` : ''}
                          {klass.totalStudents ?? 0} active students
                        </p>
                      </div>
                    </div>
                    {klass.active ? null : <Badge tone="slate" className="shrink-0">Inactive</Badge>}
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-line bg-slate-50 p-3">
                      <p className="text-sm font-medium text-muted">This month</p>
                      <p className="mt-0.5 text-base font-semibold text-ink">
                        {formatMoneyShort(klass.monthCollectionPaisa ?? 0)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-line bg-slate-50 p-3">
                      <p className="text-sm font-medium text-muted">Today</p>
                      <p className="mt-0.5 text-base font-semibold text-ink">
                        {formatMoneyShort(klass.todayCollectionPaisa ?? 0)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted">Lifetime collection</span>
                      <span className="font-semibold text-slate-600">{percent(rate, 0)}</span>
                    </div>
                    <ProgressBar value={rate} tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'} className="mt-1.5" />
                    <p className="mt-1.5 text-sm text-muted">
                      {formatMoney(klass.overallCollectionPaisa ?? 0)} of {formatMoney(klass.overallExpectedPaisa ?? 0)}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
                    <span
                      className={
                        klass.outstandingPaisa
                          ? 'text-sm font-medium text-due'
                          : 'text-sm font-medium text-emerald-700'
                      }
                    >
                      {klass.outstandingPaisa
                        ? `${formatMoneyShort(klass.outstandingPaisa)} outstanding`
                        : 'All dues clear'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
                      Open <ChevronRight className="h-4 w-4" />
                    </span>
                  </div>
                </div>

                {has('classes.manage') ? (
                  <div className="relative mt-3 flex justify-end gap-2">
                    <IconButton
                      label="Edit class"
                      icon={Pencil}
                      variant="secondary"
                      className="pointer-events-auto"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setEditing(klass);
                        setFormOpen(true);
                      }}
                    />
                    {klass.active ? (
                      <IconButton
                        label="Deactivate class"
                        icon={PowerOff}
                        variant="danger"
                        className="pointer-events-auto"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setDeactivating(klass);
                        }}
                      />
                    ) : (
                      <IconButton
                        label="Reactivate class"
                        icon={Power}
                        variant="secondary"
                        className="pointer-events-auto"
                        disabled={reactivating === klass.id}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          reactivate(klass);
                        }}
                      />
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <ClassFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        klass={editing}
        onSaved={() => refetch()}
      />

      <ConfirmDialog
        open={Boolean(deactivating)}
        onClose={() => setDeactivating(null)}
        onConfirm={deactivate}
        title="Deactivate class"
        description={
          <>
            Deactivate <strong>{deactivating?.name}</strong>? It will no longer be available for new
            students, contribution structures or promotions. Student history, payments and reports are preserved.
          </>
        }
        confirmLabel="Deactivate class"
        tone="danger"
        loading={savingDeactivate}
      />
    </div>
  );
}

function ClassFormModal({
  open,
  onClose,
  klass,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  klass: ClassInfo | null;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState('0');
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(klass?.name ?? '');
    setCode(klass?.code ?? '');
    setDescription(klass?.description ?? '');
    setSortOrder(String(klass?.sortOrder ?? 0));
    setActive(klass?.active ?? true);
    setError(null);
  }, [open, klass]);

  const submit = async () => {
    setSaving(true);
    setError(null);
    const payload = {
      name: name.trim(),
      code: code.trim() || null,
      description: description.trim() || null,
      sortOrder: Number(sortOrder) || 0,
      active,
    };
    try {
      if (klass) {
        await api(`/classes/${klass.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Class updated', `${payload.name} was saved.`);
      } else {
        await api('/classes', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Class added', `${payload.name} is ready for students.`);
      }
      onSaved();
      onClose();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      toast.error('Could not save class', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={klass ? 'Edit class' : 'Add class'}
      description={klass ? `Update ${klass.name}.` : 'Create a new class for students and contribution structures.'}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            {klass ? 'Save changes' : 'Add class'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Class name" required error={error} htmlFor="class-name">
          <Input id="class-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Class 10" autoFocus />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" htmlFor="class-code">
            <Input id="class-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="e.g. C10" />
          </Field>
          <Field label="Sort order" hint="Lower numbers appear first." htmlFor="class-sort">
            <Input id="class-sort" type="number" min="0" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} />
          </Field>
        </div>
        <Field label="Description" htmlFor="class-description">
          <Textarea id="class-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Optional description" />
        </Field>
        <Field label="Status" htmlFor="class-active">
          <Select id="class-active" value={active ? 'active' : 'inactive'} onChange={(event) => setActive(event.target.value === 'active')}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </Field>
      </div>
    </Modal>
  );
}
