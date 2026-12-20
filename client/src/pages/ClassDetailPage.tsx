import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronRight,
  GraduationCap,
  TrendingUp,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import { qs, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatMoney, formatMoneyShort, monthLabel, percent } from '../lib/format';
import type { ClassDetail, ClassDetailStudent, ClassWisePaymentRow } from '../lib/types';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  Money,
  PageHeader,
  PageLoader,
  Panel,
  ProgressBar,
  StatCard,
  StatusBadge,
} from '../components/ui';

function classStudentColumns(): DataTableColumn<ClassDetailStudent>[] {
  return [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (student) => (
        <>
          <p className="font-medium text-slate-900">{student.name}</p>
          <p className="text-[11px] text-slate-400">
            {student.registrationNo} · s/o {student.fatherName}
          </p>
        </>
      ),
    },
    {
      key: 'monthExpected',
      header: 'Month expected',
      align: 'right',
      cell: (student) => <Money value={student.monthExpectedPaisa} muted />,
    },
    {
      key: 'monthPaid',
      header: 'Month paid',
      align: 'right',
      highlight: true,
      cell: (student) => <Money value={student.monthPaidPaisa} />,
    },
    {
      key: 'expected',
      header: 'Billed (lifetime)',
      align: 'right',
      cell: (student) => <Money value={student.expectedPaisa} muted />,
    },
    {
      key: 'paid',
      header: 'Paid (lifetime)',
      align: 'right',
      cell: (student) => <Money value={student.paidPaisa} muted />,
    },
    {
      key: 'outstanding',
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
      key: 'status',
      header: 'Status',
      cell: (student) => <StatusBadge status={student.paymentStatus} />,
    },
    {
      key: 'open',
      header: '',
      align: 'right',
      cell: () => <ChevronRight className="ml-auto h-4 w-4 text-slate-300" />,
    },
  ];
}

function ClassStudentCard({
  student,
  onOpen,
}: {
  student: ClassDetailStudent;
  onOpen: (student: ClassDetailStudent) => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(student);
        }
      }}
      className="block w-full text-left"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-medium text-slate-900">{student.name}</p>
          <p className="break-words text-[11px] text-slate-400">
            {student.registrationNo} · s/o {student.fatherName}
          </p>
        </div>
        <StatusBadge status={student.paymentStatus} />
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
        <div>
          <p className="text-slate-400">Expected</p>
          <p className="font-medium text-slate-700">
            <Money value={student.monthExpectedPaisa} muted />
          </p>
        </div>
        <div>
          <p className="text-slate-400">Paid</p>
          <p className="font-medium text-slate-900">
            <Money value={student.monthPaidPaisa} />
          </p>
        </div>
        <div className="text-right">
          <p className="text-slate-400">Remaining</p>
          <p className="font-medium">
            <Money
              value={student.outstandingPaisa}
              tone={student.outstandingPaisa > 0 ? 'negative' : 'positive'}
            />
          </p>
        </div>
      </div>
    </div>
  );
}

