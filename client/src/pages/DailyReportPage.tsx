import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Calculator,
  CalendarDays,
  ReceiptText,
  TrendingUp,
  UserRound,
  Wallet,
} from 'lucide-react';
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
              sub={`Σ posted payments on ${formatDate(data.date)} · ${data.summary.totalTransactions} transactions`}
              icon={Wallet}
              tone="emerald"
            />
            <StatCard
              label="Students paid"
              value={data.summary.totalStudents}
              sub={`Distinct students with posted payments · ${data.filters.className}`}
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
              sub={`Collection ÷ Transactions · ${data.filters.methodLabel}`}
              icon={TrendingUp}
              tone="sky"
            />
            <StatCard
              label="Excluded (non-posted)"
              value={data.summary.excludedTransactions}
              sub={`${formatMoney(data.summary.excludedAmountPaisa)} reversed/corrected · not in total`}
              icon={ReceiptText}
              tone={data.summary.excludedTransactions ? 'amber' : 'slate'}
            />
          </div>

          <DailyCalculationPanel data={data} />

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

        </div>
      ) : null}
    </div>
  );
}

function DailyCalculationPanel({ data }: { data: DailyReport }) {
  const { summary, filters } = data;
  const averagePaisa = summary.totalTransactions
    ? Math.round(summary.totalCollectionPaisa / summary.totalTransactions)
    : 0;
  const classBreakdownTotal = data.classBreakdown.reduce((sum, row) => sum + row.totalPaisa, 0);
  const methodBreakdownTotal = data.methodBreakdown.reduce((sum, row) => sum + row.totalPaisa, 0);
  const filterSummary =
    filters.search || filters.sessionId || filters.classId || filters.method
      ? `matching the active filters (${filters.className}, ${filters.methodLabel}${filters.search ? `, search “${filters.search}”` : ''})`
      : 'with no extra filters';
  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-2">
          <Calculator className="h-4 w-4 text-primary" />
          How amounts are calculated
        </span>
      }
      subtitle={`Live formulas using the figures on this screen for ${formatDate(data.date)}`}
    >
      <div className="grid gap-3 lg:grid-cols-2">
        <DailyFormulaItem
          label="1 · Total collection"
          formula={
            <>
              Σ posted payment amounts on {formatDate(data.date)} ={' '}
              <strong className="text-ink">{formatMoney(summary.totalCollectionPaisa)}</strong>
            </>
          }
          note={`Includes every payment dated ${formatDate(data.date)} with status “posted” ${filterSummary}. Reversed and corrected payments are excluded.`}
        />
        <DailyFormulaItem
          label="2 · Transactions"
          formula={
            <>
              Count of posted payment rows ={' '}
              <strong className="text-ink">{summary.totalTransactions}</strong>
            </>
          }
          note="One transaction is one posted payment row. Multiple payments by the same student in a day each count as a separate transaction."
        />
        <DailyFormulaItem
          label="3 · Average payment"
          formula={
            <>
              Total collection ÷ Transactions = {formatMoney(summary.totalCollectionPaisa)} ÷{' '}
              {summary.totalTransactions} ={' '}
              <strong className="text-ink">{formatMoney(averagePaisa)}</strong>
            </>
          }
          note="Average amount per posted transaction for the selected date and filters."
        />
        <DailyFormulaItem
          label="4 · Students paid"
          formula={
            <>
              Count of distinct students with a posted payment ={' '}
              <strong className="text-ink">{summary.totalStudents}</strong>
            </>
          }
          note="A student who makes more than one payment on the same day is counted once."
        />
        <DailyFormulaItem
          label="5 · Breakdown reconciliation"
          formula={
            <>
              Σ class totals = {formatMoney(classBreakdownTotal)} · Σ method totals ={' '}
              {formatMoney(methodBreakdownTotal)}
            </>
          }
          note={`Both breakdowns must equal Total collection (${formatMoney(summary.totalCollectionPaisa)}). Each percentage in the breakdowns is that group's total ÷ Total collection × 100.`}
        />
        <DailyFormulaItem
          label="6 · Excluded (non-posted)"
          formula={
            <>
              Reversed/corrected payments dated {formatDate(data.date)} ={' '}
              <strong className="text-ink">
                {formatMoney(summary.excludedAmountPaisa)}
              </strong>{' '}
              ({summary.excludedTransactions} transactions)
            </>
          }
          note="These entries are not included in Total collection, but remain visible in the audit trail."
        />
      </div>
    </Panel>
  );
}

function DailyFormulaItem({
  label,
  formula,
  note,
}: {
  label: string;
  formula: ReactNode;
  note: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-line bg-slate-50/70 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 break-words text-sm font-medium leading-relaxed text-slate-800 tabular-nums">
        {formula}
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-muted">{note}</p>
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
