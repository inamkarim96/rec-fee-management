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
import { formatDate, formatMoney, percent } from '../lib/format';
import type { SessionReport, SessionStudent } from '../lib/types';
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
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-indigo-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> All academic sessions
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
            subtitle="Promotion outcomes recorded for the students enrolled in this session."
          >
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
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
              <>
                <div className="divide-y divide-slate-100 md:hidden">
                  {data.months.map((month) => {
                    const rate = month.expectedPaisa
                      ? (month.collectedPaisa / month.expectedPaisa) * 100
                      : 0;
                    return (
                      <div key={month.period} className="px-4 py-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-medium text-slate-900">{month.monthLabel}</p>
                          <span className="text-xs font-semibold text-slate-600">{percent(rate)}</span>
                        </div>
                        <ProgressBar
                          value={rate}
                          tone={rate >= 100 ? 'emerald' : rate > 0 ? 'amber' : 'rose'}
                          className="mt-2"
                        />
                        <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                          <div>
                            <p className="text-slate-400">Expected</p>
                            <p className="font-medium text-slate-700">
                              <Money value={month.expectedPaisa} muted />
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-400">Collected</p>
                            <p className="font-medium text-slate-900">
                              <Money value={month.collectedPaisa} />
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-slate-400">Outstanding</p>
                            <p className={month.outstandingPaisa > 0 ? 'font-medium text-rose-600' : 'font-medium text-emerald-600'}>
                              {month.outstandingPaisa > 0 ? <Money value={month.outstandingPaisa} /> : 'Clear'}
                            </p>
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                          <span>Tuition <Money value={month.tuitionPaisa} muted /></span>
                          <span>Transport <Money value={month.transportPaisa} muted /></span>
                          <span>Other <Money value={month.otherPaisa} muted /></span>
                          {month.discountPaisa > 0 ? (
                            <span>Discount <Money value={month.discountPaisa} muted /></span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="table-wrap hidden md:block">
                  <table className="w-full">
                    <thead className="thead">
                      <tr>
                        <th className="th">Month</th>
                        <th className="th text-right">Expected</th>
                        <th className="th text-right">Collected</th>
                        <th className="th text-right">Outstanding</th>
                        <th className="th text-right">Tuition</th>
                        <th className="th text-right">Transport</th>
                        <th className="th text-right">Other</th>
                        <th className="th text-right">Discount</th>
                        <th className="th">Progress</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.months.map((month) => {
                        const rate = month.expectedPaisa
                          ? (month.collectedPaisa / month.expectedPaisa) * 100
                          : 0;
                        return (
                          <tr key={month.period} className="tr">
                            <td className="td font-medium text-slate-900">{month.monthLabel}</td>
                            <td className="td text-right"><Money value={month.expectedPaisa} muted /></td>
                            <td className="td text-right font-medium"><Money value={month.collectedPaisa} /></td>
                            <td className="td text-right">
                              {month.outstandingPaisa > 0 ? (
                                <span className="text-rose-600"><Money value={month.outstandingPaisa} tone="negative" /></span>
                              ) : (
                                <span className="text-emerald-600">Clear</span>
                              )}
                            </td>
                            <td className="td text-right text-slate-600"><Money value={month.tuitionPaisa} muted /></td>
                            <td className="td text-right text-slate-600"><Money value={month.transportPaisa} muted /></td>
                            <td className="td text-right text-slate-600"><Money value={month.otherPaisa} muted /></td>
                            <td className="td text-right text-slate-600"><Money value={month.discountPaisa} muted /></td>
                            <td className="td w-32">
                              <div className="flex items-center gap-2">
                                <ProgressBar value={rate} tone={rate >= 100 ? 'emerald' : rate > 0 ? 'amber' : 'rose'} />
                                <span className="w-9 shrink-0 text-right text-[11px] text-slate-500">{percent(rate)}</span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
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
              <>
                <div className="divide-y divide-slate-100 md:hidden">
                  {classesWithStudents.map((row) => (
                    <div key={row.classId} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900">{row.className}</p>
                          <p className="text-[11px] text-slate-400">{row.students} students</p>
                        </div>
                        <Link
                          to={`/classes/${row.classId}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                        >
                          Open <ChevronRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                        <div>
                          <p className="text-slate-400">Expected</p>
                          <p className="font-medium text-slate-700">
                            <Money value={row.expectedPaisa} muted />
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Collected</p>
                          <p className="font-medium text-slate-900">
                            <Money value={row.collectedPaisa} />
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-slate-400">Outstanding</p>
                          <p className={row.outstandingPaisa > 0 ? 'font-medium text-rose-600' : 'font-medium text-emerald-600'}>
                            {row.outstandingPaisa > 0 ? <Money value={row.outstandingPaisa} /> : 'Clear'}
                          </p>
                        </div>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                        <span>Transport <Money value={row.transportPaisa} muted /></span>
                        {row.discountPaisa > 0 ? <span>Discount <Money value={row.discountPaisa} muted /></span> : null}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="table-wrap hidden md:block">
                  <table className="w-full">
                    <thead className="thead">
                      <tr>
                        <th className="th">Class</th>
                        <th className="th text-right">Students</th>
                        <th className="th text-right">Expected</th>
                        <th className="th text-right">Collected</th>
                        <th className="th text-right">Outstanding</th>
                        <th className="th text-right">Transport</th>
                        <th className="th text-right">Discount</th>
                        <th className="th" />
                      </tr>
                    </thead>
                    <tbody>
                      {classesWithStudents.map((row) => (
                        <tr key={row.classId} className="tr">
                          <td className="td font-medium text-slate-900">{row.className}</td>
                          <td className="td text-right">{row.students}</td>
                          <td className="td text-right"><Money value={row.expectedPaisa} muted /></td>
                          <td className="td text-right font-medium"><Money value={row.collectedPaisa} /></td>
                          <td className="td text-right">
                            {row.outstandingPaisa > 0 ? (
                              <span className="text-rose-600"><Money value={row.outstandingPaisa} tone="negative" /></span>
                            ) : (
                              <span className="text-emerald-600">Clear</span>
                            )}
                          </td>
                          <td className="td text-right text-slate-600"><Money value={row.transportPaisa} muted /></td>
                          <td className="td text-right text-slate-600"><Money value={row.discountPaisa} muted /></td>
                          <td className="td text-right">
                            <Link
                              to={`/classes/${row.classId}`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                            >
                              Open <ChevronRight className="h-3.5 w-3.5" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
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
              <div className="w-48">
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
            <>
              <div className="divide-y divide-slate-100 md:hidden">
                {rows.map((row) => (
                  <div key={`${row.studentId}-${row.classId}`} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          to={`/students/${row.studentId}`}
                          className="font-medium text-slate-900 hover:text-indigo-700"
                        >
                          {row.name}
                        </Link>
                        <p className="text-[11px] text-slate-400">
                          {row.registrationNo} · s/o {row.fatherName}
                        </p>
                      </div>
                      <StatusBadge status={row.outcome ?? row.enrollmentStatus} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <span className="font-medium text-slate-700">{row.className}</span>
                      <span className="text-slate-300">·</span>
                      <span>Enrolled {formatDate(row.enrolledOn)}</span>
                      {row.completedOn ? (
                        <>
                          <span className="text-slate-300">·</span>
                          <span>Completed {formatDate(row.completedOn)}</span>
                        </>
                      ) : null}
                    </div>
                    <Link
                      to={`/students/${row.studentId}`}
                      className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                    >
                      View student <ChevronRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                ))}
              </div>
              <div className="table-wrap hidden md:block">
                <table className="w-full">
                  <thead className="thead">
                    <tr>
                      <th className="th">Student</th>
                      <th className="th">Class</th>
                      <th className="th">Enrolled</th>
                      <th className="th">Completed</th>
                      <th className="th">Status</th>
                      <th className="th" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={`${row.studentId}-${row.classId}`} className="tr">
                        <td className="td">
                          <Link
                            to={`/students/${row.studentId}`}
                            className="font-medium text-slate-900 hover:text-indigo-700"
                          >
                            {row.name}
                          </Link>
                          <p className="text-[11px] text-slate-400">
                            {row.registrationNo} · {row.fatherName}
                          </p>
                        </td>
                        <td className="td text-slate-700">{row.className}</td>
                        <td className="td text-sm text-slate-500">{formatDate(row.enrolledOn)}</td>
                        <td className="td text-sm text-slate-500">
                          {row.completedOn ? formatDate(row.completedOn) : '—'}
                        </td>
                        <td className="td">
                          <StatusBadge status={row.outcome ?? row.enrollmentStatus} />
                        </td>
                        <td className="td text-right">
                          <Link
                            to={`/students/${row.studentId}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                          >
                            View <ChevronRight className="h-3.5 w-3.5" />
                          </Link>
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
  tone: 'emerald' | 'amber' | 'violet' | 'rose' | 'indigo';
}) {
  const tones: Record<string, string> = {
    emerald: 'border-emerald-100 bg-emerald-50/50 text-emerald-700',
    amber: 'border-amber-100 bg-amber-50/50 text-amber-700',
    violet: 'border-violet-100 bg-violet-50/50 text-violet-700',
    rose: 'border-rose-100 bg-rose-50/50 text-rose-700',
    indigo: 'border-indigo-100 bg-indigo-50/50 text-indigo-700',
  };
  return (
    <div className={`rounded-xl border px-3.5 py-3 ${tones[tone]}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide">
        <GraduationCap className="h-3.5 w-3.5" /> {label}
      </div>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value.toLocaleString()}</p>
    </div>
  );
}
