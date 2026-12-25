import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  Download,
  FileText,
  Printer,
  ReceiptText,
  RotateCcw,
} from 'lucide-react';
import { api, downloadFile, errorDetails, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  amountInWords,
  formatDate,
  formatDateTime,
  formatMoney,
  paymentMethodLabel,
} from '../lib/format';
import type { Payment, Receipt } from '../lib/types';
import { CorrectPaymentModal, ReversePaymentModal } from '../components/PaymentModals';
import {
  BackLink,
  Badge,
  Button,
  ErrorState,
  Money,
  PageHeader,
  PageLoader,
  StatusBadge,
} from '../components/ui';

export default function ReceiptDetailPage() {
  const { id } = useParams();
  const receiptId = Number(id);
  const toast = useToast();
  const { has } = useAuth();
  const { data, loading, error, refetch } = useApi<Receipt>(
    Number.isFinite(receiptId) ? `/receipts/${receiptId}` : null,
  );
  const [reversing, setReversing] = useState<Payment | null>(null);
  const [correcting, setCorrecting] = useState<Payment | null>(null);
  const [loadingPayment, setLoadingPayment] = useState(false);

  const openPaymentAction = async (action: 'reverse' | 'correct') => {
    if (!data) return;
    setLoadingPayment(true);
    try {
      const payment = await api<Payment>(`/payments/${data.paymentId}`);
      if (action === 'reverse') setReversing(payment);
      else setCorrecting(payment);
    } catch (err) {
      toast.error('Could not load payment', errorDetails(err));
    } finally {
      setLoadingPayment(false);
    }
  };

  if (loading && !data) return <PageLoader label="Loading receipt…" />;
  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const snapshot = data.snapshot;
  const voided = data.status === 'void';
  const paymentPosted = data.paymentStatus === 'posted';
  const canReverse = paymentPosted && !voided && has('payments.reverse');
  const canCorrect = paymentPosted && !voided && has('payments.correct');

  const download = async () => {
    try {
      await downloadFile(`/receipts/${data.id}/pdf`, `${data.receiptNo}.pdf`);
    } catch (err) {
      toast.error('Could not download receipt', errorDetails(err));
    }
  };

  return (
    <div>
      <div className="no-print mb-3">
        <BackLink to="/receipts">Back to receipts</BackLink>
      </div>

      <div className="no-print">
        <PageHeader
          eyebrow="Receipt"
          title={data.receiptNo}
          subtitle={`${data.studentName} · ${formatDate(snapshot.paymentDate)}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {canReverse ? (
                <Button
                  variant="danger"
                  icon={<RotateCcw className="h-4 w-4" />}
                  onClick={() => openPaymentAction('reverse')}
                  loading={loadingPayment}
                >
                  Reverse / remove
                </Button>
              ) : null}
              {canCorrect ? (
                <Button
                  variant="secondary"
                  icon={<ArrowLeftRight className="h-4 w-4" />}
                  onClick={() => openPaymentAction('correct')}
                  loading={loadingPayment}
                >
                  Correct amount
                </Button>
              ) : null}
              <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={download}>
                Download PDF
              </Button>
              <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>
                Print receipt
              </Button>
            </div>
          }
        />
      </div>

      {voided ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">This receipt is void</p>
            <p className="mt-0.5 text-sm">
              {snapshot.voidReason ? `Reason: ${snapshot.voidReason}` : 'The related payment was reversed or corrected.'}
              {snapshot.voidedAt ? ` · ${formatDateTime(snapshot.voidedAt)}` : ''}
              {snapshot.voidedBy ? ` · ${snapshot.voidedBy}` : ''}
            </p>
          </div>
        </div>
      ) : null}

      <div className="print-area mx-auto max-w-3xl">
        <div className="card overflow-hidden">
          <div className="border-b border-line bg-slate-50 px-6 py-5 sm:px-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-white">
                  <Building2 className="h-5 w-5" />
                </span>
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-ink">
                    {snapshot.organizationName}
                  </h1>
                  <p className="text-sm text-muted">Contribution payment receipt</p>
                </div>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-sm font-semibold text-muted">Receipt no</p>
                <p className="font-mono text-lg font-semibold text-ink">{data.receiptNo}</p>
                <div className="mt-1 flex items-center gap-2 sm:justify-end">
                  <StatusBadge status={data.status} />
                  <Badge tone="slate">{formatDate(snapshot.paymentDate)}</Badge>
                </div>
              </div>
            </div>
          </div>

          <div className="px-6 py-6 sm:px-8">
            <div className="grid gap-6 sm:grid-cols-2">
              <section>
                <h2 className="text-sm font-semibold text-muted">Received from</h2>
                <p className="mt-2 text-lg font-semibold text-ink">{snapshot.studentName}</p>
                <p className="text-base text-slate-600">s/o {snapshot.fatherName}</p>
                <p className="mt-1 text-sm text-muted">
                  Registration: <span className="font-medium text-slate-700">{snapshot.registrationNo}</span>
                </p>
                <p className="text-sm text-muted">
                  Class: <span className="font-medium text-slate-700">{snapshot.className}</span>
                </p>
              </section>

              <section className="sm:text-right">
                <h2 className="text-sm font-semibold text-muted">Payment details</h2>
                <p className="mt-2 text-sm text-muted">
                  Transaction: <span className="font-mono font-medium text-slate-700">{snapshot.transactionNo}</span>
                </p>
                <p className="text-sm text-muted">
                  Method: <span className="font-medium text-slate-700">{paymentMethodLabel(snapshot.method)}</span>
                </p>
                {snapshot.reference ? (
                  <p className="text-sm text-muted">
                    Reference: <span className="font-medium text-slate-700">{snapshot.reference}</span>
                  </p>
                ) : null}
                <p className="text-sm text-muted">
                  Recorded by: <span className="font-medium text-slate-700">{snapshot.accountantName}</span>
                </p>
              </section>
            </div>

            <div className="mt-6 rounded-xl border border-primary/20 bg-primary-soft/50 p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-primary">Amount received</p>
                  <p className="mt-1 text-3xl font-semibold tracking-tight text-ink">
                    <Money value={snapshot.amountPaisa} />
                  </p>
                </div>
                <p className="max-w-sm text-sm font-medium text-slate-700">
                  {amountInWords(snapshot.amountPaisa)}
                </p>
              </div>
            </div>

            <div className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-xl border border-line p-4">
                <p className="text-sm font-semibold text-muted">Balance before payment</p>
                <p
                  className={`mt-1 text-lg font-semibold ${
                    snapshot.previousBalancePaisa > 0 ? 'text-due' : 'text-emerald-700'
                  }`}
                >
                  {formatMoney(snapshot.previousBalancePaisa)}
                </p>
              </div>
              <div className="rounded-xl border border-line p-4">
                <p className="text-sm font-semibold text-muted">Balance after payment</p>
                <p
                  className={`mt-1 text-lg font-semibold ${
                    snapshot.remainingBalancePaisa > 0 ? 'text-due' : 'text-emerald-700'
                  }`}
                >
                  {formatMoney(snapshot.remainingBalancePaisa)}
                </p>
              </div>
              <div className="rounded-xl border border-line p-4">
                <p className="text-sm font-semibold text-muted">Expected to date</p>
                <p className="mt-1 text-lg font-semibold text-ink">
                  {formatMoney(snapshot.expectedToDatePaisa)}
                </p>
              </div>
              <div className="rounded-xl border border-line p-4">
                <p className="text-sm font-semibold text-muted">Total paid to date</p>
                <p className="mt-1 text-lg font-semibold text-ink">
                  {formatMoney(snapshot.totalPaidToDatePaisa)}
                </p>
              </div>
            </div>

            {snapshot.remarks ? (
              <div className="mt-5 rounded-xl bg-slate-50 p-4">
                <p className="text-sm font-semibold text-muted">Remarks</p>
                <p className="mt-1 text-base text-slate-700">{snapshot.remarks}</p>
              </div>
            ) : null}

            <div className="mt-8 flex flex-col gap-4 border-t border-dashed border-slate-300 pt-5 text-sm text-muted sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p>Generated {formatDateTime(snapshot.generatedAt)}</p>
                <p className="mt-0.5">This is a computer-generated document.</p>
              </div>
              <div className="text-left sm:text-right">
                <div className="mb-1 h-10 w-44 border-b border-slate-400" />
                <p>Authorized signature</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="no-print mt-4 flex flex-wrap items-center justify-center gap-2 text-sm text-muted">
        <ReceiptText className="h-4 w-4" />
        Receipt and payment records are never deleted. Reverse removes a payment from the student&apos;s
        balance; voided receipts are kept for audit.
      </div>

      <ReversePaymentModal
        payment={reversing}
        open={Boolean(reversing)}
        onClose={() => setReversing(null)}
        onDone={refetch}
      />
      <CorrectPaymentModal
        payment={correcting}
        open={Boolean(correcting)}
        onClose={() => setCorrecting(null)}
        onDone={refetch}
      />
    </div>
  );
}
