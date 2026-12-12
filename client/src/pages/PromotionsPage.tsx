import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpCircle,
  CalendarRange,
  CheckCircle2,
  History,
  RotateCcw,
  Users,
} from 'lucide-react';
import { api, errorDetails, qs, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDateTime } from '../lib/format';
import type { PromotionBatch, PromotionPreview, PromotionPreviewRow } from '../lib/types';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  InfoRow,
  PageHeader,
  PageLoader,
  Panel,
  Select,
  StatCard,
  StatusBadge,
  TableSkeleton,
  Tabs,
  Textarea,
} from '../components/ui';

type Decision = 'promote' | 'repeat' | 'graduate' | 'withdraw';
type TabKey = 'preview' | 'history';

interface RowState {
  selected: boolean;
  decision: Decision;
  toClassId: string;
}

const DECISION_OPTIONS: { value: Decision; label: string }[] = [
  { value: 'promote', label: 'Promote' },
  { value: 'repeat', label: 'Repeat class' },
  { value: 'graduate', label: 'Graduate' },
  { value: 'withdraw', label: 'Withdraw' },
];

function initialRowState(row: PromotionPreviewRow): RowState {
  const ineligible = row.alreadyPromoted || row.alreadyEnrolled;
  return {
    selected: !ineligible,
    decision: row.decision,
    toClassId: row.toClassId ? String(row.toClassId) : '',
  };
}

