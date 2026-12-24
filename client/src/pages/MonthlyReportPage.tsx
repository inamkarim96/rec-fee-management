import { useState } from 'react';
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

      <div className="no-print card mb-5 p-3">
        <div className="grid min-w-0 gap-2.5 sm:grid-cols-2 xl:grid-cols-[160px_150px_160px_minmax(0,1fr)]">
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
          {(data.reconciliation?.dayWiseDifferencePaisa !== 0 ||
            data.reconciliation?.classWiseDifferencePaisa !== 0) && data.reconciliation && (
            <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Collection totals differ. Day-wise difference <Money value={data.reconciliation.dayWiseDifferencePaisa} /> ·
              {' '}Class-wise difference <Money value={data.reconciliation.classWiseDifferencePaisa} />
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Collected"
              value={<Money value={data.summary.totalCollectionPaisa} />}
              sub={`${formatMoney(data.summary.totalCollectionPaisa - data.summary.totalOverpaidPaisa)} + ${formatMoney(data.summary.totalOverpaidPaisa)} overpaid`}
              icon={Wallet}
              tone="emerald"
            />
            <StatCard
              label="Expected"
              value={<Money value={data.summary.totalExpectedPaisa} />}
              sub={`${data.summary.activeStudents} dues students`}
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
            <DataTable
              rows={data.classSummary}
              rowKey={(row) => row.classId}
              columns={classSummaryColumns()}
              renderCard={(row) => <ClassSummaryCard row={row} />}
              footer={
                <tr className="border-t border-slate-200 bg-slate-50/80 font-medium">
                  <td className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Total</td>
                  <td className="hidden px-4 py-3 text-right text-sm lg:table-cell">{data.summary.totalStudents}</td>
                  <td className="hidden px-4 py-3 text-right text-sm text-emerald-600 lg:table-cell">
                    {data.summary.studentsPaid}
                  </td>
                  <td className="hidden px-4 py-3 text-right text-sm text-amber-600 lg:table-cell">
                    {data.summary.studentsPartial}
                  </td>
                  <td className="hidden px-4 py-3 text-right text-sm text-rose-600 lg:table-cell">
                    {data.summary.studentsNoPayment}
                  </td>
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
              }
              mobileSummary={
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-semibold uppercase tracking-wide text-slate-500">
                    Total · {data.summary.totalStudents} students
                  </span>
                  <Money value={data.summary.totalCollectionPaisa} className="text-sm font-semibold" />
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
              renderCard={(row) => <StudentDetailCard row={row} open={expanded.has(row.studentId)} />}
              onRowClick={(row) => toggle(row.studentId)}
              isExpanded={(row) => expanded.has(row.studentId)}
              renderExpanded={(row) =>
                row.paymentDates.length === 0 ? (
                  <p className="text-xs text-slate-400">No payments recorded this month.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {row.paymentDates.map((payment) => (
                      <span
                        key={`${payment.transactionNo}-${payment.date}`}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-sm"
                      >
                        <span className="font-medium text-slate-700">{formatMoney(payment.amountPaisa)}</span>
                        <span className="text-slate-400">{formatDate(payment.date)}</span>
                        <Badge tone="slate">{payment.methodLabel}</Badge>
                        <span className="font-mono text-[10px] text-slate-400">
                          {payment.receiptNo ?? payment.transactionNo}
                        </span>
                      </span>
                    ))}
                  </div>
                )
              }
              empty={
                <EmptyState
                  icon={CalendarRange}
                  title="No students match these filters"
                  description="Try a different class or clear the search."
                />
              }
            />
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

function classSummaryColumns(): DataTableColumn<MonthlyClassSummary>[] {
  return [
    {
      key: 'class',
      header: 'Class',
      primary: true,
      cell: (row) => <span className="font-medium text-slate-900">{row.className}</span>,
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
      cell: (row) => <span className="text-emerald-600">{row.studentsPaid}</span>,
    },
    {
      key: 'partial',
      header: 'Partial',
      align: 'right',
      showFrom: 'lg',
      cell: (row) => <span className="text-amber-600">{row.studentsPartial}</span>,
    },
    {
      key: 'noPayment',
      header: 'No payment',
      align: 'right',
      showFrom: 'lg',
      cell: (row) => <span className="text-rose-600">{row.studentsNoPayment}</span>,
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
          <span className="text-rose-600">
            <Money value={row.outstandingPaisa} tone="negative" />
          </span>
        ) : (
          <span className="text-emerald-600">Clear</span>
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
            <span className="w-10 text-right text-xs font-medium text-slate-600">{percent(rate, 0)}</span>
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
          <p className="font-medium text-slate-900">{row.className}</p>
          <p className="text-[11px] text-slate-500">
            {row.totalStudents} students · {row.studentsPaid} paid · {row.studentsPartial} partial ·{' '}
            {row.studentsNoPayment} no payment
          </p>
        </div>
        <span className="shrink-0 text-xs font-semibold text-slate-600">{percent(rate, 0)}</span>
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
        <span className="text-slate-400">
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
          <p className="font-medium text-slate-900">{row.studentName}</p>
          <p className="text-[11px] text-slate-400">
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
      cell: (row) => row.duesEligible
        ? <Money value={row.monthExpectedPaisa} muted />
        : <span className="text-xs text-slate-400">Outside transport dues</span>,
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
      cell: (row) => row.monthOverpaidPaisa > 0 ? (
        <Money value={row.monthOverpaidPaisa} tone="positive" />
      ) : <span className="text-slate-400">—</span>,
    },
    {
      key: 'monthOutstanding',
      header: 'Month outstanding',
      align: 'right',
      cell: (row) =>
        row.monthOutstandingPaisa > 0 ? (
          <span className="text-rose-600">
            <Money value={row.monthOutstandingPaisa} />
          </span>
        ) : (
          <span className="text-emerald-600">—</span>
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
      </div>
      <SummaryMetrics
        className="mt-2"
        items={[
          { label: 'Expected', value: <Money value={row.monthExpectedPaisa} muted /> },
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
        <p className="mt-1.5 flex items-center justify-between text-xs text-emerald-700">
          <span>Overpaid (included in paid)</span>
          <Money value={row.monthOverpaidPaisa} />
        </p>
      )}
      <p className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
        <span>Overall outstanding</span>
        <Money value={row.outstandingPaisa} muted />
      </p>
    </>
  );
}
