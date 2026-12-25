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
  SummaryMetrics,
} from '../components/ui';
import ExportButtons from '../components/ExportButtons';
import ReportTabs from '../components/ReportTabs';
import { DataTable, type DataTableColumn } from '../components/DataTable';

type ClassStudent = ClassWiseReport['classes'][number]['detail'][number];
type ClassPayment = NonNullable<ClassStudent['payments']>[number];
type PaymentGroupRow = NonNullable<ClassWiseReport['paymentGroups']>['byDay'][number]['rows'][number];

interface StudentDetailRow {
  key: string;
  className: string;
  studentId: number;
  studentName: string;
  registrationNo: string;
  lifetimeExpectedPaisa?: number;
  lifetimePaidPaisa?: number;
  outstandingPaisa: number;
  paidPaisa: number;
}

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

  const studentDetailRows: StudentDetailRow[] = data
    ? data.classes.flatMap((klass) =>
        klass.detail.map((student) => ({
          key: `${klass.classId}-${student.studentId}`,
          className: klass.className,
          studentId: student.studentId,
          studentName: student.studentName,
          registrationNo: student.registrationNo,
          lifetimeExpectedPaisa: student.lifetimeExpectedPaisa,
          lifetimePaidPaisa: student.lifetimePaidPaisa,
          outstandingPaisa: student.outstandingPaisa,
          paidPaisa: student.paidPaisa,
        })),
      )
    : [];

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

      <ReportTabs />

      <div className="no-print card mb-5 p-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="From date" className="min-w-0" htmlFor="classwise-from">
            <Input
              id="classwise-from"
              type="date"
              value={from}
              max={to}
              onChange={(event) => setFrom(event.target.value)}
              aria-label="From date"
            />
          </Field>
          <Field label="To date" className="min-w-0" htmlFor="classwise-to">
            <Input
              id="classwise-to"
              type="date"
              value={to}
              min={from}
              onChange={(event) => setTo(event.target.value)}
              aria-label="To date"
            />
          </Field>
          <Field label="Academic session" className="min-w-0" htmlFor="classwise-session">
            <Select
              id="classwise-session"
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
          <Field label="Class" className="min-w-0" htmlFor="classwise-class">
            <Select
              id="classwise-class"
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
        </div>
      </div>

      {loading && !data ? (
        <PageLoader label="Building class-wise report…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : data ? (
        <div className="print-area space-y-5">
          <div className="grid gap-3 min-[380px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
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
              value={
                <Money
                  value={data.totals.outstandingPaisa}
                  tone={data.totals.outstandingPaisa > 0 ? 'negative' : 'positive'}
                />
              }
              sub={`${data.totals.studentsWithOutstanding} students with dues`}
              icon={TrendingUp}
              tone={data.totals.outstandingPaisa > 0 ? 'due' : 'emerald'}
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

          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <span className="chip">
              <Users className="h-4 w-4" /> {data.filters.className}
            </span>
            <span className="chip">
              <BarChart3 className="h-4 w-4" /> {formatDate(data.from)} → {formatDate(data.to)}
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
                      aria-expanded={isOpen}
                      className="flex w-full flex-col gap-4 px-4 py-4 text-left transition hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                          <Users className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink">
                            <span className="break-words">{klass.className}</span>
                            {klass.active ? null : (
                              <Badge tone="slate" className="shrink-0">
                                Inactive
                              </Badge>
                            )}
                          </p>
                          <p className="break-words text-sm text-muted">
                            {klass.totalStudents} students · {klass.studentsPaid} paid ·{' '}
                            {klass.studentsWithOutstanding} with dues
                          </p>
                          <p className="break-words text-sm text-muted">
                            Billed {formatMoney(klass.lifetimeExpectedPaisa ?? 0)} · Paid{' '}
                            {formatMoney(klass.lifetimePaidPaisa ?? 0)}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
                        <div className="min-w-0 sm:text-right">
                          <p className="text-sm text-muted">Expected (range)</p>
                          <p className="text-base font-semibold text-ink">
                            {formatMoney(klass.expectedPaisa)}
                          </p>
                        </div>
                        <div className="min-w-0 sm:text-right">
                          <p className="text-sm text-muted">Collected (range)</p>
                          <p className="text-base font-semibold text-emerald-700">
                            {formatMoney(klass.collectionPaisa)}
                          </p>
                        </div>
                        <div className="min-w-0 sm:text-right">
                          <p className="text-sm text-muted">Remaining (all)</p>
                          <p
                            className={`text-base font-semibold ${
                              klass.outstandingPaisa > 0 ? 'text-due' : 'text-emerald-700'
                            }`}
                          >
                            {formatMoney(klass.outstandingPaisa)}
                          </p>
                        </div>
                        <div className="flex min-w-0 items-center gap-2 sm:w-32">
                          <ProgressBar
                            value={rate}
                            tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'}
                            className="flex-1"
                          />
                          <span className="w-12 text-right text-sm font-medium text-slate-600">
                            {percent(rate, 0)}
                          </span>
                        </div>
                        <span className="hidden text-slate-500 sm:inline-flex">
                          {isOpen ? (
                            <ChevronDown className="h-5 w-5" />
                          ) : (
                            <ChevronRight className="h-5 w-5" />
                          )}
                        </span>
                      </div>
                    </button>

                    {isOpen ? (
                      <div className="border-t border-line">
                        {klass.detail.length === 0 ? (
                          <p className="px-4 py-6 text-center text-sm text-muted">
                            No students in this class.
                          </p>
                        ) : (
                          <DataTable
                            rows={klass.detail}
                            rowKey={(student) => student.studentId}
                            columns={classStudentColumns()}
                            renderCard={(student) => <ClassStudentCard student={student} />}
                            isExpanded={(student) => Boolean(student.payments?.length)}
                            renderExpanded={(student) =>
                              student.payments?.length ? (
                                <div className="overflow-hidden rounded-xl border border-line bg-white">
                                  <DataTable
                                    rows={student.payments}
                                    rowKey={(payment) => payment.id}
                                    columns={classPaymentColumns()}
                                    renderCard={(payment) => <ClassPaymentCard payment={payment} />}
                                  />
                                </div>
                              ) : null
                            }
                          />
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
            <DataTable
              rows={studentDetailRows}
              rowKey={(row) => row.key}
              columns={studentDetailColumns()}
              empty={<p className="px-5 py-6 text-center text-sm text-muted">No students in this report.</p>}
              footer={
                <tr className="border-t border-line bg-slate-50 text-sm font-semibold text-ink">
                  <td className="td" colSpan={3}>
                    Total · {data.totals.totalStudents} students
                  </td>
                  <td className="td text-right">{formatMoney(data.totals.lifetimeExpectedPaisa ?? 0)}</td>
                  <td className="td text-right">{formatMoney(data.totals.lifetimePaidPaisa ?? 0)}</td>
                  <td className="td text-right text-due">{formatMoney(data.totals.outstandingPaisa)}</td>
                  <td className="td text-right">{formatMoney(data.totals.collectionPaisa)}</td>
                </tr>
              }
              mobileSummary={
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold text-muted">
                      Total · {data.totals.totalStudents} students
                    </span>
                    <span className="font-semibold text-ink">
                      {formatMoney(data.totals.collectionPaisa)}
                    </span>
                  </div>
                  <SummaryMetrics
                    items={[
                      { label: 'Billed (all)', value: formatMoney(data.totals.lifetimeExpectedPaisa ?? 0) },
                      { label: 'Paid (all)', value: formatMoney(data.totals.lifetimePaidPaisa ?? 0) },
                      { label: 'Remaining', value: formatMoney(data.totals.outstandingPaisa) },
                    ]}
                  />
                </div>
              }
            />
          </Panel>

          {data.paymentGroups && (data.paymentGroups.byDay.length > 0 || data.paymentGroups.byMonth.length > 0) ? (
            <Panel
              title={groupBy === 'day' ? 'Collections by day' : 'Collections by month'}
              subtitle="Each payment is listed with the student's name in PDF and Excel exports."
              action={
                <div className="no-print inline-flex rounded-xl border border-line bg-slate-50 p-1">
                  <button
                    type="button"
                    onClick={() => setGroupBy('day')}
                    className={`min-h-12 rounded-lg px-3.5 text-sm font-medium transition ${
                      groupBy === 'day'
                        ? 'bg-white text-ink shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    Day-wise
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupBy('month')}
                    className={`min-h-12 rounded-lg px-3.5 text-sm font-medium transition ${
                      groupBy === 'month'
                        ? 'bg-white text-ink shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    Month-wise
                  </button>
                </div>
              }
              noPadding
            >
              <div className="divide-y divide-line">
                {(groupBy === 'day' ? data.paymentGroups.byDay : data.paymentGroups.byMonth).map((group) => (
                  <div key={group.key}>
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-3 text-sm">
                      <span className="font-semibold text-ink">{group.label}</span>
                      <span className="text-muted">
                        {group.students} students · {group.transactions} transactions ·{' '}
                        <span className="font-semibold text-ink">{formatMoney(group.amountPaisa)}</span>
                      </span>
                    </div>
                    <DataTable
                      rows={group.rows}
                      rowKey={(payment) => `${group.key}-${payment.id}`}
                      columns={paymentGroupColumns()}
                    />
                  </div>
                ))}
              </div>
            </Panel>
          ) : null}

          <Panel title="Report totals" subtitle={`${formatDate(data.from)} to ${formatDate(data.to)}`}>
            <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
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
                tone={data.totals.outstandingPaisa > 0 ? 'due' : 'emerald'}
              />
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}

function classStudentColumns(): DataTableColumn<ClassStudent>[] {
  return [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (student) => (
        <>
          <p className="font-medium text-ink">{student.studentName}</p>
          <p className="text-sm text-muted">
            {student.registrationNo} · s/o {student.fatherName}
          </p>
        </>
      ),
    },
    {
      key: 'billed',
      header: 'Billed (all time)',
      align: 'right',
      cell: (student) => <Money value={student.lifetimeExpectedPaisa ?? student.expectedPaisa} muted />,
    },
    {
      key: 'paidAll',
      header: 'Paid (all time)',
      align: 'right',
      highlight: true,
      cell: (student) => (
        <span className="font-medium">
          <Money value={student.lifetimePaidPaisa ?? student.paidPaisa} />
        </span>
      ),
    },
    {
      key: 'remaining',
      header: 'Remaining',
      align: 'right',
      cell: (student) => (
        <Money
          value={student.outstandingPaisa}
          tone={student.outstandingPaisa > 0 ? 'negative' : 'positive'}
        />
      ),
    },
    {
      key: 'paidInRange',
      header: 'Paid in range',
      align: 'right',
      cell: (student) => <Money value={student.paidPaisa} />,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (student) => <StatusBadge status={student.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      srOnlyHeader: true,
      sticky: true,
      cell: (student) => (
        <Link to={`/students/${student.studentId}`} className="link inline-flex min-h-12 items-center text-sm">
          View
        </Link>
      ),
    },
  ];
}

function classPaymentColumns(): DataTableColumn<ClassPayment>[] {
  return [
    { key: 'date', header: 'Date', cell: (payment) => formatDate(payment.paymentDate) },
    {
      key: 'receiptNo',
      header: 'Receipt No.',
      cell: (payment) => (
        <span className="font-mono text-sm text-slate-600">{payment.receiptNo ?? '—'}</span>
      ),
    },
    {
      key: 'transactionNo',
      header: 'Transaction No.',
      cell: (payment) => (
        <span className="font-mono text-sm text-muted">{payment.transactionNo}</span>
      ),
    },
    { key: 'method', header: 'Method', cell: (payment) => payment.methodLabel },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      cell: (payment) => (
        <span className="font-medium text-ink">
          <Money value={payment.amountPaisa} />
        </span>
      ),
    },
    {
      key: 'remarks',
      header: 'Remarks',
      cell: (payment) => <span className="text-muted">{payment.remarks ?? '—'}</span>,
    },
  ];
}

function ClassStudentCard({ student }: { student: ClassStudent }) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-medium text-ink">{student.studentName}</p>
          <p className="text-sm text-muted">
            {student.registrationNo} · s/o {student.fatherName}
          </p>
        </div>
        <StatusBadge status={student.status} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <div>
          <p className="text-muted">Billed (all time)</p>
          <p className="font-medium text-slate-700">
            <Money value={student.lifetimeExpectedPaisa ?? student.expectedPaisa} muted />
          </p>
        </div>
        <div>
          <p className="text-muted">Paid (all time)</p>
          <p className="font-medium text-ink">
            <Money value={student.lifetimePaidPaisa ?? student.paidPaisa} />
          </p>
        </div>
        <div>
          <p className="text-muted">Remaining</p>
          <p className="font-medium">
            <Money
              value={student.outstandingPaisa}
              tone={student.outstandingPaisa > 0 ? 'negative' : 'positive'}
            />
          </p>
        </div>
        <div>
          <p className="text-muted">Paid in range</p>
          <p className="font-medium text-ink">
            <Money value={student.paidPaisa} />
          </p>
        </div>
      </div>
      {student.payments?.length ? null : (
        <p className="mt-2 text-sm text-muted">No payments in this range.</p>
      )}
      <Link
        to={`/students/${student.studentId}`}
        className="link -ml-1 mt-1 inline-flex min-h-12 items-center gap-1 px-1 text-sm font-semibold"
      >
        View student <ChevronRight className="h-4 w-4" />
      </Link>
    </>
  );
}

function ClassPaymentCard({ payment }: { payment: ClassPayment }) {
  return (
    <div className="flex items-start justify-between gap-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium text-ink">
          {formatDate(payment.paymentDate)} · {payment.methodLabel}
        </p>
        <p className="break-words text-muted">
          {payment.receiptNo ?? 'No receipt'} · {payment.transactionNo}
          {payment.remarks ? ` · ${payment.remarks}` : ''}
        </p>
      </div>
      <Money value={payment.amountPaisa} className="shrink-0 font-semibold text-ink" />
    </div>
  );
}

function studentDetailColumns(): DataTableColumn<StudentDetailRow>[] {
  return [
    {
      key: 'class',
      header: 'Class',
      cell: (row) => <span className="text-muted">{row.className}</span>,
    },
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (row) => <span className="font-medium text-ink">{row.studentName}</span>,
    },
    {
      key: 'registrationNo',
      header: 'Reg. No.',
      cell: (row) => <span className="text-muted">{row.registrationNo}</span>,
    },
    {
      key: 'billed',
      header: 'Billed (all)',
      align: 'right',
      cell: (row) => formatMoney(row.lifetimeExpectedPaisa ?? 0),
    },
    {
      key: 'paidAll',
      header: 'Paid (all)',
      align: 'right',
      cell: (row) => formatMoney(row.lifetimePaidPaisa ?? 0),
    },
    {
      key: 'remaining',
      header: 'Remaining',
      align: 'right',
      cell: (row) => (
        <span className={`font-medium ${row.outstandingPaisa > 0 ? 'text-due' : 'text-emerald-700'}`}>
          {formatMoney(row.outstandingPaisa)}
        </span>
      ),
    },
    {
      key: 'paidRange',
      header: 'Paid (range)',
      align: 'right',
      highlight: true,
      cell: (row) => formatMoney(row.paidPaisa),
    },
  ];
}

function paymentGroupColumns(): DataTableColumn<PaymentGroupRow>[] {
  return [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (payment) => <span className="font-medium text-ink">{payment.studentName}</span>,
    },
    {
      key: 'registrationNo',
      header: 'Reg. No.',
      cell: (payment) => <span className="text-muted">{payment.registrationNo}</span>,
    },
    {
      key: 'class',
      header: 'Class',
      cell: (payment) => <span className="text-muted">{payment.className}</span>,
    },
    {
      key: 'receiptNo',
      header: 'Receipt No.',
      cell: (payment) => (
        <span className="font-mono text-sm text-muted">{payment.receiptNo ?? '—'}</span>
      ),
    },
    {
      key: 'method',
      header: 'Method',
      cell: (payment) => <span className="text-slate-600">{payment.methodLabel}</span>,
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      highlight: true,
      cell: (payment) => (
        <span className="font-medium text-ink">
          <Money value={payment.amountPaisa} />
        </span>
      ),
    },
  ];
}

function Total({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'due' | 'emerald';
}) {
  return (
    <div className="min-w-0">
      <p className="text-sm font-medium text-muted">{label}</p>
      <p
        className={
          tone === 'due'
            ? 'mt-0.5 text-base font-semibold text-due'
            : tone === 'emerald'
              ? 'mt-0.5 text-base font-semibold text-emerald-700'
              : 'mt-0.5 text-base font-semibold text-ink'
        }
      >
        {value}
      </p>
    </div>
  );
}