export default function PromotionsPage() {
  const { bootstrap, has } = useAuth();
  const toast = useToast();
  const sessions = bootstrap?.sessions ?? [];
  const classes = bootstrap?.classes ?? [];

  const [tab, setTab] = useState<TabKey>('preview');
  const [fromSessionId, setFromSessionId] = useState('');
  const [toSessionId, setToSessionId] = useState('');
  const [rowState, setRowState] = useState<Record<number, RowState>>({});
  const [notes, setNotes] = useState('');
  const [applyOpen, setApplyOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  const [reverting, setReverting] = useState<PromotionBatch | null>(null);
  const [revertReason, setRevertReason] = useState('');
  const [revertBusy, setRevertBusy] = useState(false);

  const canManage = has('promotions.manage');

  // Default selections: the current session promotes into the next session that
  // starts after it. Falls back to the earliest two sessions when there is no
  // current session or no later session.
  useEffect(() => {
    if (!sessions.length) return;
    if (fromSessionId || toSessionId) return;
    const sorted = [...sessions].sort((a, b) =>
      a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : a.id - b.id,
    );
    const source = sorted.find((s) => s.isCurrent) ?? sorted[0];
    const target =
      sorted.find((s) => s.id !== source?.id && s.startDate > source.startDate) ??
      sorted.find((s) => s.id !== source?.id) ??
      null;
    if (source) setFromSessionId(String(source.id));
    if (target) setToSessionId(String(target.id));
  }, [sessions, fromSessionId, toSessionId]);

  const previewPath =
    fromSessionId && toSessionId
      ? `/promotions/preview${qs({ fromSessionId, toSessionId })}`
      : null;
  const preview = useApi<PromotionPreview>(previewPath, [previewPath]);
  const batches = useApi<{ rows: PromotionBatch[] }>('/promotions/batches', [tab === 'history']);

  useEffect(() => {
    if (!preview.data) {
      setRowState({});
      return;
    }
    const next: Record<number, RowState> = {};
    for (const row of preview.data.rows) {
      next[row.studentId] = initialRowState(row);
    }
    setRowState(next);
  }, [preview.data]);

  const rows = preview.data?.rows ?? [];
  const selectedRows = useMemo(
    () => rows.filter((row) => rowState[row.studentId]?.selected),
    [rows, rowState],
  );

  const decisionSummary = useMemo(() => {
    const summary = { promote: 0, repeat: 0, graduate: 0, withdraw: 0 };
    for (const row of selectedRows) {
      const state = rowState[row.studentId];
      if (state) summary[state.decision] += 1;
    }
    return summary;
  }, [selectedRows, rowState]);

  const canApply =
    canManage &&
    Boolean(preview.data) &&
    fromSessionId !== '' &&
    toSessionId !== '' &&
    selectedRows.length > 0;

  const setRow = (studentId: number, patch: Partial<RowState>) => {
    setRowState((prev) => ({ ...prev, [studentId]: { ...prev[studentId], ...patch } }));
  };

  const toggleAll = (selected: boolean) => {
    setRowState((prev) => {
      const next: Record<number, RowState> = { ...prev };
      for (const row of rows) {
        const eligible = !row.alreadyPromoted && !row.alreadyEnrolled;
        next[row.studentId] = { ...next[row.studentId], selected: selected && eligible };
      }
      return next;
    });
  };

  const submitApply = async () => {
    if (!preview.data) return;
    setApplying(true);
    setApplyError(null);
    try {
      const payload = {
        fromSessionId: Number(fromSessionId),
        toSessionId: Number(toSessionId),
        notes: notes.trim() || null,
        rows: selectedRows.map((row) => {
          const state = rowState[row.studentId];
          return {
            studentId: row.studentId,
            decision: state.decision,
            toClassId:
              state.decision === 'promote' && state.toClassId ? Number(state.toClassId) : null,
          };
        }),
      };
      const result = await api<{ summary: Record<string, number> }>('/promotions/apply', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const s = result.summary;
      toast.success(
        'Promotion applied',
        `${s.total} students processed — ${s.promoted} promoted, ${s.repeated} repeated, ${s.graduated} graduated, ${s.withdrawn} withdrawn.`,
      );
      setApplyOpen(false);
      setNotes('');
      preview.refetch();
      batches.refetch();
    } catch (err) {
      const message = errorDetails(err);
      setApplyError(message);
      toast.error('Could not apply promotion', message);
    } finally {
      setApplying(false);
    }
  };

  const submitRevert = async () => {
    if (!reverting) return;
    setRevertBusy(true);
    try {
      await api(`/promotions/batches/${reverting.id}/revert`, {
        method: 'POST',
        body: JSON.stringify({ reason: revertReason.trim() || null }),
      });
      toast.success('Promotion reverted', `${reverting.fromSessionName} → ${reverting.toSessionName} was reverted.`);
      setReverting(null);
      setRevertReason('');
      batches.refetch();
      preview.refetch();
    } catch (err) {
      toast.error('Could not revert promotion', errorDetails(err));
    } finally {
      setRevertBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Student promotions"
        subtitle="Preview and apply class promotions between academic sessions. Every change is tracked and reversible."
      />

      <div className="mb-5">
        <Tabs
          items={[
            { key: 'preview', label: 'Promotion preview' },
            { key: 'history', label: 'Promotion history', count: batches.data?.rows.length },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'preview' ? (
        <div className="space-y-5">
          <Panel title="Select sessions" subtitle="Choose the completed session and the session students are moving into.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="From session (completed)" required>
                <Select
                  value={fromSessionId}
                  onChange={(event) => {
                    setFromSessionId(event.target.value);
                    setApplyError(null);
                  }}
                >
                  <option value="">Select source session</option>
                  {sessions.map((session) => (
                    <option key={session.id} value={session.id}>
                      {session.name} ({session.status})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="To session (target)" required>
                <Select
                  value={toSessionId}
                  onChange={(event) => {
                    setToSessionId(event.target.value);
                    setApplyError(null);
                  }}
                >
                  <option value="">Select target session</option>
                  {sessions
                    .filter((session) => session.id !== Number(fromSessionId))
                    .map((session) => (
                      <option key={session.id} value={session.id}>
                        {session.name} ({session.status})
                      </option>
                    ))}
                </Select>
              </Field>
            </div>

            {fromSessionId && toSessionId ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-4">
                <StatCard label="Eligible students" value={preview.data?.summary.total ?? 0} icon={Users} tone="sky" />
                <StatCard label="Will promote" value={decisionSummary.promote} icon={ArrowUpCircle} tone="emerald" />
                <StatCard label="Will graduate" value={decisionSummary.graduate} icon={CheckCircle2} tone="violet" />
                <StatCard
                  label="Already handled"
                  value={(preview.data?.summary.alreadyPromoted ?? 0) + (preview.data?.summary.alreadyEnrolled ?? 0)}
                  icon={AlertTriangle}
                  tone="amber"
                />
              </div>
            ) : null}
          </Panel>

          {!fromSessionId || !toSessionId ? (
            <EmptyState
              icon={CalendarRange}
              title="Choose two sessions"
              description="Select the source and target academic sessions to preview promotions."
            />
          ) : preview.loading && !preview.data ? (
            <Panel noPadding>
              <TableSkeleton rows={8} cols={6} />
            </Panel>
          ) : preview.error ? (
            <ErrorState message={preview.error} onRetry={preview.refetch} />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No eligible students"
              description="The source session has no active enrolled students to promote."
            />
          ) : (
            <Panel
              title="Promotion preview"
              subtitle="Review each student's proposed class. Adjust decisions or choose a different class before applying."
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => toggleAll(true)}>
                    Select all
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => toggleAll(false)}>
                    Clear
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<ArrowRight className="h-3.5 w-3.5" />}
                    disabled={!canApply}
                    onClick={() => {
                      setApplyError(null);
                      setApplyOpen(true);
                    }}
                  >
                    Apply {selectedRows.length} promotion{selectedRows.length === 1 ? '' : 's'}
                  </Button>
                </div>
              }
              noPadding
            >
              {applyError ? (
                <div className="mx-4 mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
                  {applyError}
                </div>
              ) : null}
              <div className="divide-y divide-slate-100 md:hidden">
                {rows.map((row) => {
                  const state = rowState[row.studentId] ?? initialRowState(row);
                  const ineligible = row.alreadyPromoted || row.alreadyEnrolled;
                  return (
                    <div
                      key={row.studentId}
                      className={ineligible ? 'px-4 py-3 opacity-60' : 'px-4 py-3'}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300"
                          checked={state.selected}
                          disabled={ineligible}
                          onChange={(event) => setRow(row.studentId, { selected: event.target.checked })}
                          aria-label={`Select ${row.studentName}`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-medium text-slate-900">{row.studentName}</p>
                            <Badge tone="slate">{row.fromClassName}</Badge>
                            {row.isFinal ? <Badge tone="violet">Final</Badge> : null}
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {row.registrationNo} · {row.fatherName}
                          </p>
                        </div>
                      </div>

                      <div className="mt-2.5 grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Decision
                          </span>
                          <Select
                            value={state.decision}
                            disabled={ineligible}
                            onChange={(event) =>
                              setRow(row.studentId, { decision: event.target.value as Decision })
                            }
                            className="h-10 text-sm"
                          >
                            {DECISION_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </Select>
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            New class
                          </span>
                          {state.decision === 'promote' ? (
                            <Select
                              value={state.toClassId}
                              disabled={ineligible}
                              onChange={(event) => setRow(row.studentId, { toClassId: event.target.value })}
                              className="h-10 text-sm"
                            >
                              <option value="">Auto</option>
                              {classes.map((klass) => (
                                <option key={klass.id} value={klass.id}>
                                  {klass.name}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <p className="flex h-10 items-center text-xs text-slate-500">
                              {state.decision === 'repeat' ? `Repeat ${row.fromClassName}` : '—'}
                            </p>
                          )}
                        </label>
                      </div>

                      {row.warning ? (
                        <p className="mt-2 flex items-start gap-1 text-xs text-amber-700">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {row.warning}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <div className="table-wrap hidden md:block">
                <table className="w-full">
                  <thead className="thead">
                    <tr>
                      <th className="th w-10">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-slate-300"
                          checked={rows.length > 0 && selectedRows.length === rows.filter((r) => !r.alreadyPromoted && !r.alreadyEnrolled).length && selectedRows.length > 0}
                          onChange={(event) => toggleAll(event.target.checked)}
                        />
                      </th>
                      <th className="th">Student</th>
                      <th className="th">Current class</th>
                      <th className="th">Decision</th>
                      <th className="th">New class</th>
                      <th className="th">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const state = rowState[row.studentId] ?? initialRowState(row);
                      const ineligible = row.alreadyPromoted || row.alreadyEnrolled;
                      return (
                        <tr key={row.studentId} className={ineligible ? 'tr opacity-60' : 'tr'}>
                          <td className="td">
                            <input
                              type="checkbox"
                              className="h-4 w-4 rounded border-slate-300"
                              checked={state.selected}
                              disabled={ineligible}
                              onChange={(event) => setRow(row.studentId, { selected: event.target.checked })}
                            />
                          </td>
                          <td className="td">
                            <span className="font-medium text-slate-900">{row.studentName}</span>
                            <p className="text-[11px] text-slate-400">
                              {row.registrationNo} · {row.fatherName}
                            </p>
                          </td>
                          <td className="td">
                            <Badge tone="slate">{row.fromClassName}</Badge>
                            {row.isFinal ? <Badge tone="violet" className="ml-1">Final</Badge> : null}
                          </td>
                          <td className="td">
                            <Select
                              value={state.decision}
                              disabled={ineligible}
                              onChange={(event) =>
                                setRow(row.studentId, { decision: event.target.value as Decision })
                              }
                              className="h-8 w-36 text-xs"
                            >
                              {DECISION_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className="td">
                            {state.decision === 'promote' ? (
                              <Select
                                value={state.toClassId}
                                disabled={ineligible}
                                onChange={(event) => setRow(row.studentId, { toClassId: event.target.value })}
                                className="h-8 w-36 text-xs"
                              >
                                <option value="">Auto (next class)</option>
                                {classes.map((klass) => (
                                  <option key={klass.id} value={klass.id}>
                                    {klass.name}
                                  </option>
                                ))}
                              </Select>
                            ) : state.decision === 'repeat' ? (
                              <span className="text-xs text-slate-500">Repeat {row.fromClassName}</span>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                          <td className="td max-w-[220px] text-xs text-slate-500">
                            {row.warning ? (
                              <span className="inline-flex items-center gap-1 text-amber-700">
                                <AlertTriangle className="h-3.5 w-3.5" /> {row.warning}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
                <span>
                  {selectedRows.length} of {rows.length} students selected
                </span>
                <span className="flex flex-wrap gap-2">
                  <Badge tone="emerald">{decisionSummary.promote} promote</Badge>
                  <Badge tone="amber">{decisionSummary.repeat} repeat</Badge>
                  <Badge tone="violet">{decisionSummary.graduate} graduate</Badge>
                  <Badge tone="rose">{decisionSummary.withdraw} withdraw</Badge>
                </span>
              </div>
            </Panel>
          )}
        </div>
      ) : (
        <Panel
          title="Promotion batches"
          subtitle="Each applied promotion is recorded as a batch. Revert a batch to undo it while preserving history."
          noPadding
        >
          {batches.loading && !batches.data ? (
            <TableSkeleton rows={6} cols={5} />
          ) : batches.error ? (
            <ErrorState message={batches.error} onRetry={batches.refetch} />
          ) : (batches.data?.rows.length ?? 0) === 0 ? (
            <EmptyState
              icon={History}
              title="No promotions yet"
              description="Applied promotions will appear here with a full audit trail."
            />
          ) : (
            <>
            <div className="divide-y divide-slate-100 md:hidden">
              {batches.data?.rows.map((batch) => (
                <div key={batch.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">Batch #{batch.id}</p>
                      {batch.notes ? <p className="text-[11px] text-slate-400">{batch.notes}</p> : null}
                    </div>
                    <StatusBadge status={batch.status} />
                  </div>
                  <p className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-slate-600">
                    {batch.fromSessionName}
                    <ArrowRight className="h-3 w-3 text-slate-400" />
                    {batch.toSessionName}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {batch.appliedAt ? formatDateTime(batch.appliedAt) : '—'}
                    {batch.appliedByName ? ` · by ${batch.appliedByName}` : ''}
                  </p>
                  {batch.revertedAt ? (
                    <p className="text-[11px] text-slate-400">Reverted {formatDateTime(batch.revertedAt)}</p>
                  ) : null}
                  {canManage && batch.status === 'applied' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="mt-2"
                      icon={<RotateCcw className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setReverting(batch);
                        setRevertReason('');
                      }}
                    >
                      Revert
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="table-wrap hidden md:block">
              <table className="w-full">
                <thead className="thead">
                  <tr>
                    <th className="th">Batch</th>
                    <th className="th">Sessions</th>
                    <th className="th">Applied</th>
                    <th className="th">Status</th>
                    <th className="th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.data?.rows.map((batch) => (
                    <tr key={batch.id} className="tr">
                      <td className="td">
                        <span className="font-medium text-slate-900">#{batch.id}</span>
                        {batch.notes ? <p className="text-[11px] text-slate-400">{batch.notes}</p> : null}
                      </td>
                      <td className="td text-sm text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          {batch.fromSessionName}
                          <ArrowRight className="h-3 w-3 text-slate-400" />
                          {batch.toSessionName}
                        </span>
                      </td>
                      <td className="td text-sm text-slate-500">
                        {batch.appliedAt ? formatDateTime(batch.appliedAt) : '—'}
                        {batch.appliedByName ? (
                          <p className="text-[11px] text-slate-400">by {batch.appliedByName}</p>
                        ) : null}
                      </td>
                      <td className="td">
                        <StatusBadge status={batch.status} />
                        {batch.revertedAt ? (
                          <p className="text-[11px] text-slate-400">{formatDateTime(batch.revertedAt)}</p>
                        ) : null}
                      </td>
                      <td className="td text-right">
                        {canManage && batch.status === 'applied' ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<RotateCcw className="h-3.5 w-3.5" />}
                            onClick={() => {
                              setReverting(batch);
                              setRevertReason('');
                            }}
                          >
                            Revert
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </Panel>
      )}

      <ConfirmDialog
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        onConfirm={submitApply}
        title="Apply promotions"
        description={
          preview.data
            ? `${selectedRows.length} students will move from ${preview.data.fromSession.name} to ${preview.data.toSession.name}. This updates current classes and preserves all history.`
            : ''
        }
        confirmLabel="Apply promotion"
        tone="primary"
        loading={applying}
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm">
            <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
              <InfoRow label="Promote" value={decisionSummary.promote} className="py-1" />
              <InfoRow label="Repeat" value={decisionSummary.repeat} className="py-1" />
              <InfoRow label="Graduate" value={decisionSummary.graduate} className="py-1" />
              <InfoRow label="Withdraw" value={decisionSummary.withdraw} className="py-1" />
            </div>
          </div>
          <Field label="Notes (optional)">
            <Textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Reason or reference for this promotion batch…"
              maxLength={500}
            />
          </Field>
          {applyError ? <p className="text-xs font-medium text-rose-600">{applyError}</p> : null}
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(reverting)}
        onClose={() => setReverting(null)}
        onConfirm={submitRevert}
        title="Revert promotion batch"
        description={
          reverting
            ? `This will undo batch #${reverting.id} (${reverting.fromSessionName} → ${reverting.toSessionName}). Students will return to their previous class. Payments in the target session block revert.`
            : ''
        }
        confirmLabel="Revert batch"
        tone="danger"
        loading={revertBusy}
      >
        <Field label="Reason (optional)">
          <Textarea
            value={revertReason}
            onChange={(event) => setRevertReason(event.target.value)}
            placeholder="Why is this promotion being reverted?"
            maxLength={300}
          />
        </Field>
      </ConfirmDialog>

      <p className="mt-5 text-xs text-slate-400">
        Promotions never delete historical payments, classes or sessions. Every action is written to the audit log.
      </p>
    </div>
  );
}
