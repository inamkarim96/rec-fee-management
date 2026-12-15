import { useEffect, useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  CircleDollarSign,
  GraduationCap,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  TrendingUp,
  UserRound,
  Wallet,
} from 'lucide-react';
import { api, errorDetails, qs, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  formatDate,
  formatMoney,
  monthLabel,
  paymentMethodLabel,
  percent,
  toRupeesInput,
} from '../lib/format';
import type { contributionStructure, contributionSummaryClass, Student } from '../lib/types';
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
  Select,
  StatCard,
  Tabs,
  Textarea,
} from '../components/ui';
import StudentPicker, { type StudentOption } from '../components/StudentPicker';
import contributionStructuresPanel from '../components/contributionStructuresPanel';

interface contributionSummaryResponse {
  month: string;
  monthLabel: string;
  today: string;
  classes: contributionSummaryClass[];
  summary: {
    totalStudents: number;
    totalExpectedPaisa: number;
    totalCollectionPaisa: number;
    totalOutstandingPaisa: number;
    collectionRate: number;
    studentsPaid: number;
    studentsPartial: number;
    studentsNoPayment: number;
  };
}

interface ClassDayRow {
  id: number;
  classId: number;
  className: string;
  date: string;
  label: string | null;
}

type TabKey = 'overview' | 'structures' | 'days';

