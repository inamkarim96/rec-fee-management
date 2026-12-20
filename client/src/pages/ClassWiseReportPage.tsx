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
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                          <Users className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-slate-900">
                            <span className="break-words">{klass.className}</span>
                            {klass.active ? null : <Badge tone="slate" className="shrink-0">Inactive</Badge>}
                          </p>
                          <p className="break-words text-[11px] text-slate-400">
                            {klass.totalStudents} students · {klass.studentsPaid} paid ·{' '}
                            {klass.studentsWithOutstanding} with dues
                          </p>
                          <p className="break-words text-[11px] text-slate-400">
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
                          <DataTable
                            rows={klass.detail}
                            rowKey={(student) => student.studentId}
                            columns={classStudentColumns()}
                            renderCard={(student) => <ClassStudentCard student={student} />}
                            isExpanded={(student) => Boolean(student.payments?.length)}
                            renderExpanded={(student) =>
                              student.payments?.length ? (
                                <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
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
              empty={<p className="px-5 py-6 text-center text-sm text-slate-400">No students in this report.</p>}
              footer={
                <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                  <td className="td" colSpan={3}>
                    Total · {data.totals.totalStudents} students
                  </td>
                  <td className="td text-right">{formatMoney(data.totals.lifetimeExpectedPaisa ?? 0)}</td>
                  <td className="td text-right">{formatMoney(data.totals.lifetimePaidPaisa ?? 0)}</td>
                  <td className="td text-right">{formatMoney(data.totals.outstandingPaisa)}</td>
                  <td className="td text-right">{formatMoney(data.totals.collectionPaisa)}</td>
                </tr>
              }
              mobileSummary={
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold uppercase tracking-wide text-slate-500">
                      Total · {data.totals.totalStudents} students
                    </span>
                    <span className="font-semibold text-slate-900">
                      {formatMoney(data.totals.collectionPaisa)}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <p className="text-slate-400">Billed (all)</p>
                      <p className="font-medium text-slate-700">
                        {formatMoney(data.totals.lifetimeExpectedPaisa ?? 0)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Paid (all)</p>
                      <p className="font-medium text-slate-700">
                        {formatMoney(data.totals.lifetimePaidPaisa ?? 0)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-slate-400">Remaining</p>
                      <p className="font-medium text-slate-700">{formatMoney(data.totals.outstandingPaisa)}</p>
                    </div>
                  </div>
                </div>
              }
            />
          </Panel>

          {data.paymentGroups && (data.paymentGroups.byDay.length > 0 || data.paymentGroups.byMonth.length > 0) ? (
            <Panel
              title={groupBy === 'day' ? 'Collections by day' : 'Collections by month'}
              subtitle="Each payment is listed with the student's name in PDF and Excel exports."
              action={
                <div className="no-print inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => setGroupBy('day')}
                    className={`min-h-10 rounded-md px-3 text-xs font-medium transition ${
                      groupBy === 'day'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Day-wise
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupBy('month')}
                    className={`min-h-10 rounded-md px-3 text-xs font-medium transition ${
                      groupBy === 'month'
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
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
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

function classStudentColumns(): DataTableColumn<ClassStudent>[] {
  return [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (student) => (
        <>
          <p className="font-medium text-slate-900">{student.studentName}</p>
          <p className="text-[11px] text-slate-400">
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
      cell: (student) => (
        <Link to={`/students/${student.studentId}`} className="link text-xs">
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
      cell: (payment) => <span className="font-mono text-[11px] text-slate-600">{payment.receiptNo ?? '—'}</span>,
    },
    {
      key: 'transactionNo',
      header: 'Transaction No.',
      cell: (payment) => <span className="font-mono text-[11px] text-slate-500">{payment.transactionNo}</span>,
    },
    { key: 'method', header: 'Method', cell: (payment) => payment.methodLabel },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      cell: (payment) => (
        <span className="font-medium text-slate-900">
          <Money value={payment.amountPaisa} />
        </span>
      ),
    },
    {
      key: 'remarks',
      header: 'Remarks',
      cell: (payment) => <span className="text-slate-500">{payment.remarks ?? '—'}</span>,
    },
  ];
}

function ClassStudentCard({ student }: { student: ClassStudent }) {
  return (
    <>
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
      {student.payments?.length ? null : (
        <p className="mt-2 text-[11px] text-slate-400">No payments in this range.</p>
      )}
      <Link
        to={`/students/${student.studentId}`}
        className="-ml-1 mt-1 inline-flex min-h-10 items-center gap-1 px-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
      >
        View student <ChevronRight className="h-3.5 w-3.5" />
      </Link>
    </>
  );
}

function ClassPaymentCard({ payment }: { payment: ClassPayment }) {
  return (
    <div className="flex items-start justify-between gap-2 text-[11px]">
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
  );
}

function studentDetailColumns(): DataTableColumn<StudentDetailRow>[] {
  return [
    {
      key: 'class',
      header: 'Class',
      cell: (row) => <span className="text-slate-500">{row.className}</span>,
    },
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (row) => <span className="font-medium text-slate-900">{row.studentName}</span>,
    },
    {
      key: 'registrationNo',
      header: 'Reg. No.',
      cell: (row) => <span className="text-slate-500">{row.registrationNo}</span>,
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
        <span className={`font-medium ${row.outstandingPaisa > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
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
      cell: (payment) => <span className="font-medium text-slate-900">{payment.studentName}</span>,
    },
    {
      key: 'registrationNo',
      header: 'Reg. No.',
      cell: (payment) => <span className="text-slate-500">{payment.registrationNo}</span>,
    },
    {
      key: 'class',
      header: 'Class',
      cell: (payment) => <span className="text-slate-500">{payment.className}</span>,
    },
    {
      key: 'receiptNo',
      header: 'Receipt No.',
      cell: (payment) => <span className="font-mono text-xs text-slate-500">{payment.receiptNo ?? '—'}</span>,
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
        <span className="font-medium text-slate-900">
          <Money value={payment.amountPaisa} />
        </span>
      ),
    },
  ];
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
