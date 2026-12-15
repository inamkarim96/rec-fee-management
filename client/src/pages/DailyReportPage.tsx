import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ReceiptText, TrendingUp, UserRound, Wallet } from 'lucide-react';
import { qs, useApi, useDebounced } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatMoney, paymentMethodLabel, percent } from '../lib/format';
import type { DailyReport } from '../lib/types';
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
  SearchInput,
  Select,
  StatCard,
  TableSkeleton,
} from '../components/ui';
import ExportButtons from '../components/ExportButtons';

export default function DailyReportPage() {
  const { bootstrap } = useAuth();
  const [date, setDate] = useState(bootstrap?.today ?? '');
  const [classId, setClassId] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [method, setMethod] = useState('');
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 300);

  useEffect(() => {
    // Reset to the server's business date if bootstrap changes.
    if (bootstrap?.today && !date) setDate(bootstrap.today);
  }, [bootstrap?.today, date]);

  const params = { date, classId, sessionId, method, search: debounced };
  const { data, loading, error, refetch } = useApi<DailyReport>(
    `/reports/daily${qs(params)}`,
  );

  return (
    <div>
      <PageHeader
        eyebrow="Reports"
        title="Daily collection report"
        subtitle="Every posted payment for a selected day, with class and method breakdowns."
        actions={
          <ExportButtons
            path="/reports/daily"
            params={params}
            filename={`daily-collection-${date}`}
            disabled={!data}
          />
        }
      />

      <div className="no-print card mb-5 p-3">
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-[155px_150px_150px_150px_1fr]">
          <Field label="Report date" className="!mb-0">
            <Input
              type="date"
              value={date}
              max={bootstrap?.today}
              onChange={(event) => setDate(event.target.value)}
            />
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
          <Field label="Method" className="!mb-0">
            <Select value={method} onChange={(event) => setMethod(event.target.value)}>
              <option value="">All methods</option>
              {(bootstrap?.allPaymentMethods ?? bootstrap?.paymentMethods ?? [
                { value: 'cash', label: 'Cash' },
                { value: 'bank', label: 'Bank Transfer' },
                { value: 'easypaisa', label: 'EasyPaisa' },
                { value: 'online', label: 'Online' },
                { value: 'other', label: 'Other' },
              ]).map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Search" className="!mb-0">
            <SearchInput value={search} onChange={setSearch} placeholder="Student, registration or transaction no…" />
          </Field>
        </div>
      </div>

      {loading && !data ? (
        <PageLoader label="Building daily report…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : data ? (
        <div className="print-area space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total collection"
              value={<Money value={data.summary.totalCollectionPaisa} />}
              sub={`${data.summary.totalTransactions} transactions`}
              icon={Wallet}
              tone="emerald"
            />
            <StatCard
              label="Students paid"
              value={data.summary.totalStudents}
              sub={data.filters.className}
              icon={UserRound}
              tone="indigo"
            />
            <StatCard
              label="Average payment"
              value={
                <Money
                  value={
                    data.summary.totalTransactions
                      ? Math.round(data.summary.totalCollectionPaisa / data.summary.totalTransactions)
                      : 0
                  }
                />
              }
              sub={data.filters.methodLabel}
              icon={TrendingUp}
              tone="sky"
            />
            <StatCard
              label="Excluded (non-posted)"
              value={data.summary.excludedTransactions}
              sub={`${formatMoney(data.summary.excludedAmountPaisa)} reversed/corrected`}
              icon={ReceiptText}
              tone={data.summary.excludedTransactions ? 'amber' : 'slate'}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="By class" subtitle="Collection distribution for the day" noPadding>
              {data.classBreakdown.length === 0 ? (
                <p className="px-5 py-6 text-center text-sm text-slate-400">No class activity.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.classBreakdown.map((row) => (
                    <div key={row.classId} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div>
                        <p className="text-sm font-medium text-slate-800">{row.className}</p>
                        <p className="text-[11px] text-slate-400">
                          {row.students} students · {row.transactions} transactions
                        </p>
                      </div>
                      <div className="text-right">
                        <Money value={row.totalPaisa} className="text-sm" />
                        <p className="text-[11px] text-slate-400">
                          {percent(
                            data.summary.totalCollectionPaisa
                              ? (row.totalPaisa / data.summary.totalCollectionPaisa) * 100
                              : 0,
                            0,
                          )}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="By method" subtitle="How contributions were paid" noPadding>
              {data.methodBreakdown.length === 0 ? (
                <p className="px-5 py-6 text-center text-sm text-slate-400">No payment methods used.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.methodBreakdown.map((row) => (
                    <div key={row.method} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                          <Wallet className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="text-sm font-medium text-slate-800">{row.methodLabel}</p>
                          <p className="text-[11px] text-slate-400">{row.transactions} transactions</p>
                        </div>
                      </div>
                      <Money value={row.totalPaisa} className="text-sm" />
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>

          <Panel
            title={`Payments on ${formatDate(data.date)}`}
            subtitle={`${data.filters.className} · ${data.filters.methodLabel}`}
            action={<Badge tone="indigo">{data.summary.totalTransactions} rows</Badge>}
            noPadding
          >
            {data.rows.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title="No payments on this date"
                description="Try another date or clear the filters."
              />
            ) : (
              <>
              <div className="divide-y divide-slate-100 md:hidden">
                {data.rows.map((row) => (
                  <div key={row.paymentId} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">{row.studentName}</p>
                        <p className="text-[11px] text-slate-400">
                          {row.registrationNo} · {row.className}
                        </p>
                      </div>
                      <Money value={row.amountPaisa} className="shrink-0 text-sm font-semibold" />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                      <span className="font-mono">{row.transactionNo}</span>
                      <span className="text-slate-300">·</span>
                      <span>{paymentMethodLabel(row.method)}</span>
                      {row.reference ? (
                        <>
                          <span className="text-slate-300">·</span>
                          <span>{row.reference}</span>
                        </>
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                      {row.receiptNo ? (
                        <Link
                          to={`/receipts?search=${encodeURIComponent(row.receiptNo)}`}
                          className="link font-mono text-xs"
                        >
                          {row.receiptNo}
                        </Link>
                      ) : (
                        <span className="text-slate-400">No receipt</span>
                      )}
                      <span className="truncate text-slate-400">{row.enteredByName}</span>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between bg-slate-50 px-4 py-3">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Grand total</span>
                  <Money value={data.grandTotalPaisa} className="text-sm font-semibold" />
                </div>
              </div>
              <div className="table-wrap hidden md:block">
                <table className="w-full">
                  <thead className="thead">
                    <tr>
                      <th className="th">#</th>
                      <th className="th">Student</th>
                      <th className="th">Class</th>
                      <th className="th">Transaction</th>
                      <th className="th">Method</th>
                      <th className="th hidden lg:table-cell">Collector</th>
                      <th className="th">Reference</th>
                      <th className="th text-right">Amount</th>
                      <th className="th">Receipt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row) => (
                      <tr key={row.paymentId} className="tr">
                        <td className="td text-slate-400">{row.srNo}</td>
                        <td className="td">
                          <p className="font-medium text-slate-900">{row.studentName}</p>
                          <p className="text-[11px] text-slate-400">
                            {row.registrationNo} · s/o {row.fatherName}
                          </p>
                        </td>
                        <td className="td">{row.className}</td>
                        <td className="td font-mono text-xs">{row.transactionNo}</td>
                        <td className="td">{paymentMethodLabel(row.method)}</td>
                        <td className="td hidden lg:table-cell text-xs text-slate-600">{row.enteredByName}</td>
                        <td className="td text-xs text-slate-500">{row.reference || '—'}</td>
                        <td className="td text-right font-medium">
                          <Money value={row.amountPaisa} />
                        </td>
                        <td className="td">
                          {row.receiptNo ? (
                            <Link to={`/receipts?search=${encodeURIComponent(row.receiptNo)}`} className="link font-mono text-xs">
                              {row.receiptNo}
                            </Link>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50/80">
                      <td colSpan={7} className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Grand total
                      </td>
                      <td className="px-4 py-3 text-right text-sm font-semibold text-slate-900">
                        <Money value={data.grandTotalPaisa} />
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
              </>
            )}
          </Panel>

          <p className="text-[11px] text-slate-400">
            Generated from posted payments only. Reversed and corrected entries are excluded from the total
            but retained in the audit trail.
          </p>
        </div>
      ) : null}
    </div>
  );
}
