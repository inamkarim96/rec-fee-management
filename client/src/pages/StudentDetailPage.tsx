import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowLeftRight,
  CalendarDays,
  CircleDollarSign,
  Download,
  FileText,
  GraduationCap,
  History,
  Pencil,
  Phone,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import { api, errorDetails, qs, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  monthLabel,
  paymentMethodLabel,
  statusLabel,
} from '../lib/format';
import type { Enrollment, Obligation, Payment, PromotionRecord, StudentDetail } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  InfoRow,
  Input,
  Modal,
  Money,
  PageHeader,
  PageLoader,
  Panel,
  Pagination,
  Select,
  StatCard,
  StatusBadge,
  TableSkeleton,
  Textarea,
} from '../components/ui';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import StudentFormModal from '../components/StudentFormModal';
import ExportButtons from '../components/ExportButtons';
import {
  CorrectPaymentModal,
  PaymentDetailModal,
  ReversePaymentModal,
} from '../components/PaymentModals';

interface Ledger {
  rows: Payment[];
  total: number;
  sumPaisa: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function obligationColumns(currentPeriod: string): DataTableColumn<Obligation>[] {
  return [
    {
      key: 'month',
      header: 'Month',
      primary: true,
      className: 'font-medium',
      cell: (item) => (
        <>
          {monthLabel(item.period)}
          {item.period === currentPeriod ? (
            <Badge tone="indigo" className="ml-2">
              Current
            </Badge>
          ) : null}
        </>
      ),
    },
    { key: 'class', header: 'Class', cell: (item) => item.className },
    {
      key: 'method',
      header: 'Method',
      cell: (item) => (
        <Badge tone={item.method === 'class_day' ? 'violet' : 'slate'}>
          {item.method === 'class_day' ? 'Class day' : 'Monthly'}
        </Badge>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      highlight: true,
      className: 'font-medium',
      cell: (item) => <Money value={item.amountPaisa} />,
    },
    {
      key: 'basis',
      header: 'Basis',
      className: 'text-xs text-slate-500',
      cell: (item) =>
        item.detail?.classDays
          ? `${item.detail.classDays} days × ${formatMoney(item.detail.ratePaisa ?? 0)}`
          : item.detail?.source ?? '—',
    },
  ];
}

function ObligationCard({ item, currentPeriod }: { item: Obligation; currentPeriod: string }) {
  const current = item.period === currentPeriod;
  return (
    <div className={current ? '-mx-4 -my-3 bg-indigo-50/40 px-4 py-3' : undefined}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-medium text-slate-900">{monthLabel(item.period)}</p>
            {current ? <Badge tone="indigo">Current</Badge> : null}
          </div>
          <p className="text-[11px] text-slate-400">{item.className}</p>
        </div>
        <div className="text-right">
          <Money value={item.amountPaisa} className="text-sm font-semibold" />
          <p className="text-[11px] text-slate-400">
            {item.method === 'class_day' ? 'Class day' : 'Monthly'}
          </p>
        </div>
      </div>
      <p className="mt-1 text-[11px] text-slate-500">
        {item.detail?.classDays
          ? `${item.detail.classDays} days × ${formatMoney(item.detail.ratePaisa ?? 0)}`
          : item.detail?.source ?? '—'}
      </p>
    </div>
  );
}

function paymentColumns({
  canReverse,
  canCorrect,
  onSelect,
  onReverse,
  onCorrect,
}: {
  canReverse: boolean;
  canCorrect: boolean;
  onSelect: (payment: Payment) => void;
  onReverse: (payment: Payment) => void;
  onCorrect: (payment: Payment) => void;
}): DataTableColumn<Payment>[] {
  return [
    {
      key: 'date',
      header: 'Date',
      cell: (payment) => formatDate(payment.paymentDate),
    },
    {
      key: 'transaction',
      header: 'Transaction',
      primary: true,
      cell: (payment) => (
        <>
          <button
            type="button"
            onClick={() => onSelect(payment)}
            className="font-mono text-xs font-medium text-indigo-600 hover:underline"
          >
            {payment.transactionNo}
          </button>
          {payment.replacementTransactionNo ? (
            <p className="text-[10px] text-slate-400">replaced by {payment.replacementTransactionNo}</p>
          ) : null}
        </>
      ),
    },
    { key: 'method', header: 'Method', cell: (payment) => paymentMethodLabel(payment.method) },
    {
      key: 'collector',
      header: 'Collector',
      showFrom: 'xl',
      className: 'text-xs text-slate-600',
      cell: (payment) => payment.enteredByName,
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
      key: 'status',
      header: 'Status',
      cell: (payment) => <StatusBadge status={payment.status} />,
    },
    {
      key: 'receipt',
      header: 'Receipt',
      showFrom: 'lg',
      cell: (payment) =>
        payment.receiptId ? (
          <Link to={`/receipts/${payment.receiptId}`} className="link font-mono text-xs">
            {payment.receiptNo}
          </Link>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      cell: (payment) => (
        <div className="flex items-center justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => onSelect(payment)}>
            Details
          </Button>
          {payment.status === 'posted' && canReverse ? (
            <IconButton label="Reverse payment" icon={RotateCcw} variant="danger" onClick={() => onReverse(payment)} />
          ) : null}
          {payment.status === 'posted' && canCorrect ? (
            <IconButton label="Correct payment" icon={ArrowLeftRight} variant="secondary" onClick={() => onCorrect(payment)} />
          ) : null}
        </div>
      ),
    },
  ];
}

function PaymentHistoryCard({
  payment,
  canReverse,
  canCorrect,
  onSelect,
  onReverse,
  onCorrect,
}: {
  payment: Payment;
  canReverse: boolean;
  canCorrect: boolean;
  onSelect: (payment: Payment) => void;
  onReverse: (payment: Payment) => void;
  onCorrect: (payment: Payment) => void;
}) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onSelect(payment)}
            className="font-mono text-xs font-medium text-indigo-600 hover:underline"
          >
            {payment.transactionNo}
          </button>
          <p className="text-[11px] text-slate-400">
            {formatDate(payment.paymentDate)} · {paymentMethodLabel(payment.method)}
          </p>
          {payment.replacementTransactionNo ? (
            <p className="text-[10px] text-slate-400">replaced by {payment.replacementTransactionNo}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Money value={payment.amountPaisa} className="text-sm font-semibold" />
          <StatusBadge status={payment.status} />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[11px]">
          {payment.receiptId ? (
            <Link to={`/receipts/${payment.receiptId}`} className="link shrink-0 font-mono text-xs">
              {payment.receiptNo}
            </Link>
          ) : (
            <span className="shrink-0 text-slate-400">No receipt</span>
          )}
          <span className="min-w-0 truncate text-slate-400">· {payment.enteredByName}</span>
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="secondary" onClick={() => onSelect(payment)}>
            Details
          </Button>
          {payment.status === 'posted' && canReverse ? (
            <IconButton label="Reverse payment" icon={RotateCcw} variant="danger" onClick={() => onReverse(payment)} />
          ) : null}
          {payment.status === 'posted' && canCorrect ? (
            <IconButton label="Correct payment" icon={ArrowLeftRight} variant="secondary" onClick={() => onCorrect(payment)} />
          ) : null}
        </div>
      </div>
    </>
  );
}

function enrollmentColumns(): DataTableColumn<Enrollment>[] {
  return [
    {
      key: 'session',
      header: 'Session',
      primary: true,
      className: 'font-medium text-slate-900',
      cell: (entry) => entry.sessionName,
    },
    { key: 'class', header: 'Class', cell: (entry) => entry.className },
    {
      key: 'enrolled',
      header: 'Enrolled',
      className: 'text-xs text-slate-500',
      cell: (entry) => (
        <>
          {formatDate(entry.enrolledOn)}
          {entry.completedOn ? ` → ${formatDate(entry.completedOn)}` : ' → present'}
        </>
      ),
    },
    {
      key: 'outcome',
      header: 'Outcome',
      highlight: true,
      cell: (entry) => <StatusBadge status={entry.outcome ?? entry.status} />,
    },
  ];
}

function promotionColumns(): DataTableColumn<PromotionRecord>[] {
  return [
    {
      key: 'from',
      header: 'From',
      primary: true,
      className: 'text-xs text-slate-600',
      cell: (record) => (
        <>
          <p className="font-medium text-slate-900">{record.fromClassName ?? '—'}</p>
          {record.fromSessionName}
        </>
      ),
    },
    {
      key: 'to',
      header: 'To',
      className: 'text-xs text-slate-600',
      cell: (record) => (
        <>
          <p className="font-medium text-slate-900">{record.toClassName ?? '—'}</p>
          {record.toSessionName}
        </>
      ),
    },
    {
      key: 'decision',
      header: 'Decision',
      highlight: true,
      cell: (record) => (
        <>
          <StatusBadge status={record.decision} />
          {record.status === 'reverted' ? (
            <p className="mt-1 text-[10px] text-slate-400">Reverted</p>
          ) : null}
        </>
      ),
    },
    {
      key: 'applied',
      header: 'Applied',
      className: 'text-xs text-slate-500',
      cell: (record) => (
        <>
          {record.appliedAt ? formatDateTime(record.appliedAt) : '—'}
          {record.appliedByName ? (
            <p className="text-[10px] text-slate-400">by {record.appliedByName}</p>
          ) : null}
        </>
      ),
    },
  ];
}

export default function StudentDetailPage() {
  const { id } = useParams();
  const studentId = Number(id);
  const navigate = useNavigate();
  const { has, bootstrap } = useAuth();
  const toast = useToast();
  const [paymentPage, setPaymentPage] = useState(1);
  const [editOpen, setEditOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [selected, setSelected] = useState<Payment | null>(null);
  const [reversing, setReversing] = useState<Payment | null>(null);
  const [correcting, setCorrecting] = useState<Payment | null>(null);

  const { data, loading, error, refetch } = useApi<StudentDetail>(
    Number.isFinite(studentId) ? `/students/${studentId}` : null,
  );
  const ledger = useApi<Ledger>(
    Number.isFinite(studentId) ? `/students/${studentId}/payments${qs({ page: paymentPage, pageSize: 10 })}` : null,
    [paymentPage],
  );

  useEffect(() => {
    setPaymentPage(1);
  }, [studentId]);

  const refreshAll = () => {
    refetch();
    ledger.refetch();
  };

  if (loading && !data) return <PageLoader label="Loading student profile…" />;
  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const { student, financials } = data;
  const monthly = data.obligations.find((item) => item.period === data.currentPeriod);
  const currentObligation = monthly?.amountPaisa ?? 0;
  const rate = financials.expectedPaisa
    ? (financials.paidPaisa / financials.expectedPaisa) * 100
    : 0;

  return (
    <div className="space-y-6">
      <div className="no-print">
        <button
          type="button"
          onClick={() => navigate('/students')}
          className="mb-2 inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-slate-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to students
        </button>
      </div>

      <PageHeader
        eyebrow="Student profile"
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {student.name}
            <StatusBadge status={student.status} />
          </span>
        }
        subtitle={`${student.registrationNo} · ${student.className ?? 'Unassigned'} · Admitted ${formatDate(student.admissionDate)}`}
        actions={
          <div className="no-print grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            {has('students.manage') ? (
              <>
                <Button
                  variant="secondary"
                  icon={<Pencil className="h-4 w-4" />}
                  onClick={() => setEditOpen(true)}
                  className="w-full sm:w-auto"
                >
                  Edit
                </Button>
                <Button
                  variant="secondary"
                  icon={<History className="h-4 w-4" />}
                  onClick={() => setStatusOpen(true)}
                  className="w-full sm:w-auto"
                >
                  Status
                </Button>
              </>
            ) : null}
            {has('payments.create') ? (
              <Link to={`/collect?studentId=${student.id}`} className="col-span-2 min-w-0 sm:col-auto">
                <Button variant="primary" icon={<Wallet className="h-4 w-4" />} className="w-full sm:w-auto">
                  Collect contribution
                </Button>
              </Link>
            ) : null}
            <div className="col-span-2 min-w-0 sm:col-auto">
              <ExportButtons
                path={`/reports/student/${student.id}`}
                filename={`statement-${student.registrationNo}`}
                compact
              />
            </div>
          </div>
        }
      />

      {student.status !== 'active' ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          This student is <strong>{statusLabel(student.status)}</strong>
          {student.statusDate ? ` as of ${formatDate(student.statusDate)}` : ''}. Historical contributions and
          payments are preserved and included in reports.
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Expected (to date)" value={<Money value={financials.expectedPaisa} />} sub={`${data.obligations.length} monthly obligations`} icon={CircleDollarSign} tone="indigo" />
        <StatCard label="Total paid" value={<Money value={financials.paidPaisa} />} sub={`${data.paymentTotal} payment records`} icon={Wallet} tone="emerald" />
        <StatCard
          label={financials.overpaidPaisa > 0 ? 'Overpaid' : 'Outstanding'}
          value={<Money value={financials.overpaidPaisa > 0 ? financials.overpaidPaisa : financials.outstandingPaisa} tone={financials.overpaidPaisa > 0 ? 'sky' : financials.outstandingPaisa > 0 ? 'negative' : 'positive'} />}
          sub={financials.overpaidPaisa > 0 ? 'Credit balance' : `Collection rate ${rate.toFixed(0)}%`}
          icon={CircleDollarSign}
          tone={financials.overpaidPaisa > 0 ? 'sky' : financials.outstandingPaisa > 0 ? 'rose' : 'emerald'}
        />
        <StatCard
          label={`${monthLabel(data.currentPeriod)} obligation`}
          value={<Money value={currentObligation} />}
          sub={monthly ? (monthly.method === 'class_day' ? `Per class day · ${monthly.detail?.classDays ?? 0} days` : 'Monthly contribution') : 'No contribution configured'}
          icon={CalendarDays}
          tone="amber"
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-1">
          <h2 className="section-title">Profile</h2>
          <div className="mt-3 divide-y divide-slate-100">
            <InfoRow label="Father" value={student.fatherName} />
            <InfoRow
              label="Contact"
              value={
                student.contact ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-slate-400" />
                    {student.contact}
                  </span>
                ) : (
                  '—'
                )
              }
            />
            <InfoRow label="Class" value={student.className ?? 'Unassigned'} />
            <InfoRow
              label="Transport"
              value={
                student.transportEnabled ? (
                  student.transportFeePaisa != null ? (
                    `${formatMoney(student.transportFeePaisa)} / month`
                  ) : (
                    'Class transport contribution'
                  )
                ) : (
                  <span className="text-slate-400">Not availed</span>
                )
              }
            />
            <InfoRow
              label="Contribution method"
              value={
                <Badge tone={student.feeMethod === 'class_day' ? 'violet' : 'slate'}>
                  {student.feeMethod === 'class_day' ? 'Per class day' : 'Monthly'}
                </Badge>
              }
            />
            <InfoRow
              label="Override"
              value={
                student.feeMethod === 'class_day'
                  ? student.classDayRatePaisa != null
                    ? `${formatMoney(student.classDayRatePaisa)} / day`
                    : 'Class rate'
                  : student.monthlyFeePaisa != null
                    ? `${formatMoney(student.monthlyFeePaisa)} / month`
                    : 'Class structure'
              }
            />
            <InfoRow label="Admission" value={formatDate(student.admissionDate)} />
          </div>
          {student.notes ? (
            <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
              {student.notes}
            </p>
          ) : null}
        </Card>

        <Panel
          className="xl:col-span-2"
          title="Contribution obligations"
          subtitle="Monthly contributions generated from the class and student contribution configuration"
          noPadding
        >
          {data.obligations.length === 0 ? (
            <EmptyState
              title="No contribution obligations yet"
              description="Contributions appear here once a contribution structure is configured and the student has an active class."
            />
          ) : (
            <div className="max-h-[420px] overflow-y-auto overscroll-contain">
              <DataTable
                rows={[...data.obligations].reverse()}
                rowKey={(item) => `${item.period}-${item.classId}`}
                columns={obligationColumns(data.currentPeriod)}
                renderCard={(item) => <ObligationCard item={item} currentPeriod={data.currentPeriod} />}
                rowClassName={(item) => (item.period === data.currentPeriod ? 'bg-indigo-50/40' : undefined)}
              />
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="Payment history"
        subtitle={
          ledger.data
            ? `${ledger.data.total} records · ${formatMoney(ledger.data.sumPaisa)} posted`
            : 'All payments recorded for this student'
        }
        noPadding
        action={
          has('payments.create') ? (
            <Link to={`/collect?studentId=${student.id}`}>
              <Button size="sm" variant="secondary" icon={<Wallet className="h-3.5 w-3.5" />}>
                New payment
              </Button>
            </Link>
          ) : null
        }
      >
        {ledger.loading && !ledger.data ? (
          <TableSkeleton rows={5} cols={6} />
        ) : ledger.error && !ledger.data ? (
          <div className="p-4">
            <ErrorState message={ledger.error} onRetry={ledger.refetch} />
          </div>
        ) : !ledger.data || ledger.data.rows.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="No payments yet"
            description="Payments recorded for this student will appear here with their receipts."
            action={
              has('payments.create') ? (
                <Link to={`/collect?studentId=${student.id}`}>
                  <Button size="sm" variant="primary" icon={<Wallet className="h-4 w-4" />}>
                    Collect first contribution
                  </Button>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            <DataTable
              rows={ledger.data.rows}
              rowKey={(payment) => payment.id}
              columns={paymentColumns({
                canReverse: has('payments.reverse'),
                canCorrect: has('payments.correct'),
                onSelect: (payment) => setSelected(payment),
                onReverse: (payment) => setReversing(payment),
                onCorrect: (payment) => setCorrecting(payment),
              })}
              renderCard={(payment) => (
                <PaymentHistoryCard
                  payment={payment}
                  canReverse={has('payments.reverse')}
                  canCorrect={has('payments.correct')}
                  onSelect={(item) => setSelected(item)}
                  onReverse={(item) => setReversing(item)}
                  onCorrect={(item) => setCorrecting(item)}
                />
              )}
            />
            <Pagination
              page={ledger.data.page}
              totalPages={ledger.data.totalPages}
              total={ledger.data.total}
              pageSize={ledger.data.pageSize}
              onPageChange={setPaymentPage}
              label="payments"
            />
          </>
        )}
      </Panel>

      <Panel
        title="Class history"
        subtitle="Every class the student has been enrolled in, with effective dates"
      >
        {data.classHistory.length === 0 ? (
          <p className="text-sm text-slate-500">No class history recorded.</p>
        ) : (
          <ol className="relative space-y-4 border-l border-slate-200 pl-5">
            {data.classHistory.map((entry, index) => (
              <li key={`${entry.classId}-${entry.startDate}-${index}`} className="relative">
                <span className="absolute -left-[26px] top-1 flex h-3 w-3 items-center justify-center rounded-full border-2 border-white bg-indigo-500 shadow" />
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-slate-900">{entry.className}</p>
                  <Badge tone={entry.endDate ? 'slate' : 'emerald'}>
                    {entry.endDate ? 'Completed' : 'Current'}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {formatDate(entry.startDate)} → {entry.endDate ? formatDate(entry.endDate) : 'Present'}
                </p>
                {entry.reason ? <p className="mt-1 text-xs text-slate-400">{entry.reason}</p> : null}
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel
          title="Academic history"
          subtitle="Session-by-session enrolments and their outcomes"
          noPadding
        >
          {data.enrollments.length === 0 ? (
            <EmptyState
              icon={GraduationCap}
              title="No academic history yet"
              description="Enrolments are recorded per academic session when a student is admitted or promoted."
            />
          ) : (
            <DataTable
              rows={data.enrollments}
              rowKey={(entry) => entry.id}
              columns={enrollmentColumns()}
            />
          )}
        </Panel>

        <Panel
          title="Promotion history"
          subtitle="Every promotion, repeat, graduation or withdrawal"
          noPadding
        >
          {data.promotions.length === 0 ? (
            <EmptyState
              icon={GraduationCap}
              title="No promotions yet"
              description="Promotions applied for this student will appear here with the approving user."
            />
          ) : (
            <DataTable
              rows={data.promotions}
              rowKey={(record) => record.id}
              columns={promotionColumns()}
            />
          )}
        </Panel>
      </div>

      <div className="no-print grid gap-3 text-xs text-slate-400 sm:grid-cols-2">
        <p className="inline-flex items-center gap-1.5">
          <FileText className="h-3.5 w-3.5" />
          Statement exports use the same data shown on this page.
        </p>
        <p className="inline-flex items-center gap-1.5 sm:justify-end">
          <Download className="h-3.5 w-3.5" />
          Receipts can be printed from the receipts module.
        </p>
      </div>

      <StudentFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        student={student}
        classHistory={data.classHistory}
        onSaved={refreshAll}
      />

      <StudentStatusModal
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        studentId={student.id}
        currentStatus={student.status}
        today={bootstrap?.today ?? data.today}
        onDone={refreshAll}
      />

      <PaymentDetailModal
        payment={selected}
        onClose={() => setSelected(null)}
        onReverse={(payment) => {
          setSelected(null);
          setReversing(payment);
        }}
        onCorrect={(payment) => {
          setSelected(null);
          setCorrecting(payment);
        }}
      />
      <ReversePaymentModal
        payment={reversing}
        open={Boolean(reversing)}
        onClose={() => setReversing(null)}
        onDone={refreshAll}
      />
      <CorrectPaymentModal
        payment={correcting}
        open={Boolean(correcting)}
        onClose={() => setCorrecting(null)}
        onDone={refreshAll}
      />
    </div>
  );
}

function StudentStatusModal({
  open,
  onClose,
  studentId,
  currentStatus,
  today,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  studentId: number;
  currentStatus: string;
  today: string;
  onDone: () => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState(currentStatus);
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setStatus(currentStatus === 'active' ? 'inactive' : 'active');
      setDate(today);
      setReason('');
      setError(null);
    }
  }, [open, currentStatus, today]);

  const submit = async () => {
    if (reason.trim().length < 3) {
      setError('Please provide a reason (at least 3 characters).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api(`/students/${studentId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, date, reason: reason.trim() }),
      });
      toast.success('Student status updated', `Status changed to ${statusLabel(status)}.`);
      onDone();
      onClose();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      toast.error('Could not update status', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Change student status"
      description="Deactivating a student stops future contribution obligations but keeps all history."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            Update status
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="New status" htmlFor="status-value">
          <Select id="status-value" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="transferred">Transferred</option>
            <option value="graduated">Graduated</option>
            <option value="withdrawn">Withdrawn</option>
          </Select>
        </Field>
        <Field label="Effective date" required htmlFor="status-date">
          <Input
            id="status-date"
            type="date"
            value={date}
            max={today}
            onChange={(event) => setDate(event.target.value)}
          />
        </Field>
        <Field label="Reason" required error={error} htmlFor="status-reason">
          <Textarea
            id="status-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Why is the status changing?"
          />
        </Field>
      </div>
    </Modal>
  );
}
