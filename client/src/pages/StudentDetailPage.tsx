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
  UserRound,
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
import type { Payment, StudentDetail } from '../lib/types';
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
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-slate-800"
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
          <div className="no-print flex flex-wrap items-center gap-2">
            {has('students.manage') ? (
              <>
                <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditOpen(true)}>
                  Edit
                </Button>
                <Button
                  variant="secondary"
                  icon={<History className="h-4 w-4" />}
                  onClick={() => setStatusOpen(true)}
                >
                  Status
                </Button>
              </>
            ) : null}
            {has('payments.create') ? (
              <Link to={`/collect?studentId=${student.id}`}>
                <Button variant="primary" icon={<Wallet className="h-4 w-4" />}>
                  Collect Contribution
                </Button>
              </Link>
            ) : null}
            <ExportButtons
              path={`/reports/student/${student.id}`}
              filename={`statement-${student.registrationNo}`}
              compact
            />
          </div>
        }
      />

      {student.status !== 'active' ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          This student is <strong>{statusLabel(student.status)}</strong>
          {student.statusDate ? ` as of ${formatDate(student.statusDate)}` : ''}. Historical Contributions and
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
          sub={monthly ? (monthly.method === 'class_day' ? `Per class day · ${monthly.detail?.classDays ?? 0} days` : 'Monthly Contribution') : 'No Contribution configured'}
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
                  student.transportContributionPaisa != null ? (
                    `${formatMoney(student.transportContributionPaisa)} / month`
                  ) : (
                    'Class Transport Contribution'
                  )
                ) : (
                  <span className="text-slate-400">Not availed</span>
                )
              }
            />
            <InfoRow
              label="Contribution method"
              value={
                <Badge tone={student.ContributionMethod === 'class_day' ? 'violet' : 'slate'}>
                  {student.ContributionMethod === 'class_day' ? 'Per class day' : 'Monthly'}
                </Badge>
              }
            />
            <InfoRow
              label="Override"
              value={
                student.ContributionMethod === 'class_day'
                  ? student.classDayRatePaisa != null
                    ? `${formatMoney(student.classDayRatePaisa)} / day`
                    : 'Class rate'
                  : student.monthlyContributionPaisa != null
                    ? `${formatMoney(student.monthlyContributionPaisa)} / month`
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
          subtitle="Monthly Contributions generated from the class and student Contribution configuration"
          noPadding
        >
          {data.obligations.length === 0 ? (
            <EmptyState
              title="No Contribution obligations yet"
              description="Contributions appear here once a Contribution structure is configured and the student has an active class."
            />
          ) : (
            <>
              <div className="divide-y divide-slate-100 md:hidden">
                {[...data.obligations].reverse().map((item) => (
                  <div
                    key={`${item.period}-${item.classId}`}
                    className={item.period === data.currentPeriod ? 'bg-indigo-50/40 px-4 py-3' : 'px-4 py-3'}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-medium text-slate-900">{monthLabel(item.period)}</p>
                          {item.period === data.currentPeriod ? <Badge tone="indigo">Current</Badge> : null}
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
                ))}
              </div>
              <div className="table-wrap hidden max-h-[420px] overflow-y-auto md:block">
                <table className="w-full">
                  <thead className="thead sticky top-0">
                    <tr>
                      <th className="th">Month</th>
                      <th className="th">Class</th>
                      <th className="th">Method</th>
                      <th className="th text-right">Amount</th>
                      <th className="th">Basis</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.obligations].reverse().map((item) => (
                      <tr
                        key={`${item.period}-${item.classId}`}
                        className={
                          item.period === data.currentPeriod ? 'tr bg-indigo-50/40' : 'tr'
                        }
                      >
                        <td className="td font-medium">
                          {monthLabel(item.period)}
                          {item.period === data.currentPeriod ? (
                            <Badge tone="indigo" className="ml-2">
                              Current
                            </Badge>
                          ) : null}
                        </td>
                        <td className="td">{item.className}</td>
                        <td className="td">
                          <Badge tone={item.method === 'class_day' ? 'violet' : 'slate'}>
                            {item.method === 'class_day' ? 'Class day' : 'Monthly'}
                          </Badge>
                        </td>
                        <td className="td text-right font-medium">
                          <Money value={item.amountPaisa} />
                        </td>
                        <td className="td text-xs text-slate-500">
                          {item.detail?.classDays
                            ? `${item.detail.classDays} days × ${formatMoney(item.detail.ratePaisa ?? 0)}`
                            : item.detail?.source ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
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
                    Collect first Contribution
                  </Button>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="divide-y divide-slate-100 md:hidden">
              {ledger.data.rows.map((payment) => (
                <div key={payment.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelected(payment)}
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
                    <div className="flex items-center gap-2 text-[11px]">
                      {payment.receiptId ? (
                        <Link to={`/receipts/${payment.receiptId}`} className="link font-mono text-xs">
                          {payment.receiptNo}
                        </Link>
                      ) : (
                        <span className="text-slate-400">No receipt</span>
                      )}
                      <span className="text-slate-400">· {payment.enteredByName}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="secondary" onClick={() => setSelected(payment)}>
                        Details
                      </Button>
                      {payment.status === 'posted' && has('payments.reverse') ? (
                        <IconButton label="Reverse payment" icon={RotateCcw} variant="danger" onClick={() => setReversing(payment)} />
                      ) : null}
                      {payment.status === 'posted' && has('payments.correct') ? (
                        <IconButton label="Correct payment" icon={ArrowLeftRight} variant="secondary" onClick={() => setCorrecting(payment)} />
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="table-wrap hidden md:block">
              <table className="w-full">
                <thead className="thead">
                  <tr>
                    <th className="th">Date</th>
                    <th className="th">Transaction</th>
                    <th className="th hidden md:table-cell">Method</th>
                    <th className="th hidden xl:table-cell">Collector</th>
                    <th className="th text-right">Amount</th>
                    <th className="th">Status</th>
                    <th className="th hidden lg:table-cell">Receipt</th>
                    <th className="th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.data.rows.map((payment) => (
                    <tr key={payment.id} className="tr">
                      <td className="td">{formatDate(payment.paymentDate)}</td>
                      <td className="td">
                        <button
                          type="button"
                          onClick={() => setSelected(payment)}
                          className="font-mono text-xs font-medium text-indigo-600 hover:underline"
                        >
                          {payment.transactionNo}
                        </button>
                        {payment.replacementTransactionNo ? (
                          <p className="text-[10px] text-slate-400">replaced by {payment.replacementTransactionNo}</p>
                        ) : null}
                      </td>
                      <td className="td hidden md:table-cell">{paymentMethodLabel(payment.method)}</td>
                      <td className="td hidden xl:table-cell text-xs text-slate-600">
                        {payment.enteredByName}
                      </td>
                      <td className="td text-right font-medium">
                        <Money value={payment.amountPaisa} />
                      </td>
                      <td className="td">
                        <StatusBadge status={payment.status} />
                      </td>
                      <td className="td hidden lg:table-cell">
                        {payment.receiptId ? (
                          <Link to={`/receipts/${payment.receiptId}`} className="link font-mono text-xs">
                            {payment.receiptNo}
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="td text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button size="sm" variant="ghost" onClick={() => setSelected(payment)}>
                            Details
                          </Button>
                          {payment.status === 'posted' && has('payments.reverse') ? (
                            <IconButton label="Reverse payment" icon={RotateCcw} variant="danger" onClick={() => setReversing(payment)} />
                          ) : null}
                          {payment.status === 'posted' && has('payments.correct') ? (
                            <IconButton label="Correct payment" icon={ArrowLeftRight} variant="secondary" onClick={() => setCorrecting(payment)} />
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
            <div className="table-wrap">
              <table className="w-full">
                <thead className="thead">
                  <tr>
                    <th className="th">Session</th>
                    <th className="th">Class</th>
                    <th className="th">Enrolled</th>
                    <th className="th">Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {data.enrollments.map((entry) => (
                    <tr key={entry.id} className="tr">
                      <td className="td font-medium text-slate-900">{entry.sessionName}</td>
                      <td className="td">{entry.className}</td>
                      <td className="td text-xs text-slate-500">
                        {formatDate(entry.enrolledOn)}
                        {entry.completedOn ? ` → ${formatDate(entry.completedOn)}` : ' → present'}
                      </td>
                      <td className="td">
                        <StatusBadge status={entry.outcome ?? entry.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
            <div className="table-wrap">
              <table className="w-full">
                <thead className="thead">
                  <tr>
                    <th className="th">From</th>
                    <th className="th">To</th>
                    <th className="th">Decision</th>
                    <th className="th">Applied</th>
                  </tr>
                </thead>
                <tbody>
                  {data.promotions.map((record) => (
                    <tr key={record.id} className="tr">
                      <td className="td text-xs text-slate-600">
                        <p className="font-medium text-slate-900">{record.fromClassName ?? '—'}</p>
                        {record.fromSessionName}
                      </td>
                      <td className="td text-xs text-slate-600">
                        <p className="font-medium text-slate-900">{record.toClassName ?? '—'}</p>
                        {record.toSessionName}
                      </td>
                      <td className="td">
                        <StatusBadge status={record.decision} />
                        {record.status === 'reverted' ? (
                          <p className="mt-1 text-[10px] text-slate-400">Reverted</p>
                        ) : null}
                      </td>
                      <td className="td text-xs text-slate-500">
                        {record.appliedAt ? formatDateTime(record.appliedAt) : '—'}
                        {record.appliedByName ? (
                          <p className="text-[10px] text-slate-400">by {record.appliedByName}</p>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
      description="Deactivating a student stops future Contribution obligations but keeps all history."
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
