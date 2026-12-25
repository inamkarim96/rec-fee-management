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
import type { FeeStructure, FeeSummaryClass, Student } from '../lib/types';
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
  SummaryMetrics,
  Tabs,
  Textarea,
} from '../components/ui';
import StudentPicker, { type StudentOption } from '../components/StudentPicker';
import ContributionStructuresPanel from '../components/ContributionStructuresPanel';
import { DataTable, type DataTableColumn } from '../components/DataTable';

interface FeeSummaryResponse {
  month: string;
  monthLabel: string;
  today: string;
  classes: FeeSummaryClass[];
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

export default function ContributionStructurePage() {
  const { bootstrap, has } = useAuth();
  const toast = useToast();
  const [month, setMonth] = useState(bootstrap?.currentPeriod ?? '');
  const [tab, setTab] = useState<TabKey>('overview');

  const summary = useApi<FeeSummaryResponse>(`/fees/fee-summary${qs({ month })}`);
  const days = useApi<{ month: string; rows: ClassDayRow[] }>(`/fees/class-days${qs({ month })}`);

  const refreshAll = () => {
    summary.refetch();
    days.refetch();
  };

  return (
    <div>
      <PageHeader
        eyebrow="School setup"
        title="Contribution structure"
        subtitle="Set monthly or per-class-day contributions, manage overrides and schedule class days."
        actions={
          <div className="w-full min-w-0 sm:w-[170px]">
            <Field label="Month" htmlFor="structure-month" className="min-w-0">
              <Input
                id="structure-month"
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
                aria-label="Contribution month"
              />
            </Field>
          </div>
        }
      />

      <div className="mb-5">
        <Tabs
          items={[
            { key: 'overview', label: 'Overview' },
            { key: 'structures', label: 'Contribution structures' },
            ...(bootstrap?.tuitionFeeEnabled !== false ? [{ key: 'days' as const, label: 'Class days', count: days.data?.rows.length }] : []),
          ]}
          value={tab}
          onChange={(value) => setTab(value as TabKey)}
        />
      </div>

      {tab === 'overview' ? (
        summary.loading && !summary.data ? (
          <PageLoader label="Loading contribution summary…" />
        ) : summary.error && !summary.data ? (
          <ErrorState message={summary.error} onRetry={summary.refetch} />
        ) : summary.data ? (
          <div className="space-y-5">
            <div className="grid gap-3 min-[380px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
              <StatCard label="Expected" value={<Money value={summary.data.summary.totalExpectedPaisa} />} sub={monthLabel(summary.data.month)} icon={CircleDollarSign} tone="indigo" />
              <StatCard label="Collected" value={<Money value={summary.data.summary.totalCollectionPaisa} />} sub={`${summary.data.summary.studentsPaid} paid · ${summary.data.summary.studentsPartial} partial`} icon={TrendingUp} tone="emerald" />
              <StatCard
                label="Outstanding"
                value={
                  <Money
                    value={summary.data.summary.totalOutstandingPaisa}
                    tone={summary.data.summary.totalOutstandingPaisa > 0 ? 'negative' : 'default'}
                  />
                }
                sub={`${summary.data.summary.studentsNoPayment} students with no payment`}
                icon={Wallet}
                tone={summary.data.summary.totalOutstandingPaisa > 0 ? 'due' : 'emerald'}
              />
              <StatCard label="Collection rate" value={percent(summary.data.summary.collectionRate)} sub={`${summary.data.summary.totalStudents} students`} icon={GraduationCap} tone="sky" />
            </div>

            <Panel
              title={`Class contribution summary — ${monthLabel(summary.data.month)}`}
              subtitle="Effective contribution configuration and month-to-date performance for each class"
              noPadding
            >
              <DataTable
                rows={summary.data.classes}
                rowKey={(row) => row.classId}
                columns={classSummaryColumns({
                  canManage: has('fees.manage'),
                  onSetContribution: () => setTab('structures'),
                }).filter((column) => bootstrap?.tuitionFeeEnabled !== false ||
                  !['configuration', 'classDays'].includes(column.key))}
                renderCard={(row) => (
                  <ClassSummaryCard
                    row={row}
                    tuitionEnabled={bootstrap?.tuitionFeeEnabled !== false}
                    canManage={has('fees.manage')}
                    onSetContribution={() => setTab('structures')}
                  />
                )}
              />
            </Panel>

            <div className="rounded-xl border border-primary/20 bg-primary-soft/50 px-4 py-3 text-sm leading-relaxed text-slate-700">
              <strong className="font-semibold text-ink">How contributions are calculated:</strong> student overrides take priority, then the class contribution
              structure effective for the month. {bootstrap?.tuitionFeeEnabled !== false
                ? 'Per-class-day contributions multiply the rate by the number of scheduled class days for that class and month. ' : ''}
              Historical obligations are preserved when structures change.
            </div>
          </div>
        ) : null
      ) : null}

      {tab === 'structures' ? (
        <ContributionStructuresPanel onChanged={refreshAll} />
      ) : null}


      {tab === 'days' && bootstrap?.tuitionFeeEnabled !== false ? (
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

function classSummaryColumns({
  canManage,
  onSetContribution,
}: {
  canManage: boolean;
  onSetContribution: () => void;
}): DataTableColumn<FeeSummaryClass>[] {
  const columns: DataTableColumn<FeeSummaryClass>[] = [
    {
      key: 'class',
      header: 'Class',
      primary: true,
      cell: (row) => (
        <>
          <p className="font-medium text-ink">{row.className}</p>
          <p className="text-sm text-muted">{row.totalStudents} students</p>
        </>
      ),
    },
    {
      key: 'configuration',
      header: 'Contribution configuration',
      cell: (row) =>
        row.feeStructure ? (
          <div>
            <Badge tone={row.feeStructure.method === 'class_day' ? 'violet' : 'indigo'}>
              {row.feeStructure.method === 'class_day' ? 'Per class day' : 'Monthly'}
            </Badge>
            <p className="mt-1 text-sm font-medium text-slate-700">
              {formatMoney(row.feeStructure.amountPaisa)}
              {row.feeStructure.method === 'class_day' ? ' / day' : ' / month'}
            </p>
            <p className="text-sm text-muted">
              from {monthLabel(row.feeStructure.effectiveFrom)}
              {row.feeStructure.effectiveTo ? ` to ${monthLabel(row.feeStructure.effectiveTo)}` : ''}
            </p>
          </div>
        ) : (
          <span className="text-sm font-medium text-amber-700">Not configured</span>
        ),
    },
    { key: 'overrides', header: 'Overrides', align: 'right', cell: (row) => row.studentOverrides },
    { key: 'classDays', header: 'Class days', align: 'right', cell: (row) => row.classDays },
    {
      key: 'expected',
      header: 'Expected',
      align: 'right',
      cell: (row) => <Money value={row.expectedPaisa} muted />,
    },
    {
      key: 'collected',
      header: 'Collected',
      align: 'right',
      highlight: true,
      cell: (row) => (
        <span className="font-medium">
          <Money value={row.collectionPaisa} />
        </span>
      ),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      cell: (row) =>
        row.outstandingPaisa > 0 ? (
          <span className="text-due">
            <Money value={row.outstandingPaisa} tone="negative" />
          </span>
        ) : (
          <span className="text-emerald-700">Clear</span>
        ),
    },
    {
      key: 'rate',
      header: 'Rate',
      align: 'right',
      cell: (row) => {
        const rate = row.expectedPaisa ? (row.collectionPaisa / row.expectedPaisa) * 100 : 0;
        return (
          <div className="flex items-center justify-end gap-2">
            <ProgressBar
              value={rate}
              tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
              className="w-14"
            />
            <span className="w-12 text-right text-sm font-medium text-slate-600">{percent(rate, 0)}</span>
          </div>
        );
      },
    },
  ];

  if (canManage) {
    columns.push({
      key: 'actions',
      header: 'Actions',
      align: 'right',
      srOnlyHeader: true,
      sticky: true,
      cell: () => (
        <Button
          size="sm"
          variant="secondary"
          icon={<Settings2 className="h-4 w-4" />}
          onClick={onSetContribution}
        >
          Set contribution
        </Button>
      ),
    });
  }

  return columns;
}

function ClassSummaryCard({
  row,
  tuitionEnabled,
  canManage,
  onSetContribution,
}: {
  row: FeeSummaryClass;
  tuitionEnabled: boolean;
  canManage: boolean;
  onSetContribution: () => void;
}) {
  const rate = row.expectedPaisa ? (row.collectionPaisa / row.expectedPaisa) * 100 : 0;
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-base font-semibold text-ink">{row.className}</p>
          <p className="break-words text-sm text-muted">
            {row.totalStudents} students
            {tuitionEnabled ? ` · ${row.studentOverrides} overrides · ${row.classDays} class days` : ''}
          </p>
        </div>
        {tuitionEnabled ? (row.feeStructure ? (
          <div className="shrink-0 text-right">
            <Badge tone={row.feeStructure.method === 'class_day' ? 'violet' : 'indigo'}>
              {row.feeStructure.method === 'class_day' ? 'Per class day' : 'Monthly'}
            </Badge>
            <p className="mt-1 text-sm font-medium text-slate-700">
              {formatMoney(row.feeStructure.amountPaisa)}
              {row.feeStructure.method === 'class_day' ? ' / day' : ' / month'}
            </p>
            <p className="mt-0.5 text-sm text-muted">
              from {monthLabel(row.feeStructure.effectiveFrom)}
              {row.feeStructure.effectiveTo ? ` to ${monthLabel(row.feeStructure.effectiveTo)}` : ''}
            </p>
          </div>
        ) : (
          <Badge tone="amber">Not configured</Badge>
        )) : null}
      </div>
      <SummaryMetrics
        className="mt-2"
        items={[
          { label: 'Expected', value: <Money value={row.expectedPaisa} muted /> },
          { label: 'Collected', value: <Money value={row.collectionPaisa} />, tone: 'strong' },
          {
            label: 'Outstanding',
            value: row.outstandingPaisa > 0 ? <Money value={row.outstandingPaisa} tone="negative" /> : 'Clear',
            tone: row.outstandingPaisa > 0 ? 'negative' : 'positive',
          },
        ]}
      />
      <div className="mt-2 flex items-center gap-2">
        <ProgressBar
          value={rate}
          tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
          className="flex-1"
        />
        <span className="w-12 text-right text-sm font-medium text-slate-600">{percent(rate, 0)}</span>
      </div>
      {canManage ? (
        <div className="mt-3 border-t border-line pt-3">
          <Button
            size="sm"
            variant="secondary"
            className="w-full"
            icon={<Settings2 className="h-4 w-4" />}
            onClick={onSetContribution}
          >
            Set contribution
          </Button>
        </div>
      ) : null}
    </>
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
      const result = await api<{ added: number }>('/fees/class-days', {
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
      await api(`/fees/class-days/${id}`, { method: 'DELETE' });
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
      await api(`/fees/class-days/${editingDay.id}`, {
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
      {has('fees.manage') ? (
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
            <Field label="Label" hint="Optional, e.g. “Revision day”." htmlFor="day-label">
              <Input id="day-label" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Optional label" />
            </Field>
            <Button variant="primary" onClick={addDay} loading={saving} icon={<CalendarPlus className="h-4 w-4" />} className="w-full">
              Add class day
            </Button>
            <p className="text-sm leading-relaxed text-muted">
              Classes using the per-class-day contribution method are charged for each scheduled date in the month.
              Removing a date recalculates affected obligations.
            </p>
          </div>
        </Panel>
      ) : null}

      <Panel
        title={`Scheduled class days — ${monthLabel(month)}`}
        subtitle="Dates used for per-class-day contribution calculations"
        noPadding
        className={has('fees.manage') ? '' : 'xl:col-span-2'}
      >
        {loading && days.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted">Loading class days…</p>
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
          <div className="divide-y divide-line">
            {[...grouped.entries()].map(([id, group]) => (
              <div key={id} className="px-4 py-4 sm:px-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="text-base font-semibold text-ink">{group.className}</p>
                  <Badge tone="indigo">{group.rows.length} days</Badge>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {group.rows.map((row) => (
                    <div
                      key={row.id}
                      className="flex min-h-12 min-w-0 items-center justify-between gap-2 rounded-xl border border-line bg-slate-50 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink">{formatDate(row.date)}</p>
                        {row.label ? (
                          <p className="break-words text-sm text-muted">{row.label}</p>
                        ) : null}
                      </div>
                      {has('fees.manage') ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <IconButton
                            label={`Edit ${row.date}`}
                            icon={Pencil}
                            variant="secondary"
                            onClick={() => openEdit(row)}
                          />
                          <IconButton
                            label={`Remove ${row.date}`}
                            icon={Trash2}
                            variant="danger"
                            disabled={removing === row.id}
                            onClick={() => removeDay(row.id)}
                          />
                        </div>
                      ) : null}
                    </div>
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
