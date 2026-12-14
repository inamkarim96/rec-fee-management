import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  Lock,
  Pencil,
  Plus,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { api, errorDetails, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { cx, formatDate, formatMoney, monthLabel } from '../lib/format';
import type { AcademicSession } from '../lib/types';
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
  Panel,
  ProgressBar,
  StatCard,
  StatusBadge,
  Textarea,
} from '../components/ui';

export default function SessionsPage() {
  const { has, refreshBootstrap } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useApi<{ rows: AcademicSession[] }>('/sessions');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AcademicSession | null>(null);
  const [closing, setClosing] = useState<AcademicSession | null>(null);
  const [closeReason, setCloseReason] = useState('');
  const [closingBusy, setClosingBusy] = useState(false);
  const [activating, setActivating] = useState<AcademicSession | null>(null);
  const [activatingBusy, setActivatingBusy] = useState(false);

  const rows = data?.rows ?? [];
  const current = rows.find((row) => row.isCurrent) ?? null;
  const canManage = has('sessions.manage');

  const refreshAll = async () => {
    refetch();
    await refreshBootstrap();
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const confirmActivate = async () => {
    if (!activating) return;
    setActivatingBusy(true);
    try {
      await api(`/sessions/${activating.id}/activate`, { method: 'POST', body: JSON.stringify({}) });
      toast.success('Session activated', `${activating.name} is now the current academic session.`);
      setActivating(null);
      await refreshAll();
    } catch (err) {
      toast.error('Could not activate session', errorDetails(err));
    } finally {
      setActivatingBusy(false);
    }
  };

  const confirmClose = async () => {
    if (!closing) return;
    setClosingBusy(true);
    try {
      await api(`/sessions/${closing.id}/close`, {
        method: 'POST',
        body: JSON.stringify({ reason: closeReason.trim() || null }),
      });
      toast.success('Session closed', `${closing.name} has been archived. History is preserved.`);
      setClosing(null);
      setCloseReason('');
      await refreshAll();
    } catch (err) {
      toast.error('Could not close session', errorDetails(err));
    } finally {
      setClosingBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Academic sessions"
        subtitle="Manage yearly academic sessions, track enrolments and view session-wise financial history."
        actions={
          canManage ? (
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              New session
            </Button>
          ) : null
        }
      />

      {loading && !data ? (
        <PageLoader label="Loading academic sessions…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : (
        <div className="space-y-5">
          {current ? (
            <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white">
                    <CalendarRange className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
                      Current session
                    </p>
                    <h2 className="text-lg font-semibold text-slate-900">{current.name}</h2>
                    <p className="text-xs text-slate-500">
                      {formatDate(current.startDate)} → {formatDate(current.endDate)}
                    </p>
                  </div>
                </div>
                <Link to={`/sessions/${current.id}`}>
                  <Button variant="primary" icon={<ArrowRight className="h-4 w-4" />}>
                    Open session
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              No academic session is currently active. Create a session and activate it to start tracking
              enrolments and Contribution obligations.
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard label="Sessions" value={rows.length} sub={`${rows.filter((r) => r.status === 'closed').length} closed`} icon={CalendarRange} tone="indigo" />
            <StatCard
              label="Enrolled students"
              value={(current?.enrolledStudents ?? 0).toLocaleString()}
              sub={current ? `${current.activeStudents ?? 0} active enrolments` : 'No current session'}
              icon={Users}
              tone="sky"
            />
            <StatCard
              label="Session expected"
              value={<Money value={current?.expectedPaisa ?? 0} />}
              sub={current ? current.name : '—'}
              icon={TrendingUp}
              tone="emerald"
            />
            <StatCard
              label="Session outstanding"
              value={<Money value={current?.outstandingPaisa ?? 0} tone={(current?.outstandingPaisa ?? 0) > 0 ? 'negative' : 'positive'} />}
              sub={<Money value={current?.collectedPaisa ?? 0} />}
              icon={Wallet}
              tone={(current?.outstandingPaisa ?? 0) > 0 ? 'rose' : 'emerald'}
            />
          </div>

          <Panel title="All sessions" subtitle="Most recent first. Closed sessions remain available for reporting." noPadding>
            {rows.length === 0 ? (
              <EmptyState
                icon={CalendarRange}
                title="No academic sessions yet"
                description="Create your first session to organise students, promotions and Contribution history by academic year."
                action={
                  canManage ? (
                    <Button variant="primary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                      New session
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <div className="divide-y divide-slate-100 md:hidden">
                  {rows.map((row) => (
                    <div key={row.id} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={`/sessions/${row.id}`}
                              className="truncate text-sm font-semibold text-slate-900 hover:text-indigo-700"
                            >
                              {row.name}
                            </Link>
                            {row.isCurrent ? <Badge tone="indigo">Current</Badge> : null}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {formatDate(row.startDate)} → {formatDate(row.endDate)}
                          </p>
                        </div>
                        <StatusBadge status={row.status} />
                      </div>

                      <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                          <p className="text-slate-400">Students</p>
                          <p className="font-semibold text-slate-700">
                            {row.enrolledStudents ?? 0}
                            <span className="ml-1 font-normal text-slate-400">({row.activeStudents ?? 0} active)</span>
                          </p>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                          <p className="text-slate-400">Collected</p>
                          <p className="font-semibold text-slate-700"><Money value={row.collectedPaisa ?? 0} /></p>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                          <p className="text-slate-400">Expected</p>
                          <p className="font-semibold text-slate-700"><Money value={row.expectedPaisa ?? 0} muted /></p>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                          <p className="text-slate-400">Outstanding</p>
                          <p className={cx('font-semibold', (row.outstandingPaisa ?? 0) > 0 ? 'text-rose-600' : 'text-emerald-600')}>
                            {(row.outstandingPaisa ?? 0) > 0 ? <Money value={row.outstandingPaisa ?? 0} /> : 'Clear'}
                          </p>
                        </div>
                      </div>

                      <div className="mt-2 flex items-center gap-2 border-t border-slate-100 pt-2">
                        <Link to={`/sessions/${row.id}`} className="flex-1">
                          <Button size="sm" variant="ghost" className="w-full" icon={<ArrowRight className="h-3.5 w-3.5" />}>
                            View
                          </Button>
                        </Link>
                        {canManage && row.status !== 'closed' ? (
                          <>
                            {!row.isCurrent ? (
                              <IconButton
                                label="Activate session"
                                icon={CheckCircle2}
                                variant="secondary"
                                onClick={() => setActivating(row)}
                              />
                            ) : null}
                            <IconButton
                              label="Edit session"
                              icon={Pencil}
                              variant="secondary"
                              onClick={() => {
                                setEditing(row);
                                setFormOpen(true);
                              }}
                            />
                            <IconButton
                              label="Close session"
                              icon={Lock}
                              variant="danger"
                              onClick={() => {
                                setClosing(row);
                                setCloseReason('');
                              }}
                            />
                          </>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="table-wrap hidden md:block">
                  <table className="w-full">
                    <thead className="thead">
                      <tr>
                        <th className="th">Session</th>
                        <th className="th">Period</th>
                        <th className="th text-right">Students</th>
                        <th className="th text-right">Expected</th>
                        <th className="th text-right">Collected</th>
                        <th className="th text-right">Outstanding</th>
                        <th className="th">Status</th>
                        <th className="th text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.id} className="tr">
                          <td className="td">
                            <Link to={`/sessions/${row.id}`} className="font-medium text-slate-900 hover:text-indigo-700">
                              {row.name}
                            </Link>
                            {row.isCurrent ? <Badge tone="indigo" className="ml-2">Current</Badge> : null}
                            {row.notes ? <p className="text-[11px] text-slate-400">{row.notes}</p> : null}
                          </td>
                          <td className="td text-sm text-slate-600">
                            {formatDate(row.startDate)} → {formatDate(row.endDate)}
                          </td>
                          <td className="td text-right">
                            {row.enrolledStudents ?? 0}
                            <span className="ml-1 text-[11px] text-slate-400">
                              ({row.activeStudents ?? 0} active)
                            </span>
                          </td>
                          <td className="td text-right"><Money value={row.expectedPaisa ?? 0} muted /></td>
                          <td className="td text-right font-medium"><Money value={row.collectedPaisa ?? 0} /></td>
                          <td className="td text-right">
                            {(row.outstandingPaisa ?? 0) > 0 ? (
                              <span className="text-rose-600"><Money value={row.outstandingPaisa ?? 0} tone="negative" /></span>
                            ) : (
                              <span className="text-emerald-600">Clear</span>
                            )}
                          </td>
                          <td className="td"><StatusBadge status={row.status} /></td>
                          <td className="td text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Link to={`/sessions/${row.id}`}>
                                <Button size="sm" variant="ghost" icon={<ArrowRight className="h-3.5 w-3.5" />}>
                                  View
                                </Button>
                              </Link>
                              {canManage && row.status !== 'closed' ? (
                                <>
                                  {!row.isCurrent ? (
                                    <IconButton
                                      label="Activate session"
                                      icon={CheckCircle2}
                                      variant="secondary"
                                      onClick={() => setActivating(row)}
                                    />
                                  ) : null}
                                  <IconButton
                                    label="Edit session"
                                    icon={Pencil}
                                    variant="secondary"
                                    onClick={() => {
                                      setEditing(row);
                                      setFormOpen(true);
                                    }}
                                  />
                                  <IconButton
                                    label="Close session"
                                    icon={Lock}
                                    variant="danger"
                                    onClick={() => {
                                      setClosing(row);
                                      setCloseReason('');
                                    }}
                                  />
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Panel>

          <p className="text-xs text-slate-400">
            Closing a session archives it. Students, classes, Contribution obligations and payments from that
            session are never deleted.
          </p>
        </div>
      )}

      <SessionFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        session={editing}
        hasCurrent={Boolean(current)}
        onSaved={refreshAll}
      />

      <ConfirmDialog
        open={Boolean(activating)}
        onClose={() => setActivating(null)}
        onConfirm={confirmActivate}
        title="Activate academic session"
        description={
          activating
            ? `${activating.name} will become the current session. Only one session can be current at a time.`
            : ''
        }
        confirmLabel="Activate"
        tone="primary"
        loading={activatingBusy}
      />

      <Modal
        open={Boolean(closing)}
        onClose={() => setClosing(null)}
        title="Close academic session"
        description={closing ? `${closing.name} will be archived. This cannot be undone.` : ''}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setClosing(null)} disabled={closingBusy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmClose} loading={closingBusy}>
              Close session
            </Button>
          </>
        }
      >
        <Field label="Reason (optional)" htmlFor="close-reason">
          <Textarea
            id="close-reason"
            value={closeReason}
            onChange={(event) => setCloseReason(event.target.value)}
            placeholder="e.g. Academic year completed and results finalised."
            maxLength={300}
          />
        </Field>
      </Modal>
    </div>
  );
}

function SessionFormModal({
  open,
  onClose,
  session,
  hasCurrent,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  session: AcademicSession | null;
  hasCurrent: boolean;
  onSaved: () => void | Promise<void>;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [notes, setNotes] = useState('');
  const [makeCurrent, setMakeCurrent] = useState(false);
  const [endDateEdited, setEndDateEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const today = new Date();
    const year = today.getFullYear();
    const dateString = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const defaultEnd = new Date(today.getFullYear() + 1, today.getMonth(), today.getDate());
    defaultEnd.setDate(defaultEnd.getDate() - 1);
    setName(session?.name ?? `Session ${year}`);
    setStartDate(session?.startDate ?? dateString(today));
    setEndDate(session?.endDate ?? dateString(defaultEnd));
    setNotes(session?.notes ?? '');
    setMakeCurrent(false);
    setEndDateEdited(false);
    setError(null);
  }, [open, session]);

  const submit = async () => {
    setSaving(true);
    setError(null);
    const payload = {
      name: name.trim(),
      startDate,
      endDate,
      notes: notes.trim() || null,
      ...(session ? {} : { isCurrent: makeCurrent || !hasCurrent }),
    };
    try {
      if (session) {
        await api(`/sessions/${session.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Session updated', `${payload.name} was saved.`);
      } else {
        await api('/sessions', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Session created', `${payload.name} is ready.`);
      }
      await onSaved();
      onClose();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      toast.error('Could not save session', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={session ? 'Edit academic session' : 'New academic session'}
      description="Sessions group students, promotions and Contributions into yearly academic periods."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            {session ? 'Save changes' : 'Create session'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
            {error}
          </div>
        ) : null}
        <Field label="Session name" required htmlFor="session-name">
          <Input
            id="session-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Session 2027"
            autoFocus
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date" required htmlFor="session-start">
            <Input
              id="session-start"
              type="date"
              value={startDate}
              onChange={(event) => {
                const nextStart = event.target.value;
                setStartDate(nextStart);
                setEndDateEdited(false);
                if (nextStart) {
                  const [y, m, d] = nextStart.split('-').map(Number);
                  const end = new Date(y + 1, m - 1, d);
                  end.setDate(end.getDate() - 1);
                  setEndDate(`${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`);
                }
              }}
            />
          </Field>
          <Field label="End date" required htmlFor="session-end">
            <Input
              id="session-end"
              type="date"
              value={endDate}
              min={startDate}
              onChange={(event) => { setEndDate(event.target.value); setEndDateEdited(true); }}
            />
          </Field>
        </div>
        <p className="text-xs text-slate-500">Each academic session covers one year. The end date is set one day before the start date’s first anniversary.</p>
        {!session ? (
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={makeCurrent || !hasCurrent}
              disabled={!hasCurrent}
              onChange={(event) => setMakeCurrent(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300"
            />
            <span>
              Set as the current academic session
              {!hasCurrent ? <span className="text-slate-500"> (required — no active session exists)</span> : null}
            </span>
          </label>
        ) : null}
        <Field label="Notes" htmlFor="session-notes">
          <Textarea
            id="session-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Optional notes about this academic session…"
            maxLength={500}
          />
        </Field>
      </div>
    </Modal>
  );
}