function classPaymentColumns(): DataTableColumn<ClassWisePaymentRow>[] {
  return [
    {
      key: 'date',
      header: 'Date',
      cell: (payment) => formatDate(payment.paymentDate),
    },
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (payment) => (
        <>
          <p className="font-medium text-slate-900">{payment.studentName}</p>
          <p className="text-[11px] text-slate-400">{payment.registrationNo}</p>
        </>
      ),
    },
    {
      key: 'receipt',
      header: 'Receipt No.',
      cell: (payment) =>
        payment.receiptNo ? (
          <Link
            to={`/receipts?search=${encodeURIComponent(payment.receiptNo)}`}
            className="link font-mono text-xs"
          >
            {payment.receiptNo}
          </Link>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
    {
      key: 'transaction',
      header: 'Transaction No.',
      className: 'font-mono text-xs text-slate-500',
      cell: (payment) => payment.transactionNo,
    },
    {
      key: 'method',
      header: 'Method',
      cell: (payment) => payment.methodLabel,
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      highlight: true,
      className: 'font-medium',
      cell: (payment) => <Money value={payment.amountPaisa} />,
    },
    {
      key: 'remarks',
      header: 'Remarks',
      className: 'text-xs text-slate-500',
      cell: (payment) => payment.remarks ?? '—',
    },
  ];
}

function ClassPaymentCard({ payment }: { payment: ClassWisePaymentRow }) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-slate-900">{payment.studentName}</p>
          <p className="text-[11px] text-slate-400">{payment.registrationNo}</p>
        </div>
        <Money value={payment.amountPaisa} className="shrink-0 text-sm font-semibold" />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
        <span>{formatDate(payment.paymentDate)}</span>
        <span className="text-slate-300">·</span>
        <span>{payment.methodLabel}</span>
        {payment.receiptNo ? (
          <>
            <span className="text-slate-300">·</span>
            <Link
              to={`/receipts?search=${encodeURIComponent(payment.receiptNo)}`}
              className="link font-mono text-xs"
            >
              {payment.receiptNo}
            </Link>
          </>
        ) : null}
        <span className="text-slate-300">·</span>
        <span className="font-mono">{payment.transactionNo}</span>
      </div>
      {payment.remarks ? (
        <p className="mt-1 text-[11px] text-slate-400">{payment.remarks}</p>
      ) : null}
    </>
  );
}

