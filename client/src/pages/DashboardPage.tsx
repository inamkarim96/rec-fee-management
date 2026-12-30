import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Bus,
  CalendarDays,
  ChevronRight,
  ReceiptText,
  TrendingUp,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import { qs, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  formatDate,
  formatMoney,
  formatMoneyShort,
  monthLabel,
  percent,
} from '../lib/format';
import type { DashboardData, DashboardTransportStudent } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Money,
  PageHeader,
  PageLoader,
  Panel,
  ProgressBar,
  Select,
  StatCard,
} from '../components/ui';
import { BarChart, TrendChart } from '../components/Charts';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { SessionPaymentPositions } from '../components/SessionPaymentPositions';
import StudentPicker, { type StudentOption } from '../components/StudentPicker';

type RecentPaymentRow = DashboardData['recentPayments'][number];

export default function DashboardPage() {
  const { bootstrap, has } = useAuth();
  const navigate = useNavigate();
  const [date, setDate] = useState(bootstrap?.today ?? '');
  const [month, setMonth] = useState(bootstrap?.currentPeriod ?? '');
  const [sessionId, setSessionId] = useState('');
  const { data, loading, error, refetch } = useApi<DashboardData>(
    `/dashboard/overview${qs({ date, month, sessionId })}`,
  );

  const canSearchStudents = has('students.view') || has('payments.create');

  const handleStudentSelect = (student: StudentOption | null) => {
    if (!student) return;
    if (has('payments.create')) {
      navigate(`/collect?studentId=${student.id}`);
    } else if (has('students.view')) {
      navigate(`/students/${student.id}`);
    }
  };

  if (loading && !data) return <PageLoader label="Loading dashboard…" />;
  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const k = data.kpis;
  const transportStudents = data.transportStudents ?? [];
  const unassignedTransportStudents = transportStudents.filter((student) => !student.vanId).length;
  const monthRate = k.totalExpectedPaisa
    ? (k.totalCollectionPaisa / k.totalExpectedPaisa) * 100
    : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Overview"
        title="Home"
        subtitle={`Today’s collection, amount due and recent activity for ${monthLabel(data.month)}.`}
      />

      <Card className="min-w-0 p-4 sm:p-5">

        <div className="mt-4 grid min-w-0 gap-3 border-t border-line pt-4 sm:grid-cols-3">
          <Field label="Date" htmlFor="dashboard-date">
            <div className="relative">
              <CalendarDays className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
              <Input
                id="dashboard-date"
                type="date"
                value={date}
                max={bootstrap?.today}
                onChange={(event) => setDate(event.target.value)}
                className="pl-10"
                aria-label="Dashboard date"
              />
            </div>
          </Field>
          <Field label="Month" htmlFor="dashboard-month">
            <Input
              id="dashboard-month"
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              aria-label="Dashboard month"
            />
          </Field>
          {(bootstrap?.sessions?.length ?? 0) > 0 ? (
            <Field label="Academic session" htmlFor="dashboard-session">
              <Select
                id="dashboard-session"
                value={sessionId}
                onChange={(event) => setSessionId(event.target.value)}
                aria-label="Filter by academic session"
              >
                <option value="">All sessions</option>
                {(bootstrap?.sessions ?? []).map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Today's collection"
          value={<StatMoney value={k.todayCollectionPaisa} />}
          sub={`${k.todayTransactions} transactions · ${k.todayStudents} students`}
          icon={Wallet}
          tone="indigo"
        />
        <StatCard
          label={`${monthLabel(data.month)} collection`}
          value={<StatMoney value={k.monthCollectionPaisa} />}
          sub={`${k.monthTransactions} transactions · ${k.monthStudents} students`}
          icon={TrendingUp}
          tone="emerald"
        />
        <StatCard
          label={`${monthLabel(data.month)} amount due`}
          value={
            <StatMoney
              value={k.outstandingPaisa}
              tone={k.outstandingPaisa > 0 ? 'negative' : 'default'}
            />
          }
          sub={`${monthLabel(data.month)} unpaid balance for active transport students`}
          icon={AlertCircle}
          tone={k.outstandingPaisa > 0 ? 'due' : 'emerald'}
        />
        <StatCard
          label="Active transport students"
          value={(k.activeTransportStudents ?? k.activeStudents).toLocaleString()}
          sub={`${k.totalClasses} classes · ${k.totalStudents} total students`}
          icon={Users}
          tone="sky"
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title="Collection trend"
          subtitle="Last 14 days of posted payments"
          action={
            <Link
              to="/reports/daily"
              className="link inline-flex min-h-12 items-center gap-1.5 text-sm"
            >
              Daily report <ArrowUpRight className="h-4 w-4" />
            </Link>
          }
        >
          <TrendChart data={data.last14Days} />
        </Panel>

        <Panel title="Overall position" subtitle="Lifetime collection position for active transport students">
          <div className="space-y-4">
            <div>
              <div className="flex flex-wrap items-end justify-between gap-x-2">
                <p className="text-sm font-medium text-muted">Collection rate</p>
                <p className="text-base font-semibold text-ink">{percent(monthRate)}</p>
              </div>
              <ProgressBar value={monthRate} tone="indigo" className="mt-2 h-2" />
              <p className="mt-1.5 text-sm text-muted">
                {formatMoney(k.totalCollectionPaisa)} collected of{' '}
                {formatMoney(k.totalExpectedPaisa)} expected
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-line bg-slate-50 p-3">
                <p className="text-sm font-medium text-muted">
                  {data.month.slice(0, 4)} collection
                </p>
                <p className="mt-1 break-words text-lg font-semibold text-ink">
                  {formatMoney(k.yearCollectionPaisa)}
                </p>
                <p className="text-sm text-muted">{k.yearTransactions} transactions</p>
              </div>
              <div className="rounded-xl border border-line bg-slate-50 p-3">
                <p className="text-sm font-medium text-muted">Active receipts</p>
                <p className="mt-1 text-lg font-semibold text-ink">{k.activeReceipts}</p>
                <p className="text-sm text-muted">Voided receipts excluded</p>
              </div>
              <div className="rounded-xl border border-line bg-slate-50 p-3">
                <p className="text-sm font-medium text-muted">Paid students</p>
                <p className="mt-1 text-lg font-semibold text-ink">{k.totalPaidStudents}</p>
                <p className="text-sm text-muted">With at least one payment</p>
              </div>
              <div className="rounded-xl border border-line bg-slate-50 p-3">
                <p className="text-sm font-medium text-muted">Inactive</p>
                <p className="mt-1 text-lg font-semibold text-ink">
                  {k.inactiveStudents + k.transferredStudents}
                </p>
                <p className="text-sm text-muted">History retained</p>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <Panel
        title={`Daily collection — ${monthLabel(data.month)}`}
        subtitle="Posted payments by day"
        action={
          <Badge tone="indigo">
            <Money value={k.monthCollectionPaisa} /> this month
          </Badge>
        }
      >
        <BarChart data={data.monthDaily} />
      </Panel>

      <div>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            <h2 className="section-title">Class overview</h2>
            <p className="text-sm text-muted">Month-to-date performance for every class.</p>
          </div>
          <Link
            to="/classes"
            className="link inline-flex min-h-12 shrink-0 items-center gap-1.5 text-sm"
          >
            All classes <ChevronRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
          {data.classCards.map((klass) => {
            const rate = klass.monthExpectedPaisa
              ? (klass.monthCollectionPaisa / klass.monthExpectedPaisa) * 100
              : 0;
            return (
              <Link
                key={klass.classId}
                to={`/classes/${klass.classId}`}
                className="card group min-w-0 p-4 transition hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-base font-semibold text-ink group-hover:text-primary">
                      {klass.className}
                    </p>
                    <p className="text-sm text-muted">
                      {klass.totalStudents} transport students · {klass.monthTransactions} txns
                    </p>
                  </div>
                  {klass.active ? null : (
                    <Badge tone="slate" className="shrink-0">
                      Inactive
                    </Badge>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-muted">Month collected</p>
                    <p className="whitespace-nowrap text-base font-semibold text-ink">
                      {formatMoneyShort(klass.monthCollectionPaisa)}
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-slate-600">{percent(rate, 0)}</p>
                </div>
                <ProgressBar
                  value={rate}
                  tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
                  className="mt-2"
                />

                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-line pt-2.5 text-sm">
                  <span className="min-w-0 text-muted">
                    {klass.studentsPaid} paid · {klass.studentsPartial} partial ·{' '}
                    {klass.studentsPending} no payment
                  </span>
                  <span
                    className={
                      klass.outstandingPaisa > 0
                        ? 'shrink-0 font-medium text-due'
                        : 'shrink-0 text-emerald-700'
                    }
                  >
                    {klass.outstandingPaisa > 0
                      ? `${formatMoneyShort(klass.outstandingPaisa)} due`
                      : 'Clear'}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {transportStudents.length > 0 ? (
        <Panel
          title={
            <span className="flex items-center gap-2">
              <Bus className="h-5 w-5 text-sky-700" />
              Transport students
            </span>
          }
          subtitle={`Active transport students for ${monthLabel(data.month)}${unassignedTransportStudents > 0
              ? ` · ${unassignedTransportStudents} without a van`
              : ''
            }.`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="sky">{transportStudents.length} using transport</Badge>
              {has('students.view') ? (
                <Link
                  to="/transport"
                  className="link inline-flex min-h-12 items-center gap-1.5 text-sm"
                >
                  All transport students <ChevronRight className="h-4 w-4" />
                </Link>
              ) : null}
            </div>
          }
          noPadding
        >
          <div className="md:max-h-[420px] md:overflow-y-auto">
            <DataTable
              rows={transportStudents}
              rowKey={(student) => student.studentId}
              columns={transportStudentColumns(has('students.view'))}
            />
          </div>
        </Panel>
      ) : null}

      {(data.vanCards?.length ?? 0) > 0 ? (
        <div>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
            <div className="min-w-0">
              <h2 className="section-title flex flex-wrap items-center gap-2">
                <Bus className="h-5 w-5 shrink-0 text-sky-700" />
                Transport collection by van
              </h2>
              <p className="text-sm text-muted">
                Dashboard summary for opted-in transport students per van (
                {monthLabel(data.month)}). Not included in PDF/Excel exports.
              </p>
            </div>
            {has('settings.manage') ? (
              <Link
                to="/settings"
                className="link inline-flex min-h-12 shrink-0 items-center gap-1.5 text-sm"
              >
                Manage vans <ChevronRight className="h-4 w-4" />
              </Link>
            ) : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {(data.vanCards ?? []).map((van) => {
              const rate = van.monthExpectedPaisa
                ? (van.monthCollectedPaisa / van.monthExpectedPaisa) * 100
                : 0;
              return (
                <div key={van.vanId ?? 'unassigned'} className="card min-w-0 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-sky-50 px-2 py-0.5 font-mono text-sm font-semibold text-sky-800">
                          {van.code}
                        </span>
                        <p className="min-w-0 break-words text-base font-semibold text-ink">
                          {van.name}
                        </p>
                      </div>
                      <p className="mt-1 text-sm text-muted">
                        {van.studentCount} transport student{van.studentCount === 1 ? '' : 's'}
                        {van.driverName ? ` · Driver: ${van.driverName}` : ''}
                      </p>
                    </div>
                    {van.active ? null : (
                      <Badge tone="slate" className="shrink-0">
                        Inactive
                      </Badge>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-muted">Month transport collected</p>
                      <p className="whitespace-nowrap text-base font-semibold text-sky-700">
                        {formatMoneyShort(van.monthCollectedPaisa)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm text-muted">
                        Expected {formatMoneyShort(van.monthExpectedPaisa)}
                      </p>
                      <p className="text-sm font-semibold text-slate-600">{percent(rate, 0)}</p>
                    </div>
                  </div>
                  <ProgressBar
                    value={rate}
                    tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
                    className="mt-2"
                  />
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-line pt-2 text-sm">
                    <span className="min-w-0 text-muted">
                      Van rate:{' '}
                      {van.monthlyFeePaisa > 0
                        ? `${formatMoney(van.monthlyFeePaisa)}/mo`
                        : 'Class/default'}
                    </span>
                    <span
                      className={
                        van.monthOutstandingPaisa > 0
                          ? 'shrink-0 font-medium text-due'
                          : 'shrink-0 text-emerald-700'
                      }
                    >
                      {van.monthOutstandingPaisa > 0
                        ? `${formatMoneyShort(van.monthOutstandingPaisa)} due`
                        : 'Clear'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <SessionPaymentPositions
        key={`dashboard-session:${sessionId || 'current'}`}
        sessions={bootstrap?.sessions ?? []}
        initialSessionId={sessionId || String(bootstrap?.currentSession?.id ?? '')}
        canOpenStudent={has('students.view')}
      />

      <Panel
        title="Recent payments"
        subtitle="The latest transactions recorded across all classes"
        action={
          has('receipts.view') ? (
            <Link
              to="/receipts"
              className="link inline-flex min-h-12 items-center gap-1.5 text-sm"
            >
              All receipts <ChevronRight className="h-4 w-4" />
            </Link>
          ) : null
        }
        noPadding
      >
        <DataTable
          rows={data.recentPayments}
          rowKey={(payment) => payment.id}
          columns={recentPaymentColumns()}
          empty={
            <EmptyState
              icon={ReceiptText}
              title="No payments recorded yet"
              description="Once contributions are collected they will appear here."
              action={
                has('payments.create') ? (
                  <Link to="/collect">
                    <Button variant="primary" size="sm" icon={<Wallet className="h-5 w-5" />}>
                      Collect fee
                    </Button>
                  </Link>
                ) : undefined
              }
            />
          }
        />
      </Panel>
    </div>
  );
}

/**
 * Compact money figure on phones so the value never breaks mid-number inside
 * narrow stat cards; switches back to the full amount from `sm` upwards.
 */
function StatMoney({
  value,
  tone = 'default',
}: {
  value: number;
  tone?: 'default' | 'positive' | 'negative' | 'sky' | 'indigo';
}) {
  const toneClass =
    tone === 'positive'
      ? 'text-emerald-700'
      : tone === 'negative'
        ? 'text-due'
        : tone === 'sky'
          ? 'text-sky-700'
          : tone === 'indigo'
            ? 'text-primary'
            : 'text-ink';
  return (
    <>
      <span className={`whitespace-nowrap tabular-nums sm:hidden ${toneClass}`}>
        {formatMoneyShort(value)}
      </span>
      <span className="hidden sm:inline">
        <Money value={value} tone={tone} />
      </span>
    </>
  );
}

function transportStudentColumns(
  canOpenStudent: boolean,
): DataTableColumn<DashboardTransportStudent>[] {
  return [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (student) => (
        <div className="min-w-0">
          {canOpenStudent ? (
            <Link
              to={`/students/${student.studentId}`}
              className="block truncate font-medium text-ink hover:text-primary"
            >
              {student.name}
            </Link>
          ) : (
            <p className="truncate font-medium text-ink">{student.name}</p>
          )}
          <p className="truncate text-sm text-muted">
            {student.registrationNo}
            {student.fatherName ? ` · ${student.fatherName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Class',
      cell: (student) => student.className ?? <span className="text-slate-500">Unassigned</span>,
    },
    {
      key: 'van',
      header: 'Van',
      cell: (student) =>
        student.vanId && student.vanName ? (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <span className="rounded-lg bg-sky-50 px-2 py-0.5 font-mono text-sm font-semibold text-sky-800">
              {student.vanCode ?? 'VAN'}
            </span>
            <span>{student.vanName}</span>
          </span>
        ) : (
          <Badge tone="amber">Unassigned</Badge>
        ),
    },
    {
      key: 'expected',
      header: 'Month transport',
      align: 'right',
      cell: (student) =>
        student.monthExpectedPaisa > 0 ? (
          <Money value={student.monthExpectedPaisa} />
        ) : (
          <span className="text-sm text-muted">Not billed</span>
        ),
    },
    {
      key: 'collected',
      header: 'Collected',
      align: 'right',
      cell: (student) => <Money value={student.monthCollectedPaisa} />,
    },
    {
      key: 'due',
      header: 'Due',
      align: 'right',
      highlight: true,
      cell: (student) =>
        student.monthOutstandingPaisa > 0 ? (
          <Money value={student.monthOutstandingPaisa} tone="negative" />
        ) : (
          <span className="text-sm font-medium text-emerald-700">Clear</span>
        ),
    },
  ];
}

function recentPaymentColumns(): DataTableColumn<RecentPaymentRow>[] {
  return [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (payment) => (
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
            <UserRound className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{payment.studentName}</p>
            <p className="truncate text-sm text-muted">{payment.registrationNo}</p>
          </div>
        </div>
      ),
    },
    { key: 'class', header: 'Class', cell: (payment) => payment.className },
    { key: 'date', header: 'Date', cell: (payment) => formatDate(payment.paymentDate) },
    { key: 'method', header: 'Method', cell: (payment) => payment.methodLabel },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      highlight: true,
      cell: (payment) => (
        <span className="font-medium">
          <Money value={payment.amountPaisa} />
        </span>
      ),
    },
    {
      key: 'receipt',
      header: 'Receipt',
      cell: (payment) =>
        payment.receiptNo ? (
          <Link
            to={`/receipts?search=${encodeURIComponent(payment.receiptNo)}`}
            className="link font-mono text-sm"
          >
            {payment.receiptNo}
          </Link>
        ) : (
          <span className="text-sm text-muted">—</span>
        ),
    },
  ];
}