export default function contributionStructurePage() {
  const { bootstrap, has } = useAuth();
  const toast = useToast();
  const [month, setMonth] = useState(bootstrap?.currentPeriod ?? '');
  const [tab, setTab] = useState<TabKey>('overview');

  const summary = useApi<contributionSummaryResponse>(`/contributions/contribution-summary${qs({ month })}`);
  const days = useApi<{ month: string; rows: ClassDayRow[] }>(`/contributions/class-days${qs({ month })}`);

  const refreshAll = () => {
    summary.refetch();
    days.refetch();
  };

  return (
    <div>
      <PageHeader
        eyebrow="contribution configuration"
        title="contribution structure"
        subtitle="Set monthly or per-class-day contributions, manage overrides and schedule class days."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="h-9 w-[150px] text-xs"
              aria-label="contribution month"
            />
          </div>
        }
      />

      <div className="mb-5">
        <Tabs
          items={[
            { key: 'overview', label: 'Overview' },
            { key: 'structures', label: 'contribution structures' },
            { key: 'days', label: 'Class days', count: days.data?.rows.length },
          ]}
          value={tab}
          onChange={(value) => setTab(value as TabKey)}
        />
      </div>

      {tab === 'overview' ? (
        summary.loading && !summary.data ? (
          <PageLoader label="Loading contribution summaryâ€¦" />
        ) : summary.error && !summary.data ? (
          <ErrorState message={summary.error} onRetry={summary.refetch} />
        ) : summary.data ? (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Expected" value={<Money value={summary.data.summary.totalExpectedPaisa} />} sub={monthLabel(summary.data.month)} icon={CircleDollarSign} tone="indigo" />
              <StatCard label="Collected" value={<Money value={summary.data.summary.totalCollectionPaisa} />} sub={`${summary.data.summary.studentsPaid} paid Â· ${summary.data.summary.studentsPartial} partial`} icon={TrendingUp} tone="emerald" />
              <StatCard label="Outstanding" value={<Money value={summary.data.summary.totalOutstandingPaisa} />} sub={`${summary.data.summary.studentsNoPayment} students with no payment`} icon={Wallet} tone={summary.data.summary.totalOutstandingPaisa > 0 ? 'rose' : 'emerald'} />
              <StatCard label="Collection rate" value={percent(summary.data.summary.collectionRate)} sub={`${summary.data.summary.totalStudents} students`} icon={GraduationCap} tone="sky" />
            </div>

            <Panel
              title={`Class contribution summary â€” ${monthLabel(summary.data.month)}`}
              subtitle="Effective contribution configuration and month-to-date performance for each class"
              noPadding
            >
              <div className="table-wrap">
                <table className="w-full">
                  <thead className="thead">
                    <tr>
                      <th className="th">Class</th>
                      <th className="th">contribution configuration</th>
                      <th className="th text-right">Overrides</th>
                      <th className="th text-right">Class days</th>
                      <th className="th text-right">Expected</th>
                      <th className="th text-right">Collected</th>
                      <th className="th text-right">Outstanding</th>
                      <th className="th text-right">Rate</th>
                      {has('contributions.manage') ? <th className="th" /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {summary.data.classes.map((row) => {
                      const rate = row.expectedPaisa ? (row.collectionPaisa / row.expectedPaisa) * 100 : 0;
                      return (
                        <tr key={row.classId} className="tr">
                          <td className="td">
                            <p className="font-medium text-slate-900">{row.className}</p>
                            <p className="text-[11px] text-slate-400">{row.totalStudents} students</p>
                          </td>
                          <td className="td">
                            {row.contributionStructure ? (
                              <div>
                                <Badge tone={row.contributionStructure.method === 'class_day' ? 'violet' : 'indigo'}>
                                  {row.contributionStructure.method === 'class_day' ? 'Per class day' : 'Monthly'}
                                </Badge>
                                <p className="mt-1 text-xs font-medium text-slate-700">
                                  {formatMoney(row.contributionStructure.amountPaisa)}
                                  {row.contributionStructure.method === 'class_day' ? ' / day' : ' / month'}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  from {monthLabel(row.contributionStructure.effectiveFrom)}
                                  {row.contributionStructure.effectiveTo ? ` to ${monthLabel(row.contributionStructure.effectiveTo)}` : ''}
                                </p>
                              </div>
                            ) : (
                              <span className="text-xs font-medium text-amber-600">Not configured</span>
                            )}
                          </td>
                          <td className="td text-right">{row.studentOverrides}</td>
                          <td className="td text-right">{row.classDays}</td>
                          <td className="td text-right">
                            <Money value={row.expectedPaisa} muted />
                          </td>
                          <td className="td text-right font-medium">
                            <Money value={row.collectionPaisa} />
                          </td>
                          <td className="td text-right">
                            {row.outstandingPaisa > 0 ? (
                              <span className="text-rose-600">
                                <Money value={row.outstandingPaisa} tone="negative" />
                              </span>
                            ) : (
                              <span className="text-emerald-600">Clear</span>
                            )}
                          </td>
                          <td className="td text-right">
                            <div className="flex items-center justify-end gap-2">
                              <ProgressBar value={rate} tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'} className="w-14" />
                              <span className="w-9 text-right text-xs font-medium text-slate-600">{percent(rate, 0)}</span>
                            </div>
                          </td>
                          {has('contributions.manage') ? (
                            <td className="td text-right">
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={<Settings2 className="h-3.5 w-3.5" />}
                                onClick={() => setTab('structures')}
                              >
                                Set contribution
                              </Button>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>

            <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-xs leading-relaxed text-indigo-800">
              <strong>How contributions are calculated:</strong> student overrides take priority, then the class contribution
              structure effective for the month. Per-class-day contributions multiply the rate by the number of
              scheduled class days for that class and month. Historical obligations are preserved when
              structures change.
            </div>
          </div>
        ) : null
      ) : null}

      {tab === 'structures' ? (
        <contributionStructuresPanel onChanged={refreshAll} />
      ) : null}


      {tab === 'days' ? (
        <ClassDaysPanel
          month={month}
          days={days.data?.rows ?? []}
          loading={days.loading}
          error={days.error}
          onRetry={days.refetch}
          onChanged={refreshAll}
        />
      ) : null}

    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Class days                                                                 */
/* -------------------------------------------------------------------------- */

function ClassDaysPanel({
  month,
  days,
  loading,
  error,
  onRetry,
  onChanged,
}: {
  month: string;
  days: ClassDayRow[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onChanged: () => void;
}) {
  const { bootstrap, has } = useAuth();
  const toast = useToast();
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState('');
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);
  const [editingDay, setEditingDay] = useState<ClassDayRow | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editLabel, setEditLabel] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    if (!classId && bootstrap?.classes?.length) setClassId(String(bootstrap.classes[0].id));
  }, [bootstrap?.classes, classId]);

  useEffect(() => {
    if (month) setDate(`${month}-01`);
  }, [month]);

  const addDay = async () => {
    if (!classId || !date) return;
    setSaving(true);
    try {
      const result = await api<{ added: number }>('/contributions/class-days', {
        method: 'POST',
        body: JSON.stringify({ classId: Number(classId), dates: [date], label: label.trim() || null }),
      });
      if (result.added === 0) {
        toast.info('Already scheduled', 'That class day already exists.');
      } else {
        toast.success('Class day added', formatDate(date));
      }
      setLabel('');
      onChanged();
    } catch (err) {
      toast.error('Could not add class day', errorDetails(err));
    } finally {
      setSaving(false);
    }
  };

  const removeDay = async (id: number) => {
    setRemoving(id);
    try {
      await api(`/contributions/class-days/${id}`, { method: 'DELETE' });
      toast.success('Class day removed', 'Per-class-day contributions will be recalculated.');
      onChanged();
    } catch (err) {
      toast.error('Could not remove class day', errorDetails(err));
    } finally {
      setRemoving(null);
    }
  };

  const openEdit = (row: ClassDayRow) => {
    setEditingDay(row);
    setEditDate(row.date);
    setEditLabel(row.label ?? '');
    setEditError(null);
  };

  const saveEdit = async () => {
    if (!editingDay) return;
    if (!editDate) {
      setEditError('Choose a date.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await api(`/contributions/class-days/${editingDay.id}`, {
        method: 'PUT',
        body: JSON.stringify({ date: editDate, label: editLabel.trim() || null }),
      });
      toast.success('Class day updated', formatDate(editDate));
      setEditingDay(null);
      onChanged();
    } catch (err) {
      const message = errorDetails(err);
      setEditError(message);
      toast.error('Could not update class day', message);
    } finally {
      setSavingEdit(false);
    }
  };

  const grouped = new Map<number, { className: string; rows: ClassDayRow[] }>();
  for (const row of days) {
    if (!grouped.has(row.classId)) grouped.set(row.classId, { className: row.className, rows: [] });
    grouped.get(row.classId)!.rows.push(row);
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[0.8fr_1.2fr]">
      {has('contributions.manage') ? (
        <Panel title="Schedule a class day" subtitle={`Add dates used to calculate per-class-day contributions for ${monthLabel(month)}.`}>
          <div className="space-y-4">
            <Field label="Class" required htmlFor="day-class">
              <Select id="day-class" value={classId} onChange={(event) => setClassId(event.target.value)}>
                {(bootstrap?.classes ?? []).map((klass) => (
                  <option key={klass.id} value={klass.id}>
                    {klass.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date" required htmlFor="day-date">
              <Input id="day-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
            </Field>
            <Field label="Label" hint="Optional, e.g. â€œRevision dayâ€." htmlFor="day-label">
              <Input id="day-label" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Optional label" />
            </Field>
            <Button variant="primary" onClick={addDay} loading={saving} icon={<CalendarPlus className="h-4 w-4" />} className="w-full">
              Add class day
            </Button>
            <p className="text-xs leading-relaxed text-slate-500">
              Classes using the per-class-day contribution method are charged for each scheduled date in the month.
              Removing a date recalculates affected obligations.
            </p>
          </div>
        </Panel>
      ) : null}

      <Panel
        title={`Scheduled class days â€” ${monthLabel(month)}`}
        subtitle="Dates used for per-class-day contribution calculations"
        noPadding
        className={has('contributions.manage') ? '' : 'xl:col-span-2'}
      >
        {loading && days.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-400">Loading class daysâ€¦</p>
        ) : error ? (
          <div className="p-4">
            <ErrorState message={error} onRetry={onRetry} />
          </div>
        ) : days.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No class days scheduled"
            description="Add dates to support per-class-day contribution calculations."
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {[...grouped.entries()].map(([id, group]) => (
              <div key={id} className="px-5 py-4">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-semibold text-slate-800">{group.className}</p>
                  <Badge tone="indigo">{group.rows.length} days</Badge>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {group.rows.map((row) => (
                    <span
                      key={row.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-600"
                    >
                      {formatDate(row.date)}
                      {row.label ? <span className="text-slate-400">Â· {row.label}</span> : null}
                      {has('contributions.manage') ? (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(row)}
                            className="ml-0.5 rounded p-0.5 text-slate-400 transition hover:bg-white hover:text-indigo-600"
                            aria-label={`Edit ${row.date}`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeDay(row.id)}
                            disabled={removing === row.id}
                            className="rounded p-0.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                            aria-label={`Remove ${row.date}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </>
                      ) : null}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Modal
        open={Boolean(editingDay)}
        onClose={() => setEditingDay(null)}
        title="Edit class day"
        description={editingDay ? `${editingDay.className} · ${monthLabel(month)}` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditingDay(null)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button variant="primary" onClick={saveEdit} loading={savingEdit}>
              Save class day
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Date" required htmlFor="edit-day-date" error={editError}>
            <Input
              id="edit-day-date"
              type="date"
              value={editDate}
              onChange={(event) => setEditDate(event.target.value)}
            />
          </Field>
          <Field label="Label" hint="Optional, e.g. revision day." htmlFor="edit-day-label">
            <Input
              id="edit-day-label"
              value={editLabel}
              onChange={(event) => setEditLabel(event.target.value)}
              placeholder="Optional label"
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