export default function ClassDetailPage() {
  const { id } = useParams();
  const classId = Number(id);
  const navigate = useNavigate();
  const { has, bootstrap } = useAuth();
  const [month, setMonth] = useState(bootstrap?.currentPeriod ?? '');
  const { data, loading, error, refetch } = useApi<ClassDetail>(
    Number.isFinite(classId) ? `/classes/${classId}${qs({ month })}` : null,
  );

  if (loading && !data) return <PageLoader label="Loading class…" />;
  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const card = data.card;
  const rate = card?.monthExpectedPaisa
    ? ((card.monthCollectionPaisa ?? 0) / card.monthExpectedPaisa) * 100
    : 0;
  const monthPayments = data.monthPayments ?? [];
  const monthPaidTotal = monthPayments.reduce((sum, payment) => sum + payment.amountPaisa, 0);

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => navigate('/classes')}
        className="no-print -ml-1 inline-flex min-h-10 items-center gap-1.5 px-1 text-xs font-medium text-slate-500 transition hover:text-slate-800"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to classes
      </button>

      <PageHeader
        eyebrow="Class detail"
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {data.class.name}
            {data.class.active ? null : <Badge tone="slate">Inactive</Badge>}
          </span>
        }
        subtitle={`${data.students.length} students · ${monthLabel(data.month)} contribution performance`}
        actions={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <Input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="col-span-2 w-full sm:col-auto sm:w-[160px]"
              aria-label="Class month"
            />
            {has('payments.create') ? (
              <Link to={`/collect?classId=${classId}`} className="col-span-2 min-w-0 sm:col-auto">
                <Button variant="primary" icon={<Wallet className="h-4 w-4" />} className="w-full sm:w-auto">
                  Collect contributions
                </Button>
              </Link>
            ) : null}
            {has('reports.view') ? (
              <Link to={`/reports/class-wise?classId=${classId}`} className="col-span-2 min-w-0 sm:col-auto">
                <Button variant="secondary" className="w-full sm:w-auto">Class report</Button>
              </Link>
            ) : null}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active students" value={card?.totalStudents ?? data.students.length} sub={`${data.students.filter((s) => s.status === 'active').length} active now`} icon={Users} tone="sky" />
        <StatCard label="Month expected" value={<Money value={card?.monthExpectedPaisa ?? 0} />} sub={monthLabel(data.month)} icon={GraduationCap} tone="indigo" />
        <StatCard label="Month collected" value={<Money value={card?.monthCollectionPaisa ?? 0} />} sub={`${card?.monthTransactions ?? 0} transactions`} icon={TrendingUp} tone="emerald" />
        <StatCard label="Outstanding" value={<Money value={card?.outstandingPaisa ?? 0} tone={(card?.outstandingPaisa ?? 0) > 0 ? 'negative' : 'positive'} />} sub="Lifetime balance" icon={Wallet} tone={(card?.outstandingPaisa ?? 0) > 0 ? 'rose' : 'emerald'} />
      </div>

      <Panel title="Month progress" subtitle={`${monthLabel(data.month)} collection against expected contributions`}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-8">
          <div className="flex-1">
            <div className="flex items-end justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Collection rate</p>
              <p className="text-lg font-semibold text-slate-900">{percent(rate)}</p>
            </div>
            <ProgressBar value={rate} tone={rate >= 100 ? 'emerald' : rate >= 50 ? 'indigo' : 'amber'} className="mt-2 h-2.5" />
            <p className="mt-2 text-xs text-slate-500">
              {formatMoney(card?.monthCollectionPaisa ?? 0)} collected of {formatMoney(card?.monthExpectedPaisa ?? 0)} expected
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center sm:w-[340px] sm:gap-3">
            <div className="rounded-xl bg-emerald-50 p-2.5 sm:p-3">
              <p className="text-base font-semibold text-emerald-700 sm:text-lg">{card?.studentsPaid ?? 0}</p>
              <p className="text-[10px] font-medium uppercase tracking-wide text-emerald-600">Paid</p>
            </div>
            <div className="rounded-xl bg-amber-50 p-2.5 sm:p-3">
              <p className="text-base font-semibold text-amber-700 sm:text-lg">{card?.studentsPartial ?? 0}</p>
              <p className="text-[10px] font-medium uppercase tracking-wide text-amber-600">Partial</p>
            </div>
            <div className="rounded-xl bg-rose-50 p-2.5 sm:p-3">
              <p className="text-base font-semibold text-rose-700 sm:text-lg">{card?.studentsPending ?? 0}</p>
              <p className="text-[10px] font-medium uppercase tracking-wide text-rose-600">Pending</p>
            </div>
          </div>
        </div>
      </Panel>

      <Panel
        title="Students"
        subtitle="Contribution position for each student in this class"
        noPadding
        action={
          <Link to={`/students?classId=${classId}`} className="link -my-1 inline-flex min-h-10 items-center gap-1 px-1 text-xs">
            Student list <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        }
      >
        {data.students.length === 0 ? (
          <EmptyState icon={UserRound} title="No students in this class" description="Add students and they will appear here." />
        ) : (
          <DataTable
            rows={data.students}
            rowKey={(student) => student.id}
            columns={classStudentColumns()}
            renderCard={(student) => (
              <ClassStudentCard
                student={student}
                onOpen={(item) => navigate(`/students/${item.id}`)}
              />
            )}
            onRowClick={(student) => navigate(`/students/${student.id}`)}
          />
        )}
      </Panel>

      <Panel
        title={`Payments — ${monthLabel(data.month)}`}
        subtitle={`${monthPayments.length} payments · ${formatMoney(monthPaidTotal)} collected this month`}
        noPadding
      >
        {monthPayments.length === 0 ? (
          <EmptyState icon={Wallet} title={`No payments recorded in ${monthLabel(data.month)}`} />
        ) : (
          <DataTable
            rows={monthPayments}
            rowKey={(payment) => payment.id}
            columns={classPaymentColumns()}
            renderCard={(payment) => <ClassPaymentCard payment={payment} />}
          />
        )}
      </Panel>

      <p className="text-xs text-slate-400">
        Total lifetime collected in this class: {formatMoneyShort(card?.overallCollectionPaisa ?? 0)} of{' '}
        {formatMoneyShort(card?.overallExpectedPaisa ?? 0)} expected.
      </p>
    </div>
  );
}
