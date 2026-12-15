import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  TrendingUp,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import { qs, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatMoney, monthEnd, monthStart, percent } from '../lib/format';
import type { ClassWiseReport } from '../lib/types';
import {
  Badge,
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
  StatusBadge,
} from '../components/ui';
import ExportButtons from '../components/ExportButtons';

export default function ClassWiseReportPage() {
  const { bootstrap } = useAuth();
  const [searchParams] = useSearchParams();
  const initialClassId = searchParams.get('classId') ?? '';
  const period = bootstrap?.currentPeriod ?? new Date().toISOString().slice(0, 7);
  const [from, setFrom] = useState(monthStart(period));
  const [to, setTo] = useState(monthEnd(period));
  const [classId, setClassId] = useState(initialClassId);
  const [sessionId, setSessionId] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [groupBy, setGroupBy] = useState<'day' | 'month'>('day');

  const params = { from, to, classId, sessionId };
  const { data, loading, error, refetch } = useApi<ClassWiseReport>(`/reports/class-wise${qs(params)}`);

  const toggle = (id: number) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Reports"
        title="Class-wise report"
        subtitle="Compare contribution performance across classes for any date range, with full student detail."
        actions={
          <ExportButtons
            path="/reports/class-wise"
            params={params}
            filename={`class-wise-${from}-to-${to}`}
            disabled={!data}
          />
        }
      />

      <div className="no-print card mb-5 p-3">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[160px_160px_160px_1fr]">
          <Field label="From date" className="!mb-0">
            <Input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
          </Field>
          <Field label="To date" className="!mb-0">
            <Input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
          </Field>
          <Field label="Session" className="!mb-0">
            <Select value={sessionId} onChange={(event) => setSessionId(event.target.value)}>
              <option value="">All sessions</option>
              {(bootstrap?.sessions ?? []).map((session) => (
                <option key={session.id} value={session.id}>
                  {session.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Class" className="!mb-0">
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

      {loading && !data ? (
        <PageLoader label="Building class-wise report…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : data ? (
        <div className="print-area space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Collected"
              value={<Money value={data.totals.collectionPaisa} />}
              sub={`${data.totals.transactions} transactions`}
              icon={Wallet}
              tone="emerald"
            />
            <StatCard
              label="Expected"
              value={<Money value={data.totals.expectedPaisa} />}
              sub={`${data.totals.totalStudents} students`}
              icon={CircleDollarSign}
              tone="indigo"
            />
            <StatCard
              label="Remaining (all time)"
              value={<Money value={data.totals.outstandingPaisa} tone={data.totals.outstandingPaisa > 0 ? 'negative' : 'positive'} />}
              sub={`${data.totals.studentsWithOutstanding} students with dues`}
              icon={TrendingUp}
              tone={data.totals.outstandingPaisa > 0 ? 'rose' : 'emerald'}
            />
            <StatCard
              label="Collection rate"
              value={percent(
                data.totals.expectedPaisa
                  ? (data.totals.collectionPaisa / data.totals.expectedPaisa) * 100
                  : 0,
              )}
              sub={`${data.totals.studentsPaid} students paid`}
              icon={UserRound}
              tone="sky"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="chip">
              <Users className="h-3.5 w-3.5" /> {data.filters.className}
            </span>
            <span className="chip">
              <BarChart3 className="h-3.5 w-3.5" /> {formatDate(data.from)} → {formatDate(data.to)}
            </span>
          </div>

          {data.classes.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={BarChart3}
                title="No classes to report"
                description="Try a wider date range or select a different class."
              />
            </div>
          ) : (
            <div className="space-y-4">
              {data.classes.map((klass) => {
                const rate = klass.expectedPaisa
                  ? (klass.collectionPaisa / klass.expectedPaisa) * 100
                  : 0;
                const isOpen = expanded.has(klass.classId);
                return (
                  <div key={klass.classId} className="card overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggle(klass.classId)}
                      className="flex w-full flex-col gap-3 px-5 py-4 text-left transition hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                          <Users className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                            {klass.className}
                            {klass.active ? null : <Badge tone="slate">Inactive</Badge>}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {klass.totalStudents} students · {klass.studentsPaid} paid ·{' '}
                            {klass.studentsWithOutstanding} with dues
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Billed {formatMoney(klass.lifetimeExpectedPaisa ?? 0)} · Paid{' '}
                            {formatMoney(klass.lifetimePaidPaisa ?? 0)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                        <div className="text-right">
                          <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Expected (range)</p>
                          <p className="text-sm font-semibold text-slate-800">{formatMoney(klass.expectedPaisa)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Collected (range)</p>
                          <p className="text-sm font-semibold text-emerald-700">{formatMoney(klass.collectionPaisa)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Remaining (all)</p>
                          <p className={`text-sm font-semibold ${klass.outstandingPaisa > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {formatMoney(klass.outstandingPaisa)}
                          </p>
                        </div>
                        <div className="flex w-28 items-center gap-2">
                          <ProgressBar
                            value={rate}
                            tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
                            className="flex-1"
                          />
                          <span className="w-9 text-right text-[11px] font-medium text-slate-500">
                            {percent(rate, 0)}
                          </span>
                        </div>
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 text-slate-400" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-400" />
                        )}
                      </div>
                    </button>

                    {isOpen ? (
                      <div className="border-t border-slate-100">
                        {klass.detail.length === 0 ? (
                          <p className="px-5 py-6 text-center text-sm text-slate-400">
                            No students in this class.
                          </p>
                        ) : (
                          <>
                            <div className="divide-y divide-slate-100 md:hidden">
                              {klass.detail.map((student) => (
                                <div key={student.studentId} className="px-4 py-3">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="font-medium text-slate-900">{student.studentName}</p>
                                      <p className="text-[11px] text-slate-400">
                                        {student.registrationNo} · s/o {student.fatherName}
                                      </p>
                                    </div>
                                    <StatusBadge status={student.status} />
                                  </div>
                                  <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                                    <div>
                                      <p className="text-slate-400">Billed (all time)</p>
                                      <p className="font-medium text-slate-700">
                                        <Money value={student.lifetimeExpectedPaisa ?? student.expectedPaisa} muted />
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-slate-400">Paid (all time)</p>
                                      <p className="font-medium text-slate-900">
                                        <Money value={student.lifetimePaidPaisa ?? student.paidPaisa} />
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-slate-400">Remaining</p>
                                      <p className="font-medium">
                                        <Money
                                          value={student.outstandingPaisa}
                                          tone={student.outstandingPaisa > 0 ? 'negative' : 'positive'}
                                        />
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-slate-400">Paid in range</p>
                                      <p className="font-medium text-slate-900">
                                        <Money value={student.paidPaisa} />
                                      </p>
                                    </div>
                                  </div>
                                  {student.payments?.length ? (
                                    <div className="mt-2 overflow-hidden rounded-lg border border-slate-200 bg-slate-50/60">
                                      <p className="border-b border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                        Payment rows ({student.payments.length})
                                      </p>
                                      <div className="divide-y divide-slate-200">
                                        {student.payments.map((payment) => (
                                          <div key={payment.id} className="flex items-start justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                                            <div className="min-w-0">
                                              <p className="font-medium text-slate-700">
                                                {formatDate(payment.paymentDate)} · {payment.methodLabel}
                                              </p>
                                              <p className="truncate text-slate-400">
                                                {payment.receiptNo ?? 'No receipt'} · {payment.transactionNo}
                                                {payment.remarks ? ` · ${payment.remarks}` : ''}
                                              </p>
                                            </div>
                                            <Money value={payment.amountPaisa} className="shrink-0 font-semibold text-slate-900" />
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ) : (
                                    <p className="mt-2 text-[11px] text-slate-400">No payments in this range.</p>
                                  )}
                                  <Link
                                    to={`/students/${student.studentId}`}
                                    className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                                  >
                                    View student <ChevronRight className="h-3.5 w-3.5" />
                                  </Link>
                                </div>
                              ))}
                            </div>
                            <div className="table-wrap hidden md:block">
                              <table className="w-full">
                                <thead className="bg-slate-50/80">
                                  <tr>
                                    <th className="th">Student</th>
                                    <th className="th text-right">Billed (all time)</th>
                                    <th className="th text-right">Paid (all time)</th>
                                    <th className="th text-right">Remaining</th>
                                    <th className="th text-right">Paid in range</th>
                                    <th className="th">Status</th>
                                    <th className="th" />
                                  </tr>
                                </thead>
                                {klass.detail.map((student) => (
                                  <tbody key={student.studentId} className="border-t border-slate-100">
                                    <tr className="tr">
                                      <td className="td">
                                        <p className="font-medium text-slate-900">{student.studentName}</p>
                                        <p className="text-[11px] text-slate-400">
                                          {student.registrationNo} · s/o {student.fatherName}
                                        </p>
                                      </td>
                                      <td className="td text-right">
                                        <Money value={student.lifetimeExpectedPaisa ?? student.expectedPaisa} muted />
                                      </td>
                                      <td className="td text-right font-medium">
                                        <Money value={student.lifetimePaidPaisa ?? student.paidPaisa} />
                                      </td>
                                      <td className="td text-right">
                                        <Money
                                          value={student.outstandingPaisa}
                                          tone={student.outstandingPaisa > 0 ? 'negative' : 'positive'}
                                        />
                                      </td>
                                      <td className="td text-right">
                                        <Money value={student.paidPaisa} />
                                      </td>
                                      <td className="td">
                                        <StatusBadge status={student.status} />
                                      </td>
                                      <td className="td text-right">
                                        <Link to={`/students/${student.studentId}`} className="link text-xs">
                                          View
                                        </Link>
                                      </td>
                                    </tr>
                                    {student.payments?.length ? (
                                      <tr className="bg-slate-50/60">
                                        <td colSpan={7} className="px-4 pb-3 pt-1">
                                          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                                            <table className="w-full text-xs">
                                              <thead>
                                                <tr className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-400">
                                                  <th className="px-2.5 py-1.5 text-left font-medium">Date</th>
                                                  <th className="px-2.5 py-1.5 text-left font-medium">Receipt No.</th>
                                                  <th className="px-2.5 py-1.5 text-left font-medium">Transaction No.</th>
                                                  <th className="px-2.5 py-1.5 text-left font-medium">Method</th>
                                                  <th className="px-2.5 py-1.5 text-right font-medium">Amount</th>
                                                  <th className="px-2.5 py-1.5 text-left font-medium">Remarks</th>
                                                </tr>
                                              </thead>
                                              <tbody className="divide-y divide-slate-100">
                                                {student.payments.map((payment) => (
                                                  <tr key={payment.id}>
                                                    <td className="px-2.5 py-1.5 text-slate-600">{formatDate(payment.paymentDate)}</td>
                                                    <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-600">
                                                      {payment.receiptNo ?? '—'}
                                                    </td>
                                                    <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-500">
                                                      {payment.transactionNo}
                                                    </td>
                                                    <td className="px-2.5 py-1.5 text-slate-600">{payment.methodLabel}</td>
                                                    <td className="px-2.5 py-1.5 text-right font-medium text-slate-900">
                                                      <Money value={payment.amountPaisa} />
                                                    </td>
                                                    <td className="px-2.5 py-1.5 text-slate-500">{payment.remarks ?? '—'}</td>
                                                  </tr>
                                                ))}
                                              </tbody>
                                            </table>
                                          </div>
                                        </td>
                                      </tr>
                                    ) : null}
                                  </tbody>
                                ))}
                              </table>
                            </div>
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          <Panel
            title="Student detail"
            subtitle={`${data.totals.totalStudents} students · ${data.filters.className} · every student's name, billed, paid and remaining`}
            noPadding
          >
            {data.classes.every((klass) => klass.detail.length === 0) ? (
              <p className="px-5 py-6 text-center text-sm text-slate-400">No students in this report.</p>
            ) : (
              <div className="table-wrap">
                <table className="w-full">
                  <thead className="thead">
                    <tr>
                      <th className="th">Class</th>
                      <th className="th">Student</th>
                      <th className="th">Reg. No.</th>
                      <th className="th text-right">Billed (all)</th>
                      <th className="th text-right">Paid (all)</th>
                      <th className="th text-right">Remaining</th>
                      <th className="th text-right">Paid (range)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.classes.flatMap((klass) =>
                      klass.detail.map((student) => (
                        <tr key={`${klass.classId}-${student.studentId}`} className="tr">
                          <td className="td text-slate-500">{klass.className}</td>
                          <td className="td font-medium text-slate-900">{student.studentName}</td>
                          <td className="td text-slate-500">{student.registrationNo}</td>
                          <td className="td text-right">{formatMoney(student.lifetimeExpectedPaisa ?? 0)}</td>
                          <td className="td text-right">{formatMoney(student.lifetimePaidPaisa ?? 0)}</td>
                          <td
                            className={`td text-right font-medium ${student.outstandingPaisa > 0 ? 'text-rose-600' : 'text-emerald-600'
                              }`}
                          >
                            {formatMoney(student.outstandingPaisa)}
                          </td>
                          <td className="td text-right">{formatMoney(student.paidPaisa)}</td>
                        </tr>
                      )),
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                      <td className="td" colSpan={3}>
                        Total · {data.totals.totalStudents} students
                      </td>
                      <td className="td text-right">{formatMoney(data.totals.lifetimeExpectedPaisa ?? 0)}</td>
                      <td className="td text-right">{formatMoney(data.totals.lifetimePaidPaisa ?? 0)}</td>
                      <td className="td text-right">{formatMoney(data.totals.outstandingPaisa)}</td>
                      <td className="td text-right">{formatMoney(data.totals.collectionPaisa)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Panel>

          {data.paymentGroups && (data.paymentGroups.byDay.length > 0 || data.paymentGroups.byMonth.length > 0) ? (
            <Panel
              title={groupBy === 'day' ? 'Collections by day' : 'Collections by month'}
              subtitle="Each payment is listed with the student's name, so the same view is exported to PDF, Excel and CSV."
              action={
                <div className="no-print inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => setGroupBy('day')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${groupBy === 'day'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                      }`}
                  >
                    Day-wise
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupBy('month')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${groupBy === 'month'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                      }`}
                  >
                    Month-wise
                  </button>
                </div>
              }
              noPadding
            >
              <div className="divide-y divide-slate-100">
                {(groupBy === 'day' ? data.paymentGroups.byDay : data.paymentGroups.byMonth).map((group) => (
                  <div key={group.key}>
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50/80 px-4 py-2 text-xs">
                      <span className="font-semibold text-slate-700">{group.label}</span>
                      <span className="text-slate-500">
                        {group.students} students · {group.transactions} transactions ·{' '}
                        <span className="font-semibold text-slate-900">{formatMoney(group.amountPaisa)}</span>
                      </span>
                    </div>
                    <div className="table-wrap">
                      <table className="w-full">
                        <thead className="thead">
                          <tr>
                            <th className="th">Student</th>
                            <th className="th">Reg. No.</th>
                            <th className="th">Class</th>
                            <th className="th">Receipt No.</th>
                            <th className="th">Method</th>
                            <th className="th text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.rows.map((payment) => (
                            <tr key={`${group.key}-${payment.id}`} className="tr">
                              <td className="td font-medium text-slate-900">{payment.studentName}</td>
                              <td className="td text-slate-500">{payment.registrationNo}</td>
                              <td className="td text-slate-500">{payment.className}</td>
                              <td className="td font-mono text-xs text-slate-500">{payment.receiptNo ?? '—'}</td>
                              <td className="td text-slate-600">{payment.methodLabel}</td>
                              <td className="td text-right font-medium text-slate-900">
                                <Money value={payment.amountPaisa} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          ) : null}

          <Panel title="Report totals" subtitle={`${formatDate(data.from)} to ${formatDate(data.to)}`}>
            <div className="grid gap-4 text-sm sm:grid-cols-3 lg:grid-cols-4">
              <Total label="Students" value={data.totals.totalStudents.toLocaleString()} />
              <Total label="Paid students" value={data.totals.studentsPaid.toLocaleString()} />
              <Total label="Transactions" value={data.totals.transactions.toLocaleString()} />
              <Total label="Collected (range)" value={formatMoney(data.totals.collectionPaisa)} />
              <Total label="Expected (range)" value={formatMoney(data.totals.expectedPaisa)} />
              <Total label="Billed (all time)" value={formatMoney(data.totals.lifetimeExpectedPaisa ?? 0)} />
              <Total label="Paid (all time)" value={formatMoney(data.totals.lifetimePaidPaisa ?? 0)} />
              <Total
                label="Remaining (all time)"
                value={formatMoney(data.totals.outstandingPaisa)}
                tone={data.totals.outstandingPaisa > 0 ? 'rose' : 'emerald'}
              />
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}

function Total({ label, value, tone }: { label: string; value: string; tone?: 'rose' | 'emerald' }) {
  return (
    <div>
      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p
        className={
          tone === 'rose'
            ? 'mt-0.5 font-semibold text-rose-600'
            : tone === 'emerald'
              ? 'mt-0.5 font-semibold text-emerald-600'
              : 'mt-0.5 font-semibold text-slate-900'
        }
      >
        {value}
      </p>
    </div>
  );
}
