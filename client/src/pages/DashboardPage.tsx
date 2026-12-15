import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Bus,
  CalendarDays,
  ChevronRight,
  GraduationCap,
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
import type { DashboardData } from '../lib/types';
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
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <div className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5">
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <input
                type="date"
                value={date}
                max={bootstrap?.today}
                onChange={(event) => setDate(event.target.value)}
                className="w-full min-w-0 border-0 bg-transparent p-0 text-xs font-medium text-slate-700 outline-none"
                aria-label="Dashboard date"
              />
            </div>
            <Input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="h-9 w-full text-xs sm:w-[150px]"
              aria-label="Dashboard month"
            />
            {(bootstrap?.sessions?.length ?? 0) > 0 ? (
              <Select
                value={sessionId}
                onChange={(event) => setSessionId(event.target.value)}
                className="col-span-2 h-9 w-full text-xs sm:col-auto sm:w-[170px]"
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
              <Link to="/collect" className="col-span-2 sm:col-auto">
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

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Today's collection"
          value={<Money value={k.todayCollectionPaisa} />}
          sub={`${k.todayTransactions} transactions · ${k.todayStudents} students`}
          icon={Wallet}
          tone="indigo"
        />
        <StatCard
          label={`${monthLabel(data.month)} collection`}
          value={<Money value={k.monthCollectionPaisa} />}
          sub={`${k.monthTransactions} transactions · ${k.monthStudents} students`}
          icon={TrendingUp}
          tone="emerald"
        />
        <StatCard
          label="Outstanding balance"
          value={<Money value={k.outstandingPaisa} tone={k.outstandingPaisa > 0 ? 'negative' : 'default'} />}
          sub={`Net of ${formatMoney(k.overpaidPaisa)} overpayment`}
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

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Newly registered"
          value={k.newlyRegistered.toLocaleString()}
          sub="Students admitted in this period"
          icon={UserRound}
          tone="violet"
        />
        <StatCard
          label="Promoted"
          value={k.promotedStudents.toLocaleString()}
          sub="Moved to a new class"
          icon={GraduationCap}
          tone="emerald"
        />
        <StatCard
          label="Graduated"
          value={k.graduatedStudents.toLocaleString()}
          sub="Completed final class"
          icon={GraduationCap}
          tone="sky"
        />
        <StatCard
          label="Withdrawn"
          value={k.withdrawnStudents.toLocaleString()}
          sub={`${k.transferredStudents} transferred · history kept`}
          icon={UserRound}
          tone="amber"
        />
      </div>

      <Panel
        title="Contribution components"
        subtitle={`Expected and collected split for ${monthLabel(data.month)}`}
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ComponentCard label="Tuition expected" expected={k.monthTuitionPaisa} collected={k.monthTuitionCollectedPaisa} tone="indigo" />
          <ComponentCard label="Transport expected" expected={k.monthTransportPaisa} collected={k.monthTransportCollectedPaisa} tone="sky" />
          <ComponentCard label="Other charges" expected={k.monthOtherPaisa} collected={k.monthOtherCollectedPaisa} tone="violet" />
          <div className="rounded-xl border border-amber-100 bg-amber-50/50 px-3.5 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-amber-700">Discounts</p>
            <p className="mt-1 text-lg font-semibold text-slate-900"><Money value={k.monthDiscountPaisa} /></p>
            <p className="text-[11px] text-amber-700">Applied to tuition first</p>
          </div>
        </div>
      </Panel>

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title="Collection trend"
          subtitle="Last 14 days of posted payments"
          action={
            <Link to="/reports/daily" className="link inline-flex items-center gap-1 text-xs">
              Daily report <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          }
        >
          <TrendChart data={data.last14Days} />
        </Panel>

        <Panel title="Overall position" subtitle="Lifetime contribution position across all students">
          <div className="space-y-4">
            <div>
              <div className="flex items-end justify-between">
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
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">This year</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">{formatMoneyShort(k.yearCollectionPaisa)}</p>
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
        <div className="mb-3 flex items-end justify-between">
          <div>
            <h2 className="section-title">Class overview</h2>
            <p className="text-xs text-slate-500">Month-to-date performance for every class.</p>
          </div>
          <Link to="/classes" className="link inline-flex items-center gap-1 text-xs">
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
                className="card group p-4 transition hover:-translate-y-0.5 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 group-hover:text-indigo-700">
                      {klass.className}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {klass.totalStudents} students · {klass.monthTransactions} txns
                    </p>
                  </div>
                  {klass.active ? null : <Badge tone="slate">Inactive</Badge>}
                </div>

                <div className="mt-3 flex items-end justify-between">
                  <div>
                    <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                      Month collected
                    </p>
                    <p className="text-base font-semibold text-slate-900">
                      {formatMoneyShort(klass.monthCollectionPaisa)}
                    </p>
                  </div>
                  <p className="text-xs font-semibold text-slate-600">{percent(rate, 0)}</p>
                </div>
                <ProgressBar value={rate} tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'} className="mt-2" />

                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px]">
                  <span className="text-slate-400">
                    {klass.studentsPaid} paid · {klass.studentsPartial} partial · {klass.studentsPending} pending
                  </span>
                  <span className={klass.outstandingPaisa > 0 ? 'font-medium text-rose-600' : 'text-emerald-600'}>
                    {klass.outstandingPaisa > 0 ? `${formatMoneyShort(klass.outstandingPaisa)} due` : 'Clear'}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {(data.vanCards?.length ?? 0) > 0 ? (
        <div>
          <div className="mb-3 flex items-end justify-between">
            <div>
              <h2 className="section-title flex items-center gap-2">
                <Bus className="h-4 w-4 text-sky-600" />
                Transport collection by van
              </h2>
              <p className="text-xs text-slate-500">
                Dashboard summary for opted-in transport students per van ({monthLabel(data.month)}). Not included in PDF/Excel exports.
              </p>
            </div>
            {has('settings.manage') ? (
              <Link to="/settings" className="link inline-flex items-center gap-1 text-xs">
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
                <div key={van.vanId ?? 'unassigned'} className="card p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-700">
                          {van.code}
                        </span>
                        <p className="text-sm font-semibold text-slate-900">{van.name}</p>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {van.studentCount} transport student{van.studentCount === 1 ? '' : 's'}
                        {van.driverName ? ` · Driver: ${van.driverName}` : ''}
                      </p>
                    </div>
                    {van.active ? null : <Badge tone="slate">Inactive</Badge>}
                  </div>

                  <div className="mt-3 flex items-end justify-between">
                    <div>
                      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                        Month transport collected
                      </p>
                      <p className="text-base font-semibold text-sky-700">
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
                  <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px]">
                    <span className="text-slate-400">
                      Van rate: {van.monthlyFeePaisa > 0 ? `${formatMoney(van.monthlyFeePaisa)}/mo` : 'Class/default'}
                    </span>
                    <span className={van.monthOutstandingPaisa > 0 ? 'font-medium text-rose-600' : 'text-emerald-600'}>
                      {van.monthOutstandingPaisa > 0 ? `${formatMoneyShort(van.monthOutstandingPaisa)} due` : 'Clear'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <Panel
        title="Recent payments"
        subtitle="The latest transactions recorded across all classes"
        action={
          has('receipts.view') ? (
            <Link to="/receipts" className="link inline-flex items-center gap-1 text-xs">
              All receipts <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          ) : null
        }
        noPadding
      >
        {data.recentPayments.length === 0 ? (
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
        ) : (
          <>
            <div className="divide-y divide-slate-100 sm:hidden">
              {data.recentPayments.map((payment) => (
                <div key={payment.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                    <UserRound className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{payment.studentName}</p>
                    <p className="truncate text-[11px] text-slate-400">
                      {payment.registrationNo} · {payment.className}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                      <span>{formatDate(payment.paymentDate)}</span>
                      <span>·</span>
                      <span>{payment.methodLabel}</span>
                      {payment.receiptNo ? (
                        <>
                          <span>·</span>
                          <Link
                            to={`/receipts?search=${encodeURIComponent(payment.receiptNo)}`}
                            className="font-mono font-medium text-indigo-600 hover:underline"
                          >
                            {payment.receiptNo}
                          </Link>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <Money value={payment.amountPaisa} className="shrink-0 text-sm font-semibold" />
                </div>
              ))}
            </div>
            <div className="table-wrap hidden sm:block">
              <table className="w-full">
              <thead className="thead">
                <tr>
                  <th className="th">Student</th>
                  <th className="th">Class</th>
                  <th className="th">Date</th>
                  <th className="th">Method</th>
                  <th className="th text-right">Amount</th>
                  <th className="th">Receipt</th>
                </tr>
              </thead>
              <tbody>
                {data.recentPayments.map((payment) => (
                  <tr key={payment.id} className="tr">
                    <td className="td">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                          <UserRound className="h-3.5 w-3.5" />
                        </span>
                        <div>
                          <p className="font-medium text-slate-900">{payment.studentName}</p>
                          <p className="text-[11px] text-slate-400">{payment.registrationNo}</p>
                        </div>
                      </div>
                    </td>
                    <td className="td">{payment.className}</td>
                    <td className="td">{formatDate(payment.paymentDate)}</td>
                    <td className="td">{payment.methodLabel}</td>
                    <td className="td text-right font-medium">
                      <Money value={payment.amountPaisa} />
                    </td>
                    <td className="td">
                      {payment.receiptNo ? (
                        <Link
                          to={`/receipts?search=${encodeURIComponent(payment.receiptNo)}`}
                          className="link font-mono text-xs"
                        >
                          {payment.receiptNo}
                        </Link>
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
    </div>
  );
}

function ComponentCard({
  label,
  expected,
  collected,
  tone,
}: {
  label: string;
  expected: number;
  collected: number;
  tone: 'indigo' | 'sky' | 'violet';
}) {
  const tones: Record<string, string> = {
    indigo: 'border-indigo-100 bg-indigo-50/50 text-indigo-700',
    sky: 'border-sky-100 bg-sky-50/50 text-sky-700',
    violet: 'border-violet-100 bg-violet-50/50 text-violet-700',
  };
  return (
    <div className={`rounded-xl border px-3.5 py-3 ${tones[tone]}`}>
      <p className="text-[11px] font-medium uppercase tracking-wide">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-900">
        <Money value={expected} />
      </p>
      <p className="text-[11px]">
        <Money value={collected} muted /> collected
      </p>
    </div>
  );
}
