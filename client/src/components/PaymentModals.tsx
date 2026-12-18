import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Banknote,
  CalendarDays,
  FileText,
  RotateCcw,
  UserRound,
} from 'lucide-react';
import { api, ApiError, errorDetails } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { Payment } from '../lib/types';
import { formatDate, formatDateTime, paymentMethodLabel } from '../lib/format';
import {
  Badge,
  Button,
  Field,
  Input,
  Modal,
  Money,
  Select,
  StatusBadge,
  Textarea,
} from './ui';

/* -------------------------------------------------------------------------- */
/* Payment detail                                                             */
/* -------------------------------------------------------------------------- */

export function PaymentDetailModal({
  payment,
  onClose,
  onReverse,
  onCorrect,
}: {
  payment: Payment | null;
  onClose: () => void;
  onReverse: (payment: Payment) => void;
  onCorrect: (payment: Payment) => void;
}) {
  const { has } = useAuth();
  if (!payment) return null;
  return (
    <Modal
      open={Boolean(payment)}
      onClose={onClose}
      title="Payment details"
      description={payment.transactionNo}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {payment.status === 'posted' && has('payments.reverse') ? (
            <Button
              variant="secondary"
              icon={<RotateCcw className="h-4 w-4" />}
              onClick={() => onReverse(payment)}
            >
              Reverse
            </Button>
          ) : null}
          {payment.status === 'posted' && has('payments.correct') ? (
            <Button
              variant="primary"
              icon={<ArrowLeftRight className="h-4 w-4" />}
              onClick={() => onCorrect(payment)}
            >
              Correct
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Amount</p>
            <p className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-900">
              <Money value={payment.amountPaisa} />
            </p>
          </div>
          <StatusBadge status={payment.status} />
        </div>

        <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Detail icon={UserRound} label="Student" value={payment.studentName} sub={payment.registrationNo} />
          <Detail icon={CalendarDays} label="Payment date" value={formatDate(payment.paymentDate)} />
          <Detail icon={Banknote} label="Method" value={paymentMethodLabel(payment.method)} sub={payment.reference || undefined} />
          <Detail
            icon={FileText}
            label="Receipt"
            value={payment.receiptNo ?? '—'}
            sub={payment.receiptStatus ? payment.receiptStatus.toUpperCase() : undefined}
          />
        </div>

        <div className="rounded-xl border border-slate-200 p-4 text-sm">
          <div className="grid gap-2 sm:grid-cols-2">
            <p className="text-slate-500">
              Class: <span className="font-medium text-slate-800">{payment.className}</span>
            </p>
            <p className="text-slate-500">
              Entered by: <span className="font-medium text-slate-800">{payment.enteredByName}</span>
            </p>
            <p className="text-slate-500">
              Recorded: <span className="font-medium text-slate-800">{formatDateTime(payment.createdAt)}</span>
            </p>
            {payment.reversalReason ? (
              <p className="text-slate-500">
                Reversal reason:{' '}
                <span className="font-medium text-slate-800">{payment.reversalReason}</span>
              </p>
            ) : null}
            {payment.replacementTransactionNo ? (
              <p className="text-slate-500">
                Replaced by:{' '}
                <span className="font-medium text-slate-800">{payment.replacementTransactionNo}</span>
              </p>
            ) : null}
          </div>
          {payment.remarks ? (
            <p className="mt-3 border-t border-slate-100 pt-3 text-slate-500">
              Remarks: <span className="text-slate-800">{payment.remarks}</span>
            </p>
          ) : null}
        </div>

        {payment.receiptId ? (
          <Link
            to={`/receipts/${payment.receiptId}`}
            className="inline-flex items-center gap-2 text-sm font-medium text-indigo-600 hover:text-indigo-700"
          >
            <FileText className="h-4 w-4" />
            Open receipt {payment.receiptNo}
          </Link>
        ) : null}
      </div>
    </Modal>
  );
}

function Detail({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof UserRound;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
        <p className="truncate text-sm font-medium text-slate-800">{value}</p>
        {sub ? <p className="truncate text-xs text-slate-400">{sub}</p> : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Reverse                                                                    */
/* -------------------------------------------------------------------------- */

export function ReversePaymentModal({
  payment,
  open,
  onClose,
  onDone,
}: {
  payment: Payment | null;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    if (!payment) return;
    if (reason.trim().length < 5) {
      setError('Please provide a detailed reason (at least 5 characters).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api(`/payments/${payment.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      toast.success('Payment reversed', `${payment.transactionNo} was reversed and the receipt voided.`);
      onDone();
      onClose();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      toast.error('Could not reverse payment', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Reverse payment"
      description="This voids the payment and its receipt. Nothing is deleted."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="danger" onClick={submit} loading={saving}>
            Reverse payment
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Reversing <strong>{payment?.transactionNo}</strong> ({payment ? <Money value={payment.amountPaisa} /> : null})
            reduces the student&apos;s paid balance. This action is audited and cannot be undone.
          </p>
        </div>
        <Field label="Reason" required error={error} htmlFor="reverse-reason">
          <Textarea
            id="reverse-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Explain why this payment is being reversed…"
            autoFocus
          />
        </Field>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Correct                                                                    */
/* -------------------------------------------------------------------------- */

export function CorrectPaymentModal({
  payment,
  open,
  onClose,
  onDone,
}: {
  payment: Payment | null;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const { bootstrap } = useAuth();
  const [paymentDate, setPaymentDate] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [sessionConfirmed, setSessionConfirmed] = useState(false);
  const correctionKey = useRef('');

  useEffect(() => {
    if (!open || !payment) return;
    setPaymentDate(payment.paymentDate);
    setAmount((payment.amountPaisa / 100).toFixed(2));
    setMethod(payment.method);
    setReference(payment.reference ?? '');
    setRemarks(payment.remarks ?? '');
    setReason('');
    setError(null);
    setDuplicate(null);
    setReviewing(false);
    setSessionConfirmed(false);
    correctionKey.current = `correction-${payment.id}-${window.crypto.randomUUID()}`;
  }, [open, payment]);

  const targetSession = bootstrap?.sessions.find(
    (session) => session.startDate <= paymentDate && session.endDate >= paymentDate,
  );
  const sessionChanged = Boolean(payment && (targetSession?.id ?? null) !== (payment.sessionId ?? null));

  const submit = async (confirmDuplicate = false) => {
    if (!payment) return;
    if (reason.trim().length < 5) {
      setError('Please provide a detailed reason (at least 5 characters).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api(`/payments/${payment.id}/correct`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: payment.studentId,
          classId: payment.classId,
          paymentDate,
          amount,
          method,
          reference: reference.trim() || null,
          remarks: remarks.trim() || null,
          idempotencyKey: correctionKey.current,
          reason: reason.trim(),
          confirmDuplicate,
        }),
      });
      toast.success('Payment corrected', 'The original was voided and a replacement payment created.');
      onDone();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'POSSIBLE_DUPLICATE') {
        setDuplicate(err.message);
      } else {
        const message = errorDetails(err);
        setError(message);
        toast.error('Could not correct payment', message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Correct payment"
      description={`Replace ${payment?.transactionNo ?? ''} with a corrected entry.`}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={() => {
            if (reviewing) { setReviewing(false); setSessionConfirmed(false); setDuplicate(null); setError(null); }
            else onClose();
          }} disabled={saving}>
            {reviewing ? 'Back' : 'Cancel'}
          </Button>
          <Button
            variant={duplicate ? 'danger' : 'primary'}
            disabled={reviewing && sessionChanged && !sessionConfirmed}
            onClick={() => {
              if (reviewing) return submit(Boolean(duplicate));
              if (reason.trim().length < 5) { setError('Please provide a detailed reason (at least 5 characters).'); return; }
              if (!paymentDate || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
                setError('Enter a valid payment date and amount.'); return;
              }
              setError(null);
              setReviewing(true);
            }}
            loading={saving}
          >
            {reviewing ? (duplicate ? 'Confirm duplicate & correct' : 'Confirm correction') : 'Review correction'}
          </Button>
        </>
      }
    >
      {reviewing && payment ? <div className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-3">
            <p className="mb-2 font-semibold text-slate-900">Original</p>
            <p>{formatDate(payment.paymentDate)} · <Money value={payment.amountPaisa} /></p>
            <p>{payment.methodLabel} · {payment.sessionName ?? 'No session'}</p>
            <p className="break-words text-slate-500">{payment.reference || 'No reference'} · {payment.remarks || 'No remarks'}</p>
          </div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
            <p className="mb-2 font-semibold text-slate-900">Corrected</p>
            <p>{formatDate(paymentDate)} · <Money value={Math.round(Number(amount) * 100)} /></p>
            <p>{bootstrap?.paymentMethods.find((item) => item.value === method)?.label ?? paymentMethodLabel(method)} · {targetSession?.name ?? 'No session'}</p>
            <p className="break-words text-slate-500">{reference || 'No reference'} · {remarks || 'No remarks'}</p>
          </div>
        </div>
        <p><strong>Reason:</strong> {reason}</p>
        {sessionChanged ? <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-amber-900">
          <input type="checkbox" checked={sessionConfirmed} onChange={(event) => setSessionConfirmed(event.target.checked)} />
          Confirm that this correction changes the academic session.
        </label> : null}
        {duplicate ? <p className="text-amber-700">A similar payment exists. Confirm only if this is a separate payment.</p> : null}
        {error ? <p className="text-rose-600">{error}</p> : null}
        <p className="text-xs text-slate-500">The original receipt will be voided and a replacement will be issued.</p>
      </div> : <div className="space-y-4">
        {duplicate ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">Possible duplicate</p>
              <p className="mt-0.5 text-xs">{duplicate}</p>
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Payment date" required htmlFor="correct-date">
            <Input
              id="correct-date"
              type="date"
              value={paymentDate}
              onChange={(event) => setPaymentDate(event.target.value)}
            />
          </Field>
          <Field label="Amount (Rs)" required htmlFor="correct-amount">
            <Input
              id="correct-amount"
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </Field>
          <Field label="Method" htmlFor="correct-method">
            <Select
              id="correct-method"
              value={method}
              onChange={(event) => setMethod(event.target.value)}
            >
              {(bootstrap?.paymentMethods?.length
                ? bootstrap.paymentMethods
                : [
                    { value: 'cash', label: 'Cash' },
                    { value: 'bank', label: 'Bank Transfer' },
                    { value: 'easypaisa', label: 'EasyPaisa' },
                    { value: 'online', label: 'Online' },
                    { value: 'other', label: 'Other' },
                  ]
              ).map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
              {method &&
              !(bootstrap?.paymentMethods ?? []).some((item) => item.value === method) ? (
                <option value={method}>{paymentMethodLabel(method)}</option>
              ) : null}
            </Select>
          </Field>
          <Field label="Reference" htmlFor="correct-reference">
            <Input
              id="correct-reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="Cheque / transaction reference"
            />
          </Field>
        </div>

        <Field label="Remarks" htmlFor="correct-remarks">
          <Input
            id="correct-remarks"
            value={remarks}
            onChange={(event) => setRemarks(event.target.value)}
            placeholder="Optional remarks"
          />
        </Field>

        <Field label="Correction reason" required error={error} htmlFor="correct-reason">
          <Textarea
            id="correct-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Explain what was wrong and what is being corrected…"
          />
        </Field>

        <div className="rounded-xl bg-slate-50 px-3.5 py-3 text-xs text-slate-500">
          The original payment will be marked <Badge tone="amber">Corrected</Badge> and its receipt
          voided. A new payment and receipt are created and linked for full traceability.
        </div>
      </div>}
    </Modal>
  );
}
