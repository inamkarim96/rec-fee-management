import { useState, type ReactNode } from 'react';
import {
  Calculator,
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
import type { MonthlyClassSummary, MonthlyReport, MonthlyRow } from '../lib/types';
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
  SummaryMetrics,
} from '../components/ui';
import ExportButtons from '../components/ExportButtons';
import ReportTabs from '../components/ReportTabs';
import { DataTable, type DataTableColumn } from '../components/DataTable';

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
        title="Monthly contribution report"
        subtitle="Month-wise expected contributions, collections, outstanding balances and per-student detail."
        actions={
          <ExportButtons
            path="/reports/monthly"
            params={params}
            filename="monthly-report"
            disabled={!data}
            askMonthlyStudentScope
            monthlyMonth={month}
          />
        }
      />

      <ReportTabs />

      <div className="no-print card mb-5 p-4">
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-[170px_180px_180px_minmax(0,1fr)]">
          <Field label="Month" className="min-w-0" htmlFor="monthly-month">
            <Input
              id="monthly-month"
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              aria-label="Report month"
            />
          </Field>
          <Field label="Academic session" className="min-w-0" htmlFor="monthly-session">
            <Select
              id="monthly-session"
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
          <Field label="Class" className="min-w-0" htmlFor="monthly-class">
            <Select
              id="monthly-class"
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
          <Field label="Search student" className="min-w-0" htmlFor="monthly-search">
            <SearchInput
              id="monthly-search"
              value={search}
              onChange={setSearch}
              placeholder="Name, registration or father…"
            />
          </Field>
        </div>
      </div>

      {loading && !data ? (
        <PageLoader label="Building monthly report…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : data ? (
        <div className="print-area space-y-5">
          {(data.reconciliation?.dayWiseDifferencePaisa !== 0 ||
            data.reconciliation?.classWiseDifferencePaisa !== 0) && data.reconciliation && (
              <div
                role="alert"
                className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
              >
                Collection totals differ. Day-wise difference{' '}
                <Money value={data.reconciliation.dayWiseDifferencePaisa} /> · Class-wise difference{' '}
                <Money value={data.reconciliation.classWiseDifferencePaisa} />
              </div>
            )}
          <div className="grid gap-3 min-[380px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
            <StatCard
              label="Collected"
              value={<Money value={data.summary.totalCollectionPaisa} />}
              sub={`All posted payments in ${monthLabel(data.month)} · includes ${formatMoney(data.summary.totalOverpaidPaisa)} overpaid`}
              icon={Wallet}
              tone="emerald"
            />
            <StatCard
              label="Expected"
              value={<Money value={data.summary.totalExpectedPaisa} />}
              sub={`${data.summary.activeTransportStudents} active transport students`}
              icon={CircleDollarSign}
              tone="indigo"
            />
            <StatCard
              label="Outstanding (as of month end)"
              value={
                <Money
                  value={data.summary.totalOutstandingPaisa}
                  tone={data.summary.totalOutstandingPaisa > 0 ? 'negative' : 'positive'}
                />
              }
              sub={`Σ unpaid through ${monthLabel(data.month)} end · month unpaid ${formatMoney(data.summary.monthOutstandingPaisa)}`}
              icon={TrendingUp}
              tone={data.summary.totalOutstandingPaisa > 0 ? 'due' : 'emerald'}
            />
            <StatCard
              label="Collection rate"
              value={percent(data.summary.collectionRate)}
              sub={`Collected ÷ Expected × 100 · ${data.summary.studentsPaid} paid · ${data.summary.studentsPartial} partial`}
              icon={UserRound}
              tone="sky"
            />
          </div>

          <CalculationPanel data={data} />

          <Panel
            title={`Class summary — ${monthLabel(data.month)}`}
            subtitle={`${formatDate(data.from)} to ${formatDate(data.to)}`}
            action={<Badge tone="indigo">{data.classSummary.length} classes</Badge>}
            noPadding
          >
            <DataTable
              rows={data.classSummary}
              rowKey={(row) => row.classId}
              columns={classSummaryColumns()}
              renderCard={(row) => <ClassSummaryCard row={row} />}
              footer={
                <tr className="border-t border-line bg-slate-50 font-medium">
                  <td className="px-4 py-3.5 text-sm font-semibold text-muted">Total</td>
                  <td className="hidden px-4 py-3.5 text-right text-sm lg:table-cell">
                    {data.summary.totalStudents}
                  </td>
                  <td className="hidden px-4 py-3.5 text-right text-sm text-emerald-700 lg:table-cell">
                    {data.summary.studentsPaid}
                  </td>
                  <td className="hidden px-4 py-3.5 text-right text-sm text-amber-700 lg:table-cell">
                    {data.summary.studentsPartial}
                  </td>
                  <td className="hidden px-4 py-3.5 text-right text-sm text-due lg:table-cell">
                    {data.summary.studentsNoPayment}
                  </td>
                  <td className="px-4 py-3.5 text-right text-sm">
                    <Money value={data.summary.totalExpectedPaisa} muted />
                  </td>
                  <td className="px-4 py-3.5 text-right text-sm">
                    <Money value={data.summary.totalCollectionPaisa} />
                  </td>
                  <td className="px-4 py-3.5 text-right text-sm">
                    <Money value={data.summary.totalOutstandingPaisa} />
                  </td>
                  <td className="px-4 py-3.5 text-right text-sm">
                    {percent(data.summary.collectionRate, 0)}
                  </td>
                </tr>
              }
              mobileSummary={
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-semibold text-muted">
                    Total · {data.summary.totalStudents} students
                  </span>
                  <Money
                    value={data.summary.totalCollectionPaisa}
                    className="text-base font-semibold"
                  />
                </div>
              }
            />
          </Panel>

          <Panel
            title="Student detail"
            subtitle="Click a row to see the individual payments recorded in this month"
            action={<Badge tone="indigo">{data.rows.length} students</Badge>}
            noPadding
          >
            <DataTable
              rows={data.rows}
              rowKey={(row) => row.studentId}
              columns={studentDetailColumns({ expanded })}
              renderCard={(row) => (
                <StudentDetailCard row={row} open={expanded.has(row.studentId)} />
              )}
              onRowClick={(row) => toggle(row.studentId)}
              isExpanded={(row) => expanded.has(row.studentId)}
              renderExpanded={(row) => (
                <div className="space-y-3">
                  <StudentFormula row={row} month={data.month} />
                  {row.paymentDates.length === 0 ? (
                    <p className="text-sm text-muted">No payments recorded this month.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {row.paymentDates.map((payment) => (
                        <span
                          key={`${payment.transactionNo}-${payment.date}`}
                          className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm shadow-sm"
                        >
                          <span className="font-semibold text-ink">
                            {formatMoney(payment.amountPaisa)}
                          </span>
                          <span className="text-muted">{formatDate(payment.date)}</span>
                          <Badge tone="slate">{payment.methodLabel}</Badge>
                          <span className="font-mono text-sm text-muted">
                            {payment.receiptNo ?? payment.transactionNo}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              empty={
                <EmptyState
                  icon={CalendarRange}
                  title="No students match these filters"
                  description="Try a different class or clear the search."
                />
              }
            />
          </Panel>

        </div>
      ) : null}
    </div>
  );
}

function classSummaryColumns(): DataTableColumn<MonthlyClassSummary>[] {
  return [
    {
      key: 'class',
      header: 'Class',
      primary: true,
      cell: (row) => <span className="font-medium text-ink">{row.className}</span>,
    },
    {
      key: 'students',
      header: 'Students',
      align: 'right',
      showFrom: 'lg',
      cell: (row) => row.totalStudents,
    },
    {
      key: 'paid',
      header: 'Paid',
      align: 'right',
      showFrom: 'lg',
      cell: (row) => <span className="text-emerald-700">{row.studentsPaid}</span>,
    },
    {
      key: 'partial',
      header: 'Partial',
      align: 'right',
      showFrom: 'lg',
      cell: (row) => <span className="text-amber-700">{row.studentsPartial}</span>,
    },
    {
      key: 'noPayment',
      header: 'No payment',
      align: 'right',
      showFrom: 'lg',
      cell: (row) => <span className="text-due">{row.studentsNoPayment}</span>,
    },
    {
      key: 'expected',
      header: 'Expected',
      align: 'right',
      cell: (row) => <Money value={row.expectedPaisa} muted />,
    },
    {
      key: 'collected',
      header: 'Collected',
      align: 'right',
      highlight: true,
      cell: (row) => (
        <span className="font-medium">
          <Money value={row.collectionPaisa} />
        </span>
      ),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      cell: (row) =>
        row.outstandingPaisa > 0 ? (
          <span className="text-due">
            <Money value={row.outstandingPaisa} tone="negative" />
          </span>
        ) : (
          <span className="text-emerald-700">Clear</span>
        ),
    },
    {
      key: 'rate',
      header: 'Rate',
      align: 'right',
      cell: (row) => {
        const rate = row.expectedPaisa ? (row.collectionPaisa / row.expectedPaisa) * 100 : 0;
        return (
          <div className="flex items-center justify-end gap-2">
            <ProgressBar
              value={rate}
              tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
              className="w-16"
            />
            <span className="w-12 text-right text-sm font-medium text-slate-600">
              {percent(rate, 0)}
            </span>
          </div>
        );
      },
    },
  ];
}

function ClassSummaryCard({ row }: { row: MonthlyClassSummary }) {
  const rate = row.expectedPaisa ? (row.collectionPaisa / row.expectedPaisa) * 100 : 0;
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-ink">{row.className}</p>
          <p className="text-sm text-muted">
            {row.totalStudents} students · {row.studentsPaid} paid · {row.studentsPartial} partial ·{' '}
            {row.studentsNoPayment} no payment
          </p>
        </div>
        <span className="shrink-0 text-sm font-semibold text-slate-600">{percent(rate, 0)}</span>
      </div>
      <ProgressBar
        value={rate}
        tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
        className="mt-2"
      />
      <SummaryMetrics
        className="mt-2"
        items={[
          { label: 'Expected', value: <Money value={row.expectedPaisa} muted /> },
          { label: 'Collected', value: <Money value={row.collectionPaisa} />, tone: 'strong' },
          {
            label: 'Outstanding',
            value:
              row.outstandingPaisa > 0 ? <Money value={row.outstandingPaisa} tone="negative" /> : 'Clear',
            tone: row.outstandingPaisa > 0 ? 'negative' : 'positive',
          },
        ]}
      />
    </>
  );
}

function studentDetailColumns({
  expanded,
}: {
  expanded: Set<number>;
}): DataTableColumn<MonthlyRow>[] {
  return [
    {
      key: 'toggle',
      header: '',
      hideOnMobile: true,
      headerClassName: 'w-8',
      cell: (row) => (
        <span className="text-muted">
          {expanded.has(row.studentId) ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </span>
      ),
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
      key: 'monthExpected',
      header: 'Month expected',
      align: 'right',
      cell: (row) =>
        row.duesEligible ? (
          <Money value={row.monthExpectedPaisa} muted />
        ) : (
          <span className="text-sm text-muted">Not in dues cohort</span>
        ),
    },
    {
      key: 'monthPaid',
      header: 'Month paid',
      align: 'right',
      highlight: true,
      cell: (row) => (
        <span className="font-medium">
          <Money value={row.monthPaidPaisa} />
        </span>
      ),
    },
    {
      key: 'monthOverpaid',
      header: 'Overpaid',
      align: 'right',
      cell: (row) =>
        row.monthOverpaidPaisa > 0 ? (
          <Money value={row.monthOverpaidPaisa} tone="positive" />
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'monthOutstanding',
      header: 'Month outstanding',
      align: 'right',
      cell: (row) =>
        row.monthOutstandingPaisa > 0 ? (
          <span className="text-due">
            <Money value={row.monthOutstandingPaisa} />
          </span>
        ) : (
          <span className="text-emerald-700">—</span>
        ),
    },
    {
      key: 'overallOutstanding',
      header: 'Overall outstanding',
      align: 'right',
      cell: (row) => <Money value={row.outstandingPaisa} muted />,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];
}

function StudentDetailCard({ row, open }: { row: MonthlyRow; open: boolean }) {
  return (
    <>
      <div className="flex w-full items-start justify-between gap-2 text-left">
        <div className="min-w-0">
          <p className="font-medium text-ink">{row.studentName}</p>
          <p className="text-sm text-muted">
            {row.registrationNo} · {row.className}
          </p>
        </div>
        <span className="flex shrink-0 items-center gap-2">
          <StatusBadge status={row.status} />
          {open ? (
            <ChevronDown className="h-5 w-5 text-muted" />
          ) : (
            <ChevronRight className="h-5 w-5 text-muted" />
          )}
        </span>
      </div>
      <SummaryMetrics
        className="mt-2"
        items={[
          {
            label: 'Expected',
            value: row.duesEligible ? (
              <Money value={row.monthExpectedPaisa} muted />
            ) : (
              'Not in dues cohort'
            ),
          },
          { label: 'Paid', value: <Money value={row.monthPaidPaisa} />, tone: 'strong' },
          {
            label: 'Month due',
            value:
              row.monthOutstandingPaisa > 0 ? (
                <Money value={row.monthOutstandingPaisa} tone="negative" />
              ) : (
                'Clear'
              ),
            tone: row.monthOutstandingPaisa > 0 ? 'negative' : 'positive',
          },
        ]}
      />
      {row.monthOverpaidPaisa > 0 && (
        <p className="mt-1.5 flex items-center justify-between text-sm text-emerald-700">
          <span>Overpaid (included in paid)</span>
          <Money value={row.monthOverpaidPaisa} />
        </p>
      )}
      <p className="mt-1.5 flex items-center justify-between text-sm text-muted">
        <span>Overall outstanding</span>
        <Money value={row.outstandingPaisa} muted />
      </p>
    </>
  );
}

function CalculationPanel({ data }: { data: MonthlyReport }) {
  const { summary, month, from, to } = data;
  const monthName = monthLabel(month);
  const appliedToExpected = summary.totalCollectionPaisa - summary.totalOverpaidPaisa;
  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-2">
          <Calculator className="h-4 w-4 text-primary" />
          How amounts are calculated
        </span>
      }
      subtitle={`Live formulas using the figures on this screen for ${monthName}`}
    >
      <div className="grid gap-3 lg:grid-cols-2">
        <FormulaItem
          label="1 · Month expected (active transport students)"
          formula={
            <>
              Tuition {formatMoney(summary.tuitionExpectedPaisa)} + Transport{' '}
              {formatMoney(summary.transportExpectedPaisa)} + Other{' '}
              {formatMoney(summary.otherExpectedPaisa)} − Discount{' '}
              {formatMoney(summary.discountPaisa)} ={' '}
              <strong className="text-ink">
                {formatMoney(summary.totalExpectedPaisa)}
              </strong>
            </>
          }
          note={`Per student: Expected = Tuition + Transport + Other − Discount (never below ${formatMoney(0)}). Only active transport students in the dues cohort contribute to expected; inactive or out-of-cohort students show ${formatMoney(0)} expected.`}
        />
        <FormulaItem
          label="2 · Collected (selected month)"
          formula={
            <>
              All posted payments dated {formatDate(from)} to {formatDate(to)} ={' '}
              <strong className="text-ink">
                {formatMoney(summary.totalCollectionPaisa)}
              </strong>
            </>
          }
          note={`${formatMoney(appliedToExpected)} toward expected + ${formatMoney(summary.totalOverpaidPaisa)} overpaid = ${formatMoney(summary.totalCollectionPaisa)}. Payments from inactive students are still included, and any overpayment stays in the month it was paid.`}
        />
        <FormulaItem
          label="3 · Month unpaid"
          formula={
            <>
              Σ max(0, month expected − month paid) per student ={' '}
              <strong className="text-ink">
                {formatMoney(summary.monthOutstandingPaisa)}
              </strong>
            </>
          }
          note={`Unpaid balance for ${monthName} only, summed student by student. An earlier overpayment is not used to settle this month.`}
        />
        <FormulaItem
          label="4 · Overall outstanding (as of month end)"
          formula={
            <>
              Σ unpaid for every month up to {monthName} ={' '}
              <strong className="text-ink">
                {formatMoney(summary.totalOutstandingPaisa)}
              </strong>
            </>
          }
          note="Cumulative unpaid balance through the end of the selected month for active transport students. Each month is calculated separately per student, with no cross-month netting."
        />
        <FormulaItem
          label="5 · Collection rate"
          formula={
            <>
              Collected ÷ Expected × 100 = {formatMoney(summary.totalCollectionPaisa)} ÷{' '}
              {formatMoney(summary.totalExpectedPaisa)} × 100 ={' '}
              <strong className="text-ink">{percent(summary.collectionRate)}</strong>
            </>
          }
          note="Collected in the selected month divided by month expected dues, shown as a percentage."
        />
        <FormulaItem
          label="6 · Per-student calculation"
          formula={
            <>
              Month unpaid = max(0, Expected − Paid) · Overpaid = max(0, Paid − Expected)
            </>
          }
          note="Click any student row below to see these formulas with that student's actual tuition, transport, other charges, discount and payments."
        />
      </div>
    </Panel>
  );
}

function FormulaItem({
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

function StudentFormula({ row, month }: { row: MonthlyRow; month: string }) {
  if (!row.duesEligible) {
    return (
      <div className="rounded-xl border border-line bg-slate-50/70 p-3 text-sm">
        <p className="font-medium text-ink">
          Why expected is {formatMoney(0)} for this student
        </p>
        <p className="mt-1 leading-relaxed text-muted">
          This student is{' '}
          {row.studentStatus === 'active'
            ? 'outside the active transport dues cohort'
            : `marked ${row.studentStatus}`}
          , so expected dues and outstanding are {formatMoney(0)}. Their posted payments (
          {formatMoney(row.monthPaidPaisa)} in {monthLabel(month)}) are still included in
          Collected.
        </p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-line bg-slate-50/70 p-3 text-sm">
      <p className="font-medium text-ink">How this student's amounts are calculated</p>
      <div className="mt-1.5 space-y-1 leading-relaxed text-slate-700">
        <p>
          <span className="font-medium">Month expected:</span> Tuition{' '}
          {formatMoney(row.tuitionExpectedPaisa)} + Transport{' '}
          {formatMoney(row.transportExpectedPaisa)} + Other{' '}
          {formatMoney(row.otherExpectedPaisa)} − Discount {formatMoney(row.discountPaisa)} ={' '}
          <span className="font-semibold text-ink tabular-nums">
            {formatMoney(row.monthExpectedPaisa)}
          </span>
        </p>
        <p>
          <span className="font-medium">Month unpaid:</span> max(0,{' '}
          {formatMoney(row.monthExpectedPaisa)} expected − {formatMoney(row.monthPaidPaisa)} paid)
          ={' '}
          <span className="font-semibold text-ink tabular-nums">
            {formatMoney(row.monthOutstandingPaisa)}
          </span>
        </p>
        <p>
          <span className="font-medium">Overpaid:</span> max(0, {formatMoney(row.monthPaidPaisa)}{' '}
          paid − {formatMoney(row.monthExpectedPaisa)} expected) ={' '}
          <span className="font-semibold text-ink tabular-nums">
            {formatMoney(row.monthOverpaidPaisa)}
          </span>
        </p>
        <p>
          <span className="font-medium">Overall outstanding:</span> Σ unpaid for every month up to{' '}
          {monthLabel(month)} ={' '}
          <span className="font-semibold text-ink tabular-nums">
            {formatMoney(row.outstandingPaisa)}
          </span>
        </p>
      </div>
    </div>
  );
}
