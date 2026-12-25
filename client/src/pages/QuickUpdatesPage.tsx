import { useState } from 'react';
import { ArrowLeftRight, Bus, RotateCcw, Wallet } from 'lucide-react';
import StudentPicker, { type StudentOption } from '../components/StudentPicker';
import { CorrectPaymentModal, ReversePaymentModal } from '../components/PaymentModals';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  Money,
  PageHeader,
  Pagination,
  Panel,
  Select,
  StatusBadge,
  TableSkeleton,
  Textarea,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorDetails, qs, useApi } from '../lib/api';
import { formatDate, formatMoney, monthLabel } from '../lib/format';
import type { Paged, Payment, Student } from '../lib/types';

interface StudentFinancialView {
  student: Student;
  currentPeriod: string;
  financials: {
    transportConfig?: {
      enabled: boolean;
      vanId: number | null;
      customFeePaisa: number | null;
      effectiveRatePaisa: number;
    };
  };
}

interface Ledger extends Paged<Payment> {
  sumPaisa: number;
}

export default function QuickUpdatesPage() {
  const { bootstrap, has } = useAuth();
  const [student, setStudent] = useState<StudentOption | null>(null);
  const [sessionChoice, setSessionChoice] = useState<string | null>(null);
  const session =
    sessionChoice ?? (bootstrap?.currentSession ? String(bootstrap.currentSession.id) : 'all');
  const [page, setPage] = useState(1);
  const [correcting, setCorrecting] = useState<Payment | null>(null);
  const [reversing, setReversing] = useState<Payment | null>(null);
  const [transportOpen, setTransportOpen] = useState(false);
  const details = useApi<StudentFinancialView>(
    student ? `/students/${student.id}/financials` : null,
  );
  const ledger = useApi<Ledger>(
    student
      ? `/students/${student.id}/payments${qs({
          sessionId: session === 'all' ? undefined : session,
          page,
          pageSize: 20,
        })}`
      : null,
  );
  const currentSession = bootstrap?.currentSession;
  const canEditTransport =
    has('students.manage') &&
    (session === 'all' || session === String(currentSession?.id));
  const refresh = () => {
    details.refetch();
    ledger.refetch();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Students"
        title="Quick updates"
        subtitle="Find a student and review payments or update transport in one place."
      />
      <Panel
        title="Find student"
        subtitle="Search by name, registration number, or father’s name."
      >
        <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
          <Field label="Student" htmlFor="quick-student" className="min-w-0">
            <StudentPicker
              id="quick-student"
              value={student}
              includeInactive
              onChange={(next) => {
                setStudent(next);
                setPage(1);
                setTransportOpen(false);
                setCorrecting(null);
                setReversing(null);
              }}
            />
          </Field>
          <Field label="Academic session" htmlFor="quick-session" className="min-w-0">
            <Select
              id="quick-session"
              value={session}
              onChange={(event) => {
                setSessionChoice(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">All sessions</option>
              {(bootstrap?.sessions ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
              <option value="none">No session recorded</option>
            </Select>
          </Field>
        </div>
      </Panel>

      {!student ? (
        <Panel>
          <EmptyState
            icon={Wallet}
            title="Select a student"
            description="Their payment history and transport details will appear here."
          />
        </Panel>
      ) : (
        <>
          {details.loading && !details.data ? (
            <TableSkeleton rows={2} cols={2} />
          ) : details.error && !details.data ? (
            <ErrorState message={details.error} onRetry={details.refetch} />
          ) : details.data ? (
            <Panel
              title={student.name}
              subtitle={`${student.registrationNo} · ${student.className ?? 'No class'} · ${student.status}`}
            >
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                    <Bus className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-medium text-ink">Current transport</p>
                    <p className="break-words text-sm text-muted">
                      {details.data.student.transportEnabled
                        ? `${details.data.student.vanName ?? 'No van assigned'} · ${formatMoney(details.data.financials.transportConfig?.effectiveRatePaisa ?? 0)} per month`
                        : 'Transport disabled'}
                    </p>
                  </div>
                </div>
                {canEditTransport ? (
                  <Button
                    variant="primary"
                    onClick={() => setTransportOpen(true)}
                    className="w-full sm:w-auto"
                  >
                    Update transport
                  </Button>
                ) : null}
              </div>
              {!canEditTransport && has('students.manage') ? (
                <p className="mt-3 text-sm text-muted">
                  Select the current session or All sessions to update current transport.
                </p>
              ) : null}
            </Panel>
          ) : null}

          <Panel
            title="Payment records"
            subtitle={
              ledger.data
                ? `${ledger.data.total} records · ${formatMoney(ledger.data.sumPaisa)} posted`
                : 'Payments for the selected session'
            }
            noPadding
          >
            {ledger.loading && !ledger.data ? (
              <TableSkeleton rows={4} cols={4} />
            ) : ledger.error && !ledger.data ? (
              <div className="p-4">
                <ErrorState message={ledger.error} onRetry={ledger.refetch} />
              </div>
            ) : !ledger.data?.rows.length ? (
              <EmptyState icon={Wallet} title="No payments found" description="Try another session." />
            ) : (
              <>
                <div className="divide-y divide-line">
                  {ledger.data.rows.map((payment) => (
                    <div
                      key={payment.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="break-all font-semibold text-ink">
                            {payment.transactionNo}
                          </span>
                          <StatusBadge status={payment.status} />
                        </div>
                        <p className="mt-1 break-words text-sm text-slate-600">
                          {formatDate(payment.paymentDate)} ·{' '}
                          <Money value={payment.amountPaisa} className="font-medium" /> ·{' '}
                          {payment.methodLabel}
                        </p>
                        <p className="break-words text-sm text-muted">
                          {payment.sessionName ?? 'No session'} ·{' '}
                          {payment.receiptNo ?? 'No receipt'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {payment.status === 'posted' && has('payments.correct') ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<ArrowLeftRight className="h-4 w-4" />}
                            onClick={() => setCorrecting(payment)}
                          >
                            Correct
                          </Button>
                        ) : null}
                        {payment.status === 'posted' && has('payments.reverse') ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<RotateCcw className="h-4 w-4" />}
                            onClick={() => setReversing(payment)}
                          >
                            Reverse
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
                <Pagination
                  page={ledger.data.page}
                  totalPages={ledger.data.totalPages}
                  total={ledger.data.total}
                  pageSize={ledger.data.pageSize}
                  onPageChange={setPage}
                  label="payments"
                />
              </>
            )}
          </Panel>
        </>
      )}

      <CorrectPaymentModal
        payment={correcting}
        open={Boolean(correcting)}
        onClose={() => setCorrecting(null)}
        onDone={refresh}
      />
      <ReversePaymentModal
        payment={reversing}
        open={Boolean(reversing)}
        onClose={() => setReversing(null)}
        onDone={refresh}
      />
      {transportOpen && details.data ? (
        <TransportModal
          view={details.data}
          onClose={() => setTransportOpen(false)}
          onDone={refresh}
        />
      ) : null}
    </div>
  );
}

function TransportModal({
  view,
  onClose,
  onDone,
}: {
  view: StudentFinancialView;
  onClose: () => void;
  onDone: () => void;
}) {
  const { bootstrap } = useAuth();
  const toast = useToast();
  const [enabled, setEnabled] = useState(Boolean(view.student.transportEnabled));
  const [van, setVan] = useState(view.student.vanId ? String(view.student.vanId) : '');
  const [fee, setFee] = useState(
    view.student.transportFeePaisa == null ? '' : (view.student.transportFeePaisa / 100).toFixed(2),
  );
  const [reason, setReason] = useState('');
  const [review, setReview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const describe = (on: boolean, vanId: string, amount: string) =>
    !on
      ? 'Disabled'
      : `Enabled · ${bootstrap?.vans?.find((item) => String(item.id) === vanId)?.name ?? 'No van'} · ${amount ? formatMoney(Math.round(Number(amount) * 100)) : 'Default rate'}`;
  const nextVan = enabled ? van : '';
  const nextFee = enabled ? fee.trim() : '';
  const submit = async () => {
    if (!review) {
      if (reason.trim().length < 5) {
        setError('Enter a reason of at least 5 characters.');
        return;
      }
      if (nextFee && (!Number.isFinite(Number(nextFee)) || Number(nextFee) < 0)) {
        setError('Enter a valid fee.');
        return;
      }
      setError(null);
      setReview(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api(`/students/${view.student.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          transportEnabled: enabled,
          vanId: nextVan ? Number(nextVan) : null,
          transportFee: nextFee || null,
          transportEffectivePeriod: view.currentPeriod,
          reason: reason.trim(),
        }),
      });
      toast.success('Transport updated', `Effective ${monthLabel(view.currentPeriod)}.`);
      onDone();
      onClose();
    } catch (err) {
      setError(errorDetails(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Update transport"
      description={`${view.student.name} · Effective ${monthLabel(view.currentPeriod)}`}
      size="md"
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => (review ? setReview(false) : onClose())}
            disabled={saving}
          >
            {review ? 'Back' : 'Cancel'}
          </Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            {review ? 'Confirm update' : 'Review update'}
          </Button>
        </>
      }
    >
      {review ? (
        <div className="space-y-3 text-base">
          <p>
            <strong>Original:</strong>{' '}
            {describe(
              Boolean(view.student.transportEnabled),
              String(view.student.vanId ?? ''),
              view.student.transportFeePaisa == null
                ? ''
                : String(view.student.transportFeePaisa / 100),
            )}
          </p>
          <p>
            <strong>Updated:</strong> {describe(enabled, nextVan, nextFee)}
          </p>
          <p>
            <strong>Reason:</strong> {reason}
          </p>
          <p className="text-muted">
            This applies from the current month. Earlier monthly obligations remain preserved.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <label className="flex min-h-12 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              className="h-5 w-5 rounded border-slate-300 text-primary focus:ring-primary"
            />{' '}
            Student uses transport
          </label>
          <Field label="Van" htmlFor="quick-van">
            <Select
              id="quick-van"
              value={van}
              disabled={!enabled}
              onChange={(event) => setVan(event.target.value)}
            >
              <option value="">No van assigned</option>
              {(bootstrap?.vans ?? [])
                .filter((item) => item.active || String(item.id) === van)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.code} · {item.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field
            label="Custom monthly fee (Rs)"
            hint="Leave blank to use the configured rate."
            htmlFor="quick-fee"
          >
            <Input
              id="quick-fee"
              type="number"
              min="0"
              step="0.01"
              disabled={!enabled}
              value={fee}
              onChange={(event) => setFee(event.target.value)}
            />
          </Field>
          <Field label="Reason" required htmlFor="quick-reason">
            <Textarea
              id="quick-reason"
              value={reason}
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        </div>
      )}
      {error ? <p className="mt-3 text-sm font-medium text-rose-600">{error}</p> : null}
    </Modal>
  );
}
