import { Fragment, useState } from 'react';
import {
  CalendarRange,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  TrendingUp,
  UserRound,
  Wallet,
} from 'lucide-react';
import { qs, useApi, useDebounced } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatMoney, monthLabel, percent } from '../lib/format';
import type { MonthlyReport } from '../lib/types';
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
  SearchInput,
  Select,
  StatCard,
  StatusBadge,
  TableSkeleton,
} from '../components/ui';
import ExportButtons from '../components/ExportButtons';

export default function MonthlyReportPage() {
  const { bootstrap } = useAuth();
  const [month, setMonth] = useState(bootstrap?.currentPeriod ?? '');
  const [classId, setClassId] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const debounced = useDebounced(search, 300);

  const params = { month, classId, sessionId, search: debounced };
  const { data, loading, error, refetch } = useApi<MonthlyReport>(`/reports/monthly${qs(params)}`);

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
        title="Monthly Contribution report"
        subtitle="Month-wise expected Contributions, collections, outstanding balances and per-student detail."
        actions={
          <ExportButtons
            path="/reports/monthly"
            params={params}
            filename={`monthly-report-${month}`}
            disabled={!data}
          />
        }
      />

      <div className="no-print card mb-5 p-3">
        <div className="grid gap-2.5 md:grid-cols-[160px_150px_160px_1fr]">
          <Field label="Month" className="!mb-0">
            <Input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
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
          <Field label="Search student" className="!mb-0">
            <SearchInput value={search} onChange={setSearch} placeholder="Name, registration or father…" />
          </Field>
        </div>
      </div>

      {loading && !data ? (
        <PageLoader label="Building monthly report…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : data ? (
        <div className="print-area space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Collected"
              value={<Money value={data.summary.totalCollectionPaisa} />}
              sub={`${data.summary.totalTransactions} transactions`}
              icon={Wallet}
              tone="emerald"
            />
            <StatCard
              label="Expected"
              value={<Money value={data.summary.totalExpectedPaisa} />}
              sub={`${data.summary.totalStudents} students`}
              icon={CircleDollarSign}
              tone="indigo"
            />
            <StatCard
              label="Outstanding (as of month end)"
              value={<Money value={data.summary.totalOutstandingPaisa} tone={data.summary.totalOutstandingPaisa > 0 ? 'negative' : 'positive'} />}
              sub={`${data.summary.studentsNoPayment} students with no payment`}
              icon={TrendingUp}
              tone={data.summary.totalOutstandingPaisa > 0 ? 'rose' : 'emerald'}
            />
            <StatCard
              label="Collection rate"
              value={percent(data.summary.collectionRate)}
              sub={`${data.summary.studentsPaid} paid · ${data.summary.studentsPartial} partial`}
              icon={UserRound}
              tone="sky"
            />
          </div>

          <Panel
            title={`Class summary — ${monthLabel(data.month)}`}
            subtitle={`${formatDate(data.from)} to ${formatDate(data.to)}`}
            action={<Badge tone="indigo">{data.classSummary.length} classes</Badge>}
            noPadding
          >
            <div className="divide-y divide-slate-100 md:hidden">
              {data.classSummary.map((row) => {
                const rate = row.expectedPaisa ? (row.collectionPaisa / row.expectedPaisa) * 100 : 0;
                return (
                  <div key={row.classId} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">{row.className}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.totalStudents} students · {row.studentsPaid} paid · {row.studentsPartial} partial ·{' '}
                          {row.studentsNoPayment} unpaid
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-slate-600">{percent(rate, 0)}</span>
                    </div>
                    <ProgressBar
                      value={rate}
                      tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
                      className="mt-2"
                    />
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
                          <Money value={row.collectionPaisa} />
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-slate-400">Outstanding</p>
                        <p className={row.outstandingPaisa > 0 ? 'font-medium text-rose-600' : 'font-medium text-emerald-600'}>
                          {row.outstandingPaisa > 0 ? <Money value={row.outstandingPaisa} /> : 'Clear'}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
              <div className="flex items-center justify-between gap-3 bg-slate-50 px-4 py-3 text-xs">
                <span className="font-semibold uppercase tracking-wide text-slate-500">
                  Total · {data.summary.totalStudents} students
                </span>
                <Money value={data.summary.totalCollectionPaisa} className="text-sm font-semibold" />
              </div>
            </div>
            <div className="table-wrap hidden md:block">
              <table className="w-full">
                <thead className="thead">
                  <tr>
                    <th className="th">Class</th>
                    <th className="th text-right">Students</th>
                    <th className="th text-right">Paid</th>
                    <th className="th text-right">Partial</th>
                    <th className="th text-right">No payment</th>
                    <th className="th text-right">Expected</th>
                    <th className="th text-right">Collected</th>
                    <th className="th text-right">Outstanding</th>
                    <th className="th text-right">Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {data.classSummary.map((row) => {
                    const rate = row.expectedPaisa ? (row.collectionPaisa / row.expectedPaisa) * 100 : 0;
                    return (
                      <tr key={row.classId} className="tr">
                        <td className="td font-medium text-slate-900">{row.className}</td>
                        <td className="td text-right">{row.totalStudents}</td>
                        <td className="td text-right text-emerald-600">{row.studentsPaid}</td>
                        <td className="td text-right text-amber-600">{row.studentsPartial}</td>
                        <td className="td text-right text-rose-600">{row.studentsNoPayment}</td>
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
                            <ProgressBar
                              value={rate}
                              tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
                              className="w-16"
                            />
                            <span className="w-10 text-right text-xs font-medium text-slate-600">
                              {percent(rate, 0)}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50/80 font-medium">
                    <td className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Total</td>
                    <td className="px-4 py-3 text-right text-sm">{data.summary.totalStudents}</td>
                    <td className="px-4 py-3 text-right text-sm text-emerald-600">{data.summary.studentsPaid}</td>
                    <td className="px-4 py-3 text-right text-sm text-amber-600">{data.summary.studentsPartial}</td>
                    <td className="px-4 py-3 text-right text-sm text-rose-600">{data.summary.studentsNoPayment}</td>
                    <td className="px-4 py-3 text-right text-sm">
                      <Money value={data.summary.totalExpectedPaisa} muted />
                    </td>
                    <td className="px-4 py-3 text-right text-sm">
                      <Money value={data.summary.totalCollectionPaisa} />
                    </td>
                    <td className="px-4 py-3 text-right text-sm">
                      <Money value={data.summary.totalOutstandingPaisa} />
                    </td>
                    <td className="px-4 py-3 text-right text-sm">{percent(data.summary.collectionRate, 0)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Panel>

          <Panel
            title="Student detail"
            subtitle="Click a row to see the individual payments recorded in this month"
            action={<Badge tone="indigo">{data.rows.length} students</Badge>}
            noPadding
          >
            {data.rows.length === 0 ? (
              <EmptyState
                icon={CalendarRange}
                title="No students match these filters"
                description="Try a different class or clear the search."
              />
            ) : (
              <>
                <div className="divide-y divide-slate-100 md:hidden">
                  {data.rows.map((row) => {
                    const open = expanded.has(row.studentId);
                    return (
                      <div key={row.studentId} className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggle(row.studentId)}
                          className="flex w-full items-start justify-between gap-2 text-left"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900">{row.studentName}</p>
                            <p className="text-[11px] text-slate-400">
                              {row.registrationNo} · {row.className}
                            </p>
                          </div>
                          <span className="flex shrink-0 items-center gap-2">
                            <StatusBadge status={row.status} />
                            {open ? (
                              <ChevronDown className="h-4 w-4 text-slate-400" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-slate-400" />
                            )}
                          </span>
                        </button>
                        <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                          <div>
                            <p className="text-slate-400">Expected</p>
                            <p className="font-medium text-slate-700">
                              <Money value={row.monthExpectedPaisa} muted />
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-400">Paid</p>
                            <p className="font-medium text-slate-900">
                              <Money value={row.monthPaidPaisa} />
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-slate-400">Month due</p>
                            <p className={row.monthOutstandingPaisa > 0 ? 'font-medium text-rose-600' : 'font-medium text-emerald-600'}>
                              {row.monthOutstandingPaisa > 0 ? <Money value={row.monthOutstandingPaisa} /> : 'Clear'}
                            </p>
                          </div>
                        </div>
                        <p className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                          <span>Overall outstanding</span>
                          <Money value={row.outstandingPaisa} muted />
                        </p>
                        {open ? (
                          <div className="mt-2 rounded-lg bg-slate-50 p-2.5">
                            {row.paymentDates.length === 0 ? (
                              <p className="text-xs text-slate-400">No payments recorded this month.</p>
                            ) : (
                              <div className="space-y-1.5">
                                {row.paymentDates.map((payment) => (
                                  <div
                                    key={`${payment.transactionNo}-${payment.date}`}
                                    className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                                  >
                                    <span className="font-medium text-slate-700">{formatMoney(payment.amountPaisa)}</span>
                                    <span className="text-slate-400">{formatDate(payment.date)}</span>
                                    <Badge tone="slate">{payment.methodLabel}</Badge>
                                    <span className="ml-auto font-mono text-[10px] text-slate-400">
                                      {payment.receiptNo ?? payment.transactionNo}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <div className="table-wrap hidden md:block">
                  <table className="w-full">
                    <thead className="thead">
                      <tr>
                        <th className="th w-8" />
                        <th className="th">Student</th>
                        <th className="th">Class</th>
                        <th className="th text-right">Month expected</th>
                        <th className="th text-right">Month paid</th>
                        <th className="th text-right">Month outstanding</th>
                        <th className="th text-right">Overall outstanding</th>
                        <th className="th">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((row) => (
                        <Fragment key={row.studentId}>
                          <tr
                            className="tr cursor-pointer"
                            onClick={() => toggle(row.studentId)}
                          >
                            <td className="td text-slate-400">
                              {expanded.has(row.studentId) ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </td>
                            <td className="td">
                              <p className="font-medium text-slate-900">{row.studentName}</p>
                              <p className="text-[11px] text-slate-400">
                                {row.registrationNo} · s/o {row.fatherName}
                              </p>
                            </td>
                            <td className="td">{row.className}</td>
                            <td className="td text-right">
                              <Money value={row.monthExpectedPaisa} muted />
                            </td>
                            <td className="td text-right font-medium">
                              <Money value={row.monthPaidPaisa} />
                            </td>
                            <td className="td text-right">
                              {row.monthOutstandingPaisa > 0 ? (
                                <span className="text-rose-600">
                                  <Money value={row.monthOutstandingPaisa} />
                                </span>
                              ) : (
                                <span className="text-emerald-600">—</span>
                              )}
                            </td>
                            <td className="td text-right">
                              <Money value={row.outstandingPaisa} muted />
                            </td>
                            <td className="td">
                              <StatusBadge status={row.status} />
                            </td>
                          </tr>
                          {expanded.has(row.studentId) ? (
                            <tr className="bg-slate-50/60">
                              <td />
                              <td colSpan={7} className="px-4 py-3">
                                {row.paymentDates.length === 0 ? (
                                  <p className="text-xs text-slate-400">No payments recorded this month.</p>
                                ) : (
                                  <div className="flex flex-wrap gap-2">
                                    {row.paymentDates.map((payment) => (
                                      <span
                                        key={`${payment.transactionNo}-${payment.date}`}
                                        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-sm"
                                      >
                                        <span className="font-medium text-slate-700">
                                          {formatMoney(payment.amountPaisa)}
                                        </span>
                                        <span className="text-slate-400">{formatDate(payment.date)}</span>
                                        <Badge tone="slate">{payment.methodLabel}</Badge>
                                        <span className="font-mono text-[10px] text-slate-400">
                                          {payment.receiptNo ?? payment.transactionNo}
                                        </span>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Panel>

          <p className="text-[11px] text-slate-400">
            “Outstanding (as of month end)” is cumulative through the end of the selected month. Month
            expected and paid figures relate only to {monthLabel(data.month)}.
          </p>
        </div>
      ) : null}
    </div>
  );
}
