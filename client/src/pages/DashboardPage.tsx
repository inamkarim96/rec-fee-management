import { useState } from 'react';
import { Link } from 'react-router-dom';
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

type RecentPaymentRow = DashboardData['recentPayments'][number];

export default function DashboardPage() {
  const { bootstrap, has } = useAuth();
  const [date, setDate] = useState(bootstrap?.today ?? '');
  const [month, setMonth] = useState(bootstrap?.currentPeriod ?? '');
  const [sessionId, setSessionId] = useState('');
  const { data, loading, error, refetch } = useApi<DashboardData>(
    `/dashboard/overview${qs({ date, month, sessionId })}`,
  );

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
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title="Dashboard"
        subtitle={`Collections, outstanding balances and class performance for ${monthLabel(data.month)}.`}
        actions={
          <div className="grid w-full grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <div className="flex min-h-11 min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 sm:min-h-9">
              <CalendarDays className="h-4 w-4 shrink-0 text-slate-400 sm:h-3.5 sm:w-3.5" />
              <input
                type="date"
                value={date}
                max={bootstrap?.today}
                onChange={(event) => setDate(event.target.value)}
                className="h-9 w-full min-w-0 border-0 bg-transparent p-0 text-base font-medium text-slate-700 outline-none sm:h-auto sm:text-xs"
                aria-label="Dashboard date"
              />
            </div>
            <Input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="h-11 w-full text-base sm:h-9 sm:w-[150px] sm:text-xs"
              aria-label="Dashboard month"
            />
            {(bootstrap?.sessions?.length ?? 0) > 0 ? (
              <Select
                value={sessionId}
                onChange={(event) => setSessionId(event.target.value)}
                className="col-span-full h-11 w-full text-base sm:col-auto sm:h-9 sm:w-[170px] sm:text-xs"
                aria-label="Filter by academic session"
              >
                <option value="">All sessions</option>
                {(bootstrap?.sessions ?? []).map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.name}
                  </option>
                ))}
              </Select>
            ) : null}
            {has('payments.create') ? (
              <Link to="/collect" className="col-span-full sm:col-auto">
                <Button
                  variant="primary"
                  className="w-full sm:w-auto"
                  icon={<Wallet className="h-4 w-4" />}
                >
                  Collect contributions
                </Button>
              </Link>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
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
          label={`${monthLabel(data.month)} outstanding`}
          value={<StatMoney value={k.outstandingPaisa} tone={k.outstandingPaisa > 0 ? 'negative' : 'default'} />}
          sub={`${monthLabel(data.month)} unpaid balance`}
          icon={AlertCircle}
          tone={k.outstandingPaisa > 0 ? 'rose' : 'emerald'}
        />
        <StatCard
          label="Active students"
          value={k.activeStudents.toLocaleString()}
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
              className="link -my-2 inline-flex min-h-10 items-center gap-1 py-2 text-xs"
            >
              Daily report <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          }
        >
          <TrendChart data={data.last14Days} />
        </Panel>

        <Panel title="Overall position" subtitle="Lifetime contribution position across all students">
          <div className="space-y-4">
            <div>
              <div className="flex flex-wrap items-end justify-between gap-x-2">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Collection rate
                </p>
                <p className="text-sm font-semibold text-slate-800">{percent(monthRate)}</p>
              </div>
              <ProgressBar value={monthRate} tone="indigo" className="mt-2 h-2" />
              <p className="mt-1.5 text-xs text-slate-500">
                {formatMoney(k.totalCollectionPaisa)} collected of {formatMoney(k.totalExpectedPaisa)} expected
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{data.month.slice(0, 4)} collection</p>
                <p className="mt-1 break-words text-lg font-semibold text-slate-900">{formatMoney(k.yearCollectionPaisa)}</p>
                <p className="text-[11px] text-slate-400">{k.yearTransactions} transactions</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Active receipts</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">{k.activeReceipts}</p>
                <p className="text-[11px] text-slate-400">Voided receipts excluded</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Paid students</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">{k.totalPaidStudents}</p>
                <p className="text-[11px] text-slate-400">With at least one payment</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Inactive</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">
                  {k.inactiveStudents + k.transferredStudents}
                </p>
                <p className="text-[11px] text-slate-400">History retained</p>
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
            <p className="text-xs text-slate-500">Month-to-date performance for every class.</p>
          </div>
          <Link
            to="/classes"
            className="link -my-2 inline-flex min-h-10 shrink-0 items-center gap-1 py-2 text-xs"
          >
            All classes <ChevronRight className="h-3.5 w-3.5" />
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
                className="card group min-w-0 p-4 transition hover:-translate-y-0.5 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-slate-900 group-hover:text-indigo-700">
                      {klass.className}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {klass.totalStudents} students · {klass.monthTransactions} txns
                    </p>
                  </div>
                  {klass.active ? null : <Badge tone="slate" className="shrink-0">Inactive</Badge>}
                </div>

                <div className="mt-3 flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
                  <div className="min-w-0">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                      Month collected
                    </p>
                    <p className="whitespace-nowrap text-base font-semibold text-slate-900">
                      {formatMoneyShort(klass.monthCollectionPaisa)}
                    </p>
                  </div>
                  <p className="text-xs font-semibold text-slate-600">{percent(rate, 0)}</p>
                </div>
                <ProgressBar value={rate} tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'} className="mt-2" />

                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-slate-100 pt-2.5 text-[11px]">
                  <span className="min-w-0 text-slate-400">
                    {klass.studentsPaid} paid · {klass.studentsPartial} partial · {klass.studentsPending} no payment
                  </span>
                  <span className={klass.outstandingPaisa > 0 ? 'shrink-0 font-medium text-rose-600' : 'shrink-0 text-emerald-600'}>
                    {klass.outstandingPaisa > 0 ? `${formatMoneyShort(klass.outstandingPaisa)} due` : 'Clear'}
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
              <Bus className="h-4 w-4 text-sky-600" />
              Transport students
            </span>
          }
          subtitle={`Active students using transport for ${monthLabel(data.month)}${unassignedTransportStudents > 0 ? ` · ${unassignedTransportStudents} without a van` : ''
            }.`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="sky">{transportStudents.length} using transport</Badge>
              {has('students.view') ? (
                <Link
                  to="/transport"
                  className="link -my-2 inline-flex min-h-10 items-center gap-1 py-2 text-xs"
                >
                  All transport students <ChevronRight className="h-3.5 w-3.5" />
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
                <Bus className="h-4 w-4 shrink-0 text-sky-600" />
                Transport collection by van
              </h2>
              <p className="text-xs text-slate-500">
                Dashboard summary for opted-in transport students per van ({monthLabel(data.month)}). Not included in PDF/Excel exports.
              </p>
            </div>
            {has('settings.manage') ? (
              <Link
                to="/settings"
                className="link -my-2 inline-flex min-h-10 shrink-0 items-center gap-1 py-2 text-xs"
              >
                Manage vans <ChevronRight className="h-3.5 w-3.5" />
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
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-700">
                          {van.code}
                        </span>
                        <p className="min-w-0 break-words text-sm font-semibold text-slate-900">{van.name}</p>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {van.studentCount} transport student{van.studentCount === 1 ? '' : 's'}
                        {van.driverName ? ` · Driver: ${van.driverName}` : ''}
                      </p>
                    </div>
                    {van.active ? null : <Badge tone="slate" className="shrink-0">Inactive</Badge>}
                  </div>

                  <div className="mt-3 flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
                    <div className="min-w-0">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                        Month transport collected
                      </p>
                      <p className="whitespace-nowrap text-base font-semibold text-sky-700">
                        {formatMoneyShort(van.monthCollectedPaisa)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-slate-400">
                        Expected {formatMoneyShort(van.monthExpectedPaisa)}
                      </p>
                      <p className="text-xs font-semibold text-slate-600">{percent(rate, 0)}</p>
                    </div>
                  </div>
                  <ProgressBar
                    value={rate}
                    tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
                    className="mt-2"
                  />
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-slate-100 pt-2 text-[11px]">
                    <span className="min-w-0 text-slate-400">
                      Van rate: {van.monthlyFeePaisa > 0 ? `${formatMoney(van.monthlyFeePaisa)}/mo` : 'Class/default'}
                    </span>
                    <span className={van.monthOutstandingPaisa > 0 ? 'shrink-0 font-medium text-rose-600' : 'shrink-0 text-emerald-600'}>
                      {van.monthOutstandingPaisa > 0 ? `${formatMoneyShort(van.monthOutstandingPaisa)} due` : 'Clear'}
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
              className="link -my-2 inline-flex min-h-10 items-center gap-1 py-2 text-xs"
            >
              All receipts <ChevronRight className="h-3.5 w-3.5" />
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
                    <Button variant="primary" size="sm" icon={<Wallet className="h-4 w-4" />}>
                      Collect contributions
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
        ? 'text-rose-600'
        : tone === 'sky'
          ? 'text-sky-700'
          : tone === 'indigo'
            ? 'text-indigo-700'
            : 'text-slate-900';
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

function transportStudentColumns(canOpenStudent: boolean): DataTableColumn<DashboardTransportStudent>[] {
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
              className="block truncate font-medium text-slate-900 hover:text-indigo-700"
            >
              {student.name}
            </Link>
          ) : (
            <p className="truncate font-medium text-slate-900">{student.name}</p>
          )}
          <p className="truncate text-[11px] text-slate-400">
            {student.registrationNo}
            {student.fatherName ? ` · ${student.fatherName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Class',
      cell: (student) => student.className ?? <span className="text-slate-400">Unassigned</span>,
    },
    {
      key: 'van',
      header: 'Van',
      cell: (student) =>
        student.vanId && student.vanName ? (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-700">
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
          <span className="text-xs text-slate-400">Not billed</span>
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
          <span className="text-xs font-medium text-emerald-600">Clear</span>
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
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
            <UserRound className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{payment.studentName}</p>
            <p className="truncate text-[11px] text-slate-400">{payment.registrationNo}</p>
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
            className="link font-mono text-xs"
          >
            {payment.receiptNo}
          </Link>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
  ];
}
