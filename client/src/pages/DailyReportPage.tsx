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
} from '../components/ui';
import ExportButtons from '../components/ExportButtons';
import ReportTabs from '../components/ReportTabs';
import { DataTable, type DataTableColumn } from '../components/DataTable';

type DailyPaymentRow = DailyReport['rows'][number];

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

      <ReportTabs />

      <div className="no-print card mb-5 p-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[170px_180px_180px_180px_minmax(0,1fr)]">
          <Field label="Report date" className="min-w-0" htmlFor="daily-date">
            <Input
              id="daily-date"
              type="date"
              value={date}
              max={bootstrap?.today}
              onChange={(event) => setDate(event.target.value)}
              aria-label="Report date"
            />
          </Field>
          <Field label="Academic session" className="min-w-0" htmlFor="daily-session">
            <Select
              id="daily-session"
              value={sessionId}
              onChange={(event) => setSessionId(event.target.value)}
              aria-label="Filter by session"
            >
              <option value="">All sessions</option>
              {(bootstrap?.sessions ?? []).map((session) => (
                <option key={session.id} value={session.id}>
                  {session.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Class" className="min-w-0" htmlFor="daily-class">
            <Select
              id="daily-class"
              value={classId}
              onChange={(event) => setClassId(event.target.value)}
              aria-label="Filter by class"
            >
              <option value="">All classes</option>
              {(bootstrap?.classes ?? []).map((klass) => (
                <option key={klass.id} value={klass.id}>
                  {klass.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Payment method" className="min-w-0" htmlFor="daily-method">
            <Select
              id="daily-method"
              value={method}
              onChange={(event) => setMethod(event.target.value)}
              aria-label="Filter by payment method"
            >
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
          <Field label="Search payments" className="min-w-0" htmlFor="daily-search">
            <SearchInput
              id="daily-search"
              value={search}
              onChange={setSearch}
              placeholder="Student, registration or transaction no…"
            />
          </Field>
        </div>
      </div>

      {loading && !data ? (
        <PageLoader label="Building daily report…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : data ? (
        <div className="print-area space-y-5">
          <div className="grid gap-3 min-[380px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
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
                <p className="px-5 py-6 text-center text-sm text-muted">No class activity.</p>
              ) : (
                <div className="divide-y divide-line">
                  {data.classBreakdown.map((row) => (
                    <div key={row.classId} className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
                      <div className="min-w-0">
                        <p className="text-base font-medium text-ink">{row.className}</p>
                        <p className="text-sm text-muted">
                          {row.students} students · {row.transactions} transactions
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <Money value={row.totalPaisa} className="text-base font-semibold" />
                        <p className="text-sm text-muted">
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
                <p className="px-5 py-6 text-center text-sm text-muted">No payment methods used.</p>
              ) : (
                <div className="divide-y divide-line">
                  {data.methodBreakdown.map((row) => (
                    <div key={row.method} className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                          <Wallet className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-base font-medium text-ink">{row.methodLabel}</p>
                          <p className="text-sm text-muted">{row.transactions} transactions</p>
                        </div>
                      </div>
                      <Money value={row.totalPaisa} className="shrink-0 text-base font-semibold" />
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
            <DataTable
              rows={data.rows}
              rowKey={(row) => row.paymentId}
              columns={dailyPaymentColumns()}
              empty={
                <EmptyState
                  icon={CalendarDays}
                  title="No payments on this date"
                  description="Try another date or clear the filters."
                />
              }
              footer={
                <tr className="border-t border-line bg-slate-50">
                  <td colSpan={5} />
                  <td className="hidden lg:table-cell" />
                  <td className="px-4 py-3.5 text-right text-sm font-semibold text-muted">
                    Grand total
                  </td>
                  <td className="px-4 py-3.5 text-right text-base font-semibold text-ink">
                    <Money value={data.grandTotalPaisa} />
                  </td>
                  <td />
                </tr>
              }
              mobileSummary={
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-muted">Grand total</span>
                  <Money value={data.grandTotalPaisa} className="text-base font-semibold" />
                </div>
              }
            />
          </Panel>

          <p className="text-sm text-muted">
            Includes posted payments only. Reversed and corrected entries are excluded from the total
            but retained in the audit trail.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function dailyPaymentColumns(): DataTableColumn<DailyPaymentRow>[] {
  return [
    {
      key: 'srNo',
      header: '#',
      hideOnMobile: true,
      cell: (row) => <span className="text-slate-500">{row.srNo}</span>,
    },
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (row) => (
        <>
          <p className="font-medium text-ink">{row.studentName}</p>
          <p className="text-sm text-muted">
            {row.registrationNo} · s/o {row.fatherName}
          </p>
        </>
      ),
    },
    { key: 'class', header: 'Class', cell: (row) => row.className },
    {
      key: 'transaction',
      header: 'Transaction',
      cell: (row) => <span className="font-mono text-sm">{row.transactionNo}</span>,
    },
    { key: 'method', header: 'Method', cell: (row) => paymentMethodLabel(row.method) },
    {
      key: 'collector',
      header: 'Collector',
      showFrom: 'lg',
      cell: (row) => <span className="text-sm text-slate-600">{row.enteredByName}</span>,
    },
    {
      key: 'reference',
      header: 'Reference',
      cell: (row) => <span className="text-sm text-muted">{row.reference || '—'}</span>,
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      highlight: true,
      cell: (row) => (
        <span className="font-medium">
          <Money value={row.amountPaisa} />
        </span>
      ),
    },
    {
      key: 'receipt',
      header: 'Receipt',
      cell: (row) =>
        row.receiptNo ? (
          <Link
            to={`/receipts?search=${encodeURIComponent(row.receiptNo)}`}
            className="link font-mono text-sm"
          >
            {row.receiptNo}
          </Link>
        ) : (
          <span className="text-sm text-muted">—</span>
        ),
    },
  ];
}
