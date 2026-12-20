import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarRange,
  ChevronRight,
  CircleDollarSign,
  GraduationCap,
  TrendingUp,
  UserRound,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { api, errorDetails, qs, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDate, percent } from '../lib/format';
import type { SessionClassRow, SessionMonthRow, SessionReport, SessionStudent } from '../lib/types';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Money,
  PageLoader,
  Panel,
  ProgressBar,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
} from '../components/ui';
import ExportButtons from '../components/ExportButtons';
import { DataTable, type DataTableColumn } from '../components/DataTable';

type TabKey = 'overview' | 'students';

export default function SessionDetailPage() {
  const { id } = useParams();
  const { bootstrap, has } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('overview');
  const [classId, setClassId] = useState('');
  const [confirmEnroll, setConfirmEnroll] = useState(false);
  const [enrolling, setEnrolling] = useState(false);

  const report = useApi<SessionReport>(id ? `/sessions/${id}/report` : null, [id]);
  const students = useApi<{ rows: SessionStudent[]; total: number }>(
    id ? `/sessions/${id}/students${qs({ classId })}` : null,
    [id, classId],
  );
  const candidates = useApi<{ eligible: number; missing_class: number }>(
    id ? `/sessions/${id}/enrollment-candidates` : null,
    [id],
  );

  const data = report.data;
  const session = data?.session;
  const rows = students.data?.rows ?? [];
  const canEnrollExisting = has('promotions.manage');
  const collectionRate =
    data && data.money.expectedPaisa
      ? percent((data.money.collectedPaisa / data.money.expectedPaisa) * 100)
      : '0.0%';

  const classesWithStudents = useMemo(
    () => (data?.classes ?? []).filter((c) => c.students > 0),
    [data],
  );

  const enrollExisting = async () => {
    if (!id) return;
    setEnrolling(true);
    try {
      const result = await api<{ enrolled: number; eligible: number; missing_class: number }>(
        `/sessions/${id}/enroll-existing`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      toast.success(
        result.enrolled ? 'Students enrolled' : 'No new students to enroll',
        result.enrolled
          ? `${result.enrolled} active student${result.enrolled === 1 ? '' : 's'} added to this session.`
          : 'All eligible students are already enrolled.',
      );
      setConfirmEnroll(false);
      students.refetch();
      report.refetch();
      candidates.refetch();
    } catch (err) {
      toast.error('Could not enroll students', errorDetails(err));
    } finally {
      setEnrolling(false);
    }
  };

  if (report.loading && !data) return <PageLoader label="Loading session…" />;
  if (report.error && !data) return <ErrorState message={report.error} onRetry={report.refetch} />;
  if (!data || !session) {
    return (
      <EmptyState
        icon={CalendarRange}
        title="Session not found"
        description="This academic session may have been removed."
      />
    );
  }

  return (
    <div>
      <div className="mb-4">
        <Link
          to="/sessions"
          className="-ml-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-indigo-700"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" /> All academic sessions
        </Link>
      </div>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600">
            Academic session
            <StatusBadge status={session.status} />
            {session.isCurrent ? <Badge tone="indigo">Current</Badge> : null}
          </div>
          <h1 className="page-title">{session.name}</h1>
          <p className="page-subtitle">
            {formatDate(session.startDate)} → {formatDate(session.endDate)}
          </p>
        </div>
        <ExportButtons
          path={`/sessions/${session.id}/report/export`}
          filename={`session-${session.name}`}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Enrolled students"
          value={data.counts.enrolled.toLocaleString()}
          sub={`${data.counts.total} total records`}
          icon={Users}
          tone="sky"
        />
        <StatCard
          label="Expected contributions"
          value={<Money value={data.money.expectedPaisa} />}
          sub={<Money value={data.money.netExpectedPaisa} />}
          icon={TrendingUp}
          tone="indigo"
        />
        <StatCard
          label="Collected"
          value={<Money value={data.money.collectedPaisa} />}
          sub={`${collectionRate} of expected`}
          icon={Wallet}
          tone="emerald"
        />
        <StatCard
          label="Outstanding"
          value={<Money value={data.money.outstandingPaisa} />}
          sub={<span className="text-slate-500">Discounts <Money value={data.money.discountPaisa} muted /></span>}
          icon={CircleDollarSign}
          tone={data.money.outstandingPaisa > 0 ? 'rose' : 'emerald'}
        />
      </div>

      <div className="my-5">
        <Tabs
          items={[
            { key: 'overview', label: 'Overview' },
            { key: 'students', label: 'Students', count: data.counts.total },
          ]}
          value={tab}
          onChange={(value) => setTab(value)}
        />
      </div>

      {tab === 'overview' ? (
        <div className="space-y-5">
          <Panel
            title="Lifecycle"
            subtitle="Newly admitted students, promotion outcomes and current enrolments for this session."
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              <LifecycleStat label="Newly admitted" value={data.counts.admitted} tone="sky" />
              <LifecycleStat label="Promoted" value={data.counts.promoted} tone="emerald" />
              <LifecycleStat label="Repeated" value={data.counts.repeated} tone="amber" />
              <LifecycleStat label="Graduated" value={data.counts.graduated} tone="violet" />
              <LifecycleStat label="Withdrawn" value={data.counts.withdrawn} tone="rose" />
              <LifecycleStat label="Still enrolled" value={data.counts.enrolled} tone="indigo" />
            </div>
          </Panel>

          <Panel
            title="Monthly breakdown"
            subtitle="Expected contributions, collections and component split for each month of the session."
            noPadding
          >
            {data.months.length === 0 ? (
              <EmptyState title="No monthly records" description="No contribution obligations have been generated for this session yet." />
            ) : (
              <DataTable
                rows={data.months}
                rowKey={(month) => month.period}
                columns={monthColumns()}
                renderCard={(month) => <MonthCard month={month} />}
              />
            )}
          </Panel>

          <Panel
            title="Class breakdown"
            subtitle="Enrolment counts and finances for each class in this session."
            noPadding
          >
            {classesWithStudents.length === 0 ? (
              <EmptyState title="No class enrolments" description="Students will appear here once they are enrolled in this session." />
            ) : (
              <DataTable
                rows={classesWithStudents}
                rowKey={(row) => row.classId}
                columns={sessionClassColumns()}
                renderCard={(row) => <SessionClassCard row={row} />}
              />
            )}
          </Panel>
        </div>
      ) : (
        <Panel
          title="Session students"
          subtitle="Every student enrolled in this academic session with their class and outcome."
          action={
            <div className="flex flex-wrap items-end gap-3">
              {canEnrollExisting ? (
                <Button
                  variant="secondary"
                  onClick={() => setConfirmEnroll(true)}
                  disabled={candidates.loading || (candidates.data?.eligible ?? 0) === 0 || session.status === 'closed'}
                >
                  <UserPlus className="mr-1.5 h-4 w-4" />
                  Enroll existing ({candidates.data?.eligible ?? '…'})
                </Button>
              ) : null}
              <div className="w-full min-w-0 sm:w-48">
                <Field label="Filter by class">
                  <Select value={classId} onChange={(event) => setClassId(event.target.value)}>
                    <option value="">All classes</option>
                    {(bootstrap?.classes ?? []).map((klass) => (
                      <option key={klass.id} value={klass.id}>
                        {klass.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>
          }
          noPadding
        >
          {students.loading && !students.data ? (
            <PageLoader label="Loading students…" />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={UserRound}
              title="No students in this session"
              description={canEnrollExisting
                ? 'Creating a session does not enroll students. Use Enroll existing to add active students in their current classes, or use Promotions to move students up from a previous session.'
                : 'Students must be enrolled into this session or promoted from a previous session before they appear here.'}
            />
          ) : (
            <DataTable
              rows={rows}
              rowKey={(row) => `${row.studentId}-${row.classId}`}
              columns={sessionStudentColumns()}
            />
          )}
        </Panel>
      )}
      <ConfirmDialog
        open={confirmEnroll}
        onClose={() => setConfirmEnroll(false)}
        onConfirm={enrollExisting}
        title="Enroll existing students?"
        confirmLabel="Enroll students"
        loading={enrolling}
        description={
          <>
            This will add {candidates.data?.eligible ?? 0} active students who are not yet enrolled, using each student’s current class. Students already in this session will be left unchanged.
            {candidates.data?.missing_class ? ` ${candidates.data.missing_class} active student(s) without a class will be skipped.` : ''}
            {' '}For a new school year where students should move up, use Promotions first.
          </>
        }
      />
    </div>
  );
}

function LifecycleStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'sky' | 'emerald' | 'amber' | 'violet' | 'rose' | 'indigo';
}) {
  const tones: Record<string, string> = {
    sky: 'border-sky-100 bg-sky-50/50 text-sky-700',
    emerald: 'border-emerald-100 bg-emerald-50/50 text-emerald-700',
    amber: 'border-amber-100 bg-amber-50/50 text-amber-700',
    violet: 'border-violet-100 bg-violet-50/50 text-violet-700',
    rose: 'border-rose-100 bg-rose-50/50 text-rose-700',
    indigo: 'border-indigo-100 bg-indigo-50/50 text-indigo-700',
  };
  return (
    <div className={`min-w-0 rounded-xl border px-3.5 py-3 ${tones[tone]}`}>
      <div className="flex items-start gap-1.5 text-[11px] font-semibold uppercase tracking-wide">
        <GraduationCap className="mt-0.5 h-3.5 w-3.5 shrink-0" />{' '}
        <span className="min-w-0 break-words">{label}</span>
      </div>
      <p className="mt-1 break-words text-xl font-semibold tabular-nums sm:text-2xl">{value.toLocaleString()}</p>
    </div>
  );
}

function monthColumns(): DataTableColumn<SessionMonthRow>[] {
  return [
    {
      key: 'month',
      header: 'Month',
      primary: true,
      cell: (month) => <span className="font-medium text-slate-900">{month.monthLabel}</span>,
    },
    {
      key: 'expected',
      header: 'Expected',
      align: 'right',
      cell: (month) => <Money value={month.expectedPaisa} muted />,
    },
    {
      key: 'collected',
      header: 'Collected',
      align: 'right',
      highlight: true,
      cell: (month) => (
        <span className="font-medium">
          <Money value={month.collectedPaisa} />
        </span>
      ),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      cell: (month) =>
        month.outstandingPaisa > 0 ? (
          <span className="text-rose-600">
            <Money value={month.outstandingPaisa} tone="negative" />
          </span>
        ) : (
          <span className="text-emerald-600">Clear</span>
        ),
    },
    {
      key: 'tuition',
      header: 'Tuition',
      align: 'right',
      showFrom: 'lg',
      cell: (month) => (
        <span className="text-slate-600">
          <Money value={month.tuitionPaisa} muted />
        </span>
      ),
    },
    {
      key: 'transport',
      header: 'Transport',
      align: 'right',
      showFrom: 'lg',
      cell: (month) => (
        <span className="text-slate-600">
          <Money value={month.transportPaisa} muted />
        </span>
      ),
    },
    {
      key: 'other',
      header: 'Other',
      align: 'right',
      showFrom: 'lg',
      cell: (month) => (
        <span className="text-slate-600">
          <Money value={month.otherPaisa} muted />
        </span>
      ),
    },
    {
      key: 'discount',
      header: 'Discount',
      align: 'right',
      showFrom: 'lg',
      cell: (month) => (
        <span className="text-slate-600">
          <Money value={month.discountPaisa} muted />
        </span>
      ),
    },
    {
      key: 'progress',
      header: 'Progress',
      className: 'w-32',
      showFrom: 'lg',
      cell: (month) => {
        const rate = month.expectedPaisa ? (month.collectedPaisa / month.expectedPaisa) * 100 : 0;
        return (
          <div className="flex items-center gap-2">
            <ProgressBar value={rate} tone={rate >= 100 ? 'emerald' : rate > 0 ? 'amber' : 'rose'} />
            <span className="w-9 shrink-0 text-right text-[11px] text-slate-500">{percent(rate)}</span>
          </div>
        );
      },
    },
  ];
}

function sessionClassColumns(): DataTableColumn<SessionClassRow>[] {
  return [
    {
      key: 'class',
      header: 'Class',
      primary: true,
      cell: (row) => <span className="font-medium text-slate-900">{row.className}</span>,
    },
    { key: 'students', header: 'Students', align: 'right', cell: (row) => row.students },
    {
      key: 'expected',
      header: 'Expected',
      align: 'right',
      showFrom: 'lg',
      cell: (row) => <Money value={row.expectedPaisa} muted />,
    },
    {
      key: 'collected',
      header: 'Collected',
      align: 'right',
      highlight: true,
      cell: (row) => (
        <span className="font-medium">
          <Money value={row.collectedPaisa} />
        </span>
      ),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      cell: (row) =>
        row.outstandingPaisa > 0 ? (
          <span className="text-rose-600">
            <Money value={row.outstandingPaisa} tone="negative" />
          </span>
        ) : (
          <span className="text-emerald-600">Clear</span>
        ),
    },
    {
      key: 'transport',
      header: 'Transport',
      align: 'right',
      showFrom: 'lg',
      cell: (row) => (
        <span className="text-slate-600">
          <Money value={row.transportPaisa} muted />
        </span>
      ),
    },
    {
      key: 'discount',
      header: 'Discount',
      align: 'right',
      showFrom: 'lg',
      cell: (row) => (
        <span className="text-slate-600">
          <Money value={row.discountPaisa} muted />
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      srOnlyHeader: true,
      cell: (row) => (
        <Link
          to={`/classes/${row.classId}`}
          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
        >
          Open <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      ),
    },
  ];
}

function sessionStudentColumns(): DataTableColumn<SessionStudent>[] {
  return [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (row) => (
        <>
          <Link to={`/students/${row.studentId}`} className="font-medium text-slate-900 hover:text-indigo-700">
            {row.name}
          </Link>
          <p className="text-[11px] text-slate-400">
            {row.registrationNo} · {row.fatherName}
          </p>
        </>
      ),
    },
    {
      key: 'class',
      header: 'Class',
      cell: (row) => <span className="text-slate-700">{row.className}</span>,
    },
    {
      key: 'enrolled',
      header: 'Enrolled',
      showFrom: 'lg',
      cell: (row) => <span className="text-sm text-slate-500">{formatDate(row.enrolledOn)}</span>,
    },
    {
      key: 'completed',
      header: 'Completed',
      showFrom: 'lg',
      cell: (row) => (
        <span className="text-sm text-slate-500">{row.completedOn ? formatDate(row.completedOn) : '—'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      highlight: true,
      cell: (row) => <StatusBadge status={row.outcome ?? row.enrollmentStatus} />,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      srOnlyHeader: true,
      cell: (row) => (
        <Link
          to={`/students/${row.studentId}`}
          className="-my-1 inline-flex min-h-10 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-medium text-indigo-600 hover:bg-indigo-50 hover:text-indigo-800"
        >
          View <ChevronRight className="h-3.5 w-3.5 shrink-0" />
        </Link>
      ),
    },
  ];
}

function MonthCard({ month }: { month: SessionMonthRow }) {
  const rate = month.expectedPaisa ? (month.collectedPaisa / month.expectedPaisa) * 100 : 0;
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 break-words font-medium text-slate-900">{month.monthLabel}</p>
        <span className="shrink-0 text-xs font-semibold text-slate-600">{percent(rate)}</span>
      </div>
      <ProgressBar
        value={rate}
        tone={rate >= 100 ? 'emerald' : rate > 0 ? 'amber' : 'rose'}
        className="mt-2"
      />
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs min-[380px]:grid-cols-3">
        <div className="min-w-0">
          <p className="text-slate-400">Expected</p>
          <p className="break-words font-medium text-slate-700 [overflow-wrap:anywhere]">
            <Money value={month.expectedPaisa} muted />
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-slate-400">Collected</p>
          <p className="break-words font-medium text-slate-900 [overflow-wrap:anywhere]">
            <Money value={month.collectedPaisa} />
          </p>
        </div>
        <div className="min-w-0 text-left min-[380px]:text-right">
          <p className="text-slate-400">Outstanding</p>
          <p className={month.outstandingPaisa > 0 ? 'break-words font-medium text-rose-600 [overflow-wrap:anywhere]' : 'break-words font-medium text-emerald-600'}>
            {month.outstandingPaisa > 0 ? <Money value={month.outstandingPaisa} /> : 'Clear'}
          </p>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
        <span className="break-words">Tuition <Money value={month.tuitionPaisa} muted /></span>
        <span className="break-words">Transport <Money value={month.transportPaisa} muted /></span>
        <span className="break-words">Other <Money value={month.otherPaisa} muted /></span>
        {month.discountPaisa > 0 ? (
          <span className="break-words">Discount <Money value={month.discountPaisa} muted /></span>
        ) : null}
      </div>
    </>
  );
}

function SessionClassCard({ row }: { row: SessionClassRow }) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-medium text-slate-900">{row.className}</p>
          <p className="text-[11px] text-slate-400">{row.students} students</p>
        </div>
        <Link
          to={`/classes/${row.classId}`}
          className="-my-1 -mr-1 inline-flex min-h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-medium text-indigo-600 hover:bg-indigo-50 hover:text-indigo-800"
        >
          Open <ChevronRight className="h-3.5 w-3.5 shrink-0" />
        </Link>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs min-[380px]:grid-cols-3">
        <div className="min-w-0">
          <p className="text-slate-400">Expected</p>
          <p className="break-words font-medium text-slate-700 [overflow-wrap:anywhere]">
            <Money value={row.expectedPaisa} muted />
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-slate-400">Collected</p>
          <p className="break-words font-medium text-slate-900 [overflow-wrap:anywhere]">
            <Money value={row.collectedPaisa} />
          </p>
        </div>
        <div className="min-w-0 text-left min-[380px]:text-right">
          <p className="text-slate-400">Outstanding</p>
          <p className={row.outstandingPaisa > 0 ? 'break-words font-medium text-rose-600 [overflow-wrap:anywhere]' : 'break-words font-medium text-emerald-600'}>
            {row.outstandingPaisa > 0 ? <Money value={row.outstandingPaisa} /> : 'Clear'}
          </p>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
        <span className="break-words">Transport <Money value={row.transportPaisa} muted /></span>
        {row.discountPaisa > 0 ? <span className="break-words">Discount <Money value={row.discountPaisa} muted /></span> : null}
      </div>
    </>
  );
}
