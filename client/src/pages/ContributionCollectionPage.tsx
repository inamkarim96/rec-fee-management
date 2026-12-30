import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Bus,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  Download,
  GraduationCap,
  ReceiptText,
  Search,
  SlidersHorizontal,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import { api, ApiError, downloadFile, errorDetails, qs, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  amountInWords,
  cx,
  formatDate,
  formatDateTime,
  formatMoney,
  monthLabel,
  paymentMethodLabel,
} from '../lib/format';
import type {
  ClassInfo,
  FinancialsResponse,
  Paged,
  Payment,
  PaymentCreateResult,
} from '../lib/types';
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Money,
  NumericInput,
  PageHeader,
  Panel,
  Select,
  StatusBadge,
} from '../components/ui';
import StudentPicker, { type StudentOption } from '../components/StudentPicker';

const FALLBACK_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank Transfer' },
  { value: 'easypaisa', label: 'EasyPaisa' },
  { value: 'online', label: 'Online' },
  { value: 'other', label: 'Other' },
];

function fullDayDateLabel(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const [year, month, day] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function useIsPhone() {
  const [isPhone, setIsPhone] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false,
  );
  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)');
    const onChange = () => setIsPhone(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    window.addEventListener('resize', onChange);
    return () => {
      media.removeEventListener('change', onChange);
      window.removeEventListener('resize', onChange);
    };
  }, []);
  return isPhone;
}

function StepTitle({ step, children }: { step: number; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white sm:h-10 sm:w-10 sm:text-base">
        {step}
      </span>
      <span>{children}</span>
    </span>
  );
}

function MobileCollapse({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="min-w-0">
          <span className="section-title block">{title}</span>
          {subtitle ? <span className="mt-0.5 block text-sm text-muted">{subtitle}</span> : null}
        </span>
        <ChevronDown
          className={cx(
            'h-5 w-5 shrink-0 text-muted transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>
      {open ? <div className="border-t border-line">{children}</div> : null}
    </section>
  );
}

function SearchableClassSelect({
  classes,
  value,
  onChange,
  disabled,
}: {
  classes: ClassInfo[];
  value: number | null;
  onChange: (classId: number | null) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === value) ?? null,
    [classes, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.code && c.code.toLowerCase().includes(q)),
    );
  }, [classes, query]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setHighlight(0);
      window.setTimeout(() => inputRef.current?.focus(), 15);
    }
  }, [open]);

  const selectClass = (klass: ClassInfo) => {
    onChange(klass.id);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        id="collection-class"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="input flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:bg-slate-50"
      >
        <span className="flex items-center gap-2 truncate">
          <GraduationCap className="h-5 w-5 shrink-0 text-muted" />
          <span className={selectedClass ? 'font-medium text-ink' : 'text-slate-400'}>
            {selectedClass ? selectedClass.name : 'Select a class…'}
          </span>
          {selectedClass?.code ? (
            <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-sm text-muted">
              {selectedClass.code}
            </span>
          ) : null}
        </span>
        <ChevronDown className="h-5 w-5 shrink-0 text-muted" />
      </button>

      {open && !disabled ? (
        <div className="absolute z-30 mt-1.5 w-full max-h-[min(60dvh,22rem)] overflow-hidden rounded-xl border border-line bg-white shadow-float">
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search className="h-5 w-5 shrink-0 text-muted" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setHighlight(0);
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  setHighlight((v) => Math.min(Math.max(0, filtered.length - 1), v + 1));
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  setHighlight((v) => Math.max(0, v - 1));
                } else if (event.key === 'Enter' && filtered[highlight]) {
                  event.preventDefault();
                  selectClass(filtered[highlight]);
                } else if (event.key === 'Escape') {
                  setOpen(false);
                  setQuery('');
                }
              }}
              placeholder="Filter classes (e.g. Class 3)…"
              className="h-12 flex-1 border-0 bg-transparent text-base outline-none placeholder:text-slate-400"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-slate-100 hover:text-ink"
                aria-label="Clear class search"
              >
                <X className="h-5 w-5" />
              </button>
            ) : null}
          </div>
          <div role="listbox" className="max-h-[min(60dvh,19rem)] overflow-y-auto overscroll-contain p-1">
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-sm text-muted">No matching classes.</p>
            ) : (
              filtered.map((klass, index) => (
                <button
                  key={klass.id}
                  type="button"
                  role="option"
                  aria-selected={klass.id === value}
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => selectClass(klass)}
                  className={cx(
                    'flex min-h-12 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition',
                    index === highlight ? 'bg-primary-soft text-ink' : 'hover:bg-slate-50',
                  )}
                >
                  <span className="font-medium">{klass.name}</span>
                  <span className="flex items-center gap-2">
                    {klass.code ? (
                      <span className="font-mono text-sm text-muted">{klass.code}</span>
                    ) : null}
                    {klass.id === value ? <Check className="h-4 w-4 text-primary" /> : null}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function ContributionCollectionPage() {
  const { bootstrap, user, has } = useAuth();
  const toast = useToast();
  const isPhone = useIsPhone();
  const [searchParams] = useSearchParams();
  const initialStudentId = Number(searchParams.get('studentId') ?? '') || null;
  const initialClassId = Number(searchParams.get('classId') ?? '') || null;

  const [selected, setSelected] = useState<StudentOption | null>(null);
  const [selectedClassId, setSelectedClassId] = useState<number | null>(initialClassId);
  const [fatherFilter, setFatherFilter] = useState('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileExtrasOpen, setMobileExtrasOpen] = useState(false);
  // Quick collection is used for transport fee collection, so the student search
  // starts limited to transport riders. The toggle below can still widen it.
  const [transportOnly, setTransportOnly] = useState(false);
  const [paymentDate, setPaymentDate] = useState(bootstrap?.today ?? '');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [editingTransport, setEditingTransport] = useState(false);
  const [transportEnabledDraft, setTransportEnabledDraft] = useState(false);
  const [transportVanDraft, setTransportVanDraft] = useState('');
  const [transportFeeDraft, setTransportFeeDraft] = useState('');
  const [savingTransport, setSavingTransport] = useState(false);
  const [requireConfirm, setRequireConfirm] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<PaymentCreateResult | null>(null);
  const [duplicate, setDuplicate] = useState<{ message: string; payload: Record<string, unknown> } | null>(null);
  const [preloading, setPreloading] = useState(Boolean(initialStudentId));
  const [studentFocusKey, setStudentFocusKey] = useState(0);
  const [historyVersion, setHistoryVersion] = useState(0);

  const idempotencyRef = useRef(`pay-${window.crypto.randomUUID()}`);
  const lastStudentRef = useRef<number | null>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  const activeClasses = useMemo(
    () => (bootstrap?.classes ?? []).filter((item) => item.active),
    [bootstrap?.classes],
  );
  const activeMethods = useMemo(
    () => (bootstrap?.paymentMethods?.length ? bootstrap.paymentMethods : FALLBACK_METHODS),
    [bootstrap?.paymentMethods],
  );

  useEffect(() => {
    if (!activeMethods.some((item) => item.value === method)) {
      const preferred = bootstrap?.defaultPaymentMethod;
      const next =
        preferred && activeMethods.some((item) => item.value === preferred)
          ? preferred
          : activeMethods[0]?.value ?? 'cash';
      setMethod(next);
    }
  }, [activeMethods, bootstrap?.defaultPaymentMethod, method]);

  useEffect(() => {
    if (bootstrap?.defaultPaymentMethod && method === 'cash') {
      if (activeMethods.some((item) => item.value === bootstrap.defaultPaymentMethod)) {
        setMethod(bootstrap.defaultPaymentMethod);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap?.defaultPaymentMethod]);

  useEffect(() => {
    if (bootstrap?.today && !paymentDate) {
      setPaymentDate(bootstrap.today);
    }
  }, [bootstrap?.today, paymentDate]);

  useEffect(() => {
    if (!initialStudentId || selected) {
      setPreloading(false);
      return;
    }
    let cancelled = false;
    api<FinancialsResponse>(`/students/${initialStudentId}/financials`)
      .then((data) => {
        if (cancelled) return;
        setSelectedClassId(data.student.classId);
        setSelected({
          id: data.student.id,
          registrationNo: data.student.registrationNo,
          name: data.student.name,
          fatherName: data.student.fatherName,
          status: data.student.status,
          classId: data.student.classId,
          className: data.student.className,
        });
      })
      .catch(() => {
        // Picker remains available if deep link is invalid.
      })
      .finally(() => {
        if (!cancelled) setPreloading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialStudentId, selected]);

  const recentCollections = useApi<Paged<Payment>>(
    has('payments.create') && paymentDate
      ? `/payments${qs({ date: paymentDate, page: 1, pageSize: 8 })}`
      : null,
    [paymentDate, historyVersion],
  );

  const { data: financialData, loading: financialLoading, refetch: refetchFinancials } =
    useApi<FinancialsResponse>(
      selected && paymentDate
        ? `/students/${selected.id}/financials?date=${paymentDate}`
        : selected
          ? `/students/${selected.id}/financials`
          : null,
      [selected?.id, paymentDate],
    );

  useEffect(() => {
    if (!financialData) return;
    const tc = financialData.financials.transportConfig;
    setTransportEnabledDraft(tc ? tc.enabled : Boolean(financialData.student.transportEnabled));
    const currentVanId = tc?.vanId ?? financialData.student.vanId ?? null;
    setTransportVanDraft(currentVanId ? String(currentVanId) : '');
    const custom = tc?.customFeePaisa ?? financialData.student.transportFeePaisa ?? null;
    setTransportFeeDraft(custom && custom > 0 ? (custom / 100).toFixed(2) : '');
  }, [financialData]);

  useEffect(() => {
    if (!selected || !financialData) return;
    if (lastStudentRef.current === selected.id) return;
    lastStudentRef.current = selected.id;
    window.setTimeout(() => {
      amountInputRef.current?.focus();
    }, 30);
  }, [selected, financialData]);

  const prepareNextEntry = (keepClassAndDate = true) => {
    setError(null);
    setSelected(null);
    setFatherFilter('');
    setAmount('');
    setReference('');
    setRemarks('');
    setMobileExtrasOpen(false);
    setEditingTransport(false);
    setTransportEnabledDraft(false);
    setTransportVanDraft('');
    setTransportFeeDraft('');
    setPendingConfirm(null);
    setDuplicate(null);
    lastStudentRef.current = null;
    idempotencyRef.current = `pay-${window.crypto.randomUUID()}`;
    if (!keepClassAndDate) {
      setSelectedClassId(null);
      setTransportOnly(false);
      setMethod('cash');
      setPaymentDate(bootstrap?.today ?? '');
    }
    setStudentFocusKey((k) => k + 1);
  };

  // On phones the confirmation appears at the top of the page; bring it into view.
  useEffect(() => {
    if (result && isPhone) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [result, isPhone]);

  const handleClassChange = (classId: number | null) => {
    setSelectedClassId(classId);
    setSelected(null);
    setFatherFilter('');
    setAmount('');
    setError(null);
    lastStudentRef.current = null;
    setStudentFocusKey((k) => k + 1);
  };

  const saveQuickTransport = async () => {
    if (!selected) return;
    setSavingTransport(true);
    try {
      const feeValue = transportEnabledDraft && transportFeeDraft.trim() ? transportFeeDraft.trim() : null;
      await api(`/students/${selected.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          transportEnabled: transportEnabledDraft,
          vanId: transportEnabledDraft && transportVanDraft ? Number(transportVanDraft) : null,
          transportFee: feeValue,
        }),
      });
      setSelected((prev) =>
        prev
          ? {
            ...prev,
            transportEnabled: transportEnabledDraft,
            transportFeePaisa: feeValue ? Math.round(Number(feeValue) * 100) : null,
          }
          : prev,
      );
      setEditingTransport(false);
      lastStudentRef.current = null;
      await refetchFinancials();
      toast.success(
        transportEnabledDraft ? 'Transport enabled' : 'Transport disabled',
        `${selected.name}'s contribution obligations were recalculated.`,
      );
    } catch (err) {
      toast.error('Could not update transport', errorDetails(err));
    } finally {
      setSavingTransport(false);
    }
  };

  const executePayment = async (payload: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    try {
      const created = await api<PaymentCreateResult>('/payments', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setResult(created);
      setDuplicate(null);
      setPendingConfirm(null);
      setHistoryVersion((version) => version + 1);
      toast.success(
        created.duplicate ? 'Payment already recorded' : 'Payment recorded',
        `${created.payment.transactionNo} · ${created.receipt.receiptNo} · ${formatMoney(created.payment.amountPaisa)}`,
      );
      // Clear the entry screen for the next collection while keeping date/class ready.
      prepareNextEntry(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'POSSIBLE_DUPLICATE') {
        setDuplicate({ message: err.message, payload: { ...payload, confirmDuplicate: true } });
      } else {
        const message = errorDetails(err);
        setError(message);
        toast.error('Could not record payment', message);
      }
    } finally {
      setSaving(false);
    }
  };

  const submit = async (confirmDuplicate = false) => {
    if (!selected) {
      setError('Search and select a student from the suggestions.');
      return;
    }
    if (!selected.classId && !financialData?.classOnDate?.id && !selectedClassId) {
      setError('This student has no class assigned. Select a class first.');
      return;
    }
    if (!paymentDate) {
      setError('Select the payment date.');
      return;
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Enter a payment amount greater than zero.');
      return;
    }
    const effectiveClassId =
      financialData?.classOnDate?.id ?? selected.classId ?? selectedClassId;
    const payload = {
      studentId: selected.id,
      classId: effectiveClassId,
      paymentDate,
      amount: numericAmount.toFixed(2),
      method,
      reference: reference.trim() || null,
      remarks: remarks.trim() || null,
      idempotencyKey: idempotencyRef.current,
      confirmDuplicate,
    };

    if (requireConfirm && !confirmDuplicate) {
      setPendingConfirm(payload);
      return;
    }
    await executePayment(payload);
  };

  const confirmDuplicate = async () => {
    if (!duplicate) return;
    await executePayment(duplicate.payload);
  };

  const financials = financialData?.financials;
  const currentObligation = financials?.currentMonthObligation;
  const activeSessionName =
    financialData?.session?.name ?? bootstrap?.currentSession?.name ?? 'Current Session';
  const selectedClass =
    activeClasses.find((klass) => klass.id === selectedClassId) ?? null;
  const currentMonthOverpaidPaisa = financials?.currentMonthOverpaidPaisa ?? 0;
  const hasMonthOverpayment = currentMonthOverpaidPaisa > 0;
  const remainingPaisa = hasMonthOverpayment
    ? currentMonthOverpaidPaisa
    : Math.max(0, financials?.outstandingPaisa ?? 0);
  const remainingIsDue = !hasMonthOverpayment && (financials?.outstandingPaisa ?? 0) > 0;
  const remainingToneClass = remainingIsDue ? 'text-due' : 'text-emerald-700';

  const filterSummary = [
    paymentDate
      ? paymentDate === bootstrap?.today
        ? `Today (${formatDate(paymentDate)})`
        : formatDate(paymentDate)
      : 'No date',
    selectedClass ? selectedClass.name : 'All classes',
    fatherFilter.trim() ? `Father: ${fatherFilter.trim()}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const paymentDateField = (
    <Field
      label="Payment date"
      required
      htmlFor="payment-date"
      hint={isPhone ? undefined : fullDayDateLabel(paymentDate) || 'Defaults to today'}
    >
      <Input
        id="payment-date"
        type="date"
        value={paymentDate}
        max={bootstrap?.today}
        onChange={(event) => setPaymentDate(event.target.value)}
        disabled={saving}
      />
    </Field>
  );

  const classFilterField = (
    <Field
      label="Class filter"
      htmlFor="collection-class"
      hint={isPhone ? undefined : 'Optional'}
    >
      <SearchableClassSelect
        classes={activeClasses}
        value={selectedClassId}
        onChange={handleClassChange}
        disabled={saving}
      />
    </Field>
  );

  const studentSearchField = (
    <Field
      label="Student search"
      className="min-w-0"
      required
      htmlFor="student-autocomplete"
      hint={
        isPhone ? (
          preloading ? (
            'Loading student…'
          ) : undefined
        ) : preloading ? (
          'Loading student…'
        ) : selectedClassId ? (
          transportOnly ? (
            'Only transport students are listed — by name, reg. no, or father’s name'
          ) : (
            'Search by name, reg. no, or father’s name'
          )
        ) : (
          'Tap to search all students by name or registration number'
        )
      }
    >
      <StudentPicker
        id="student-autocomplete"
        value={selected}
        onChange={(student) => {
          setSelected(student);
          setEditingTransport(false);
          setMobileExtrasOpen(false);
          setError(null);
          if (!student) {
            setAmount('');
            lastStudentRef.current = null;
          }
        }}
        classId={selectedClassId}
        sessionId={bootstrap?.currentSession?.id}
        fatherName={fatherFilter}
        activeSessionOnly
        transportOnly={transportOnly}
        disabled={saving}
        autoFocus
        focusKey={studentFocusKey}
        placeholder={
          selectedClassId
            ? transportOnly
              ? 'Search transport students…'
              : 'Type student name or registration no…'
            : 'Type student name or registration no…'
        }
      />
    </Field>
  );

  const fatherField = (
    <Field
      label="Father’s name"
      htmlFor="father-filter"
      hint={isPhone ? undefined : 'Optional filter'}
    >
      <Input
        id="father-filter"
        value={fatherFilter}
        onChange={(event) => setFatherFilter(event.target.value)}
        placeholder="Optional father’s name…"
        disabled={saving || Boolean(selected)}
      />
    </Field>
  );

  const referenceField = (
    <Field label="Reference (optional)" htmlFor="payment-reference">
      <Input
        id="payment-reference"
        value={reference}
        onChange={(event) => setReference(event.target.value)}
        placeholder="Cheque / bank transaction ref"
        disabled={saving}
      />
    </Field>
  );

  const remarksField = (
    <Field label="Remarks (optional)" htmlFor="payment-remarks">
      <Input
        id="payment-remarks"
        value={remarks}
        onChange={(event) => setRemarks(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && selected && !saving) {
            event.preventDefault();
            submit(false);
          }
        }}
        placeholder="Optional remarks"
        disabled={saving}
      />
    </Field>
  );

  const recentCollectionsBody =
    recentCollections.loading && !recentCollections.data ? (
      <p className="px-5 py-6 text-center text-sm text-muted">
        Loading recent collections…
      </p>
    ) : recentCollections.error ? (
      <p className="px-5 py-6 text-center text-sm text-rose-600">
        {recentCollections.error}
      </p>
    ) : recentCollections.data && recentCollections.data.rows.length > 0 ? (
      <div className="divide-y divide-line">
        {recentCollections.data.rows.map((payment) => (
          <div
            key={payment.id}
            className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
          >
            <div className="min-w-0">
              <p className="truncate text-base font-medium text-ink">
                {payment.studentName}
              </p>
              <p className="truncate text-sm text-muted">
                <span className="font-mono">{payment.registrationNo}</span> ·{' '}
                {payment.className} · {formatDateTime(payment.createdAt)}
              </p>
              <p className="truncate font-mono text-sm text-muted">
                {payment.transactionNo}
                {payment.receiptNo ? ` · ${payment.receiptNo}` : ''}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <div className="flex items-center gap-1.5">
                <Money value={payment.amountPaisa} className="text-base" />
                <StatusBadge status={payment.status} />
              </div>
              {payment.receiptId && has('receipts.view') ? (
                <Link
                  to={`/receipts/${payment.receiptId}`}
                  className="inline-flex min-h-12 items-center gap-1.5 text-sm font-semibold text-primary hover:text-primary-hover hover:underline"
                >
                  <ReceiptText className="h-4 w-4" /> Receipt
                </Link>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    ) : (
      <p className="px-5 py-6 text-center text-sm text-muted">
        No payments recorded{paymentDate ? ` on ${formatDate(paymentDate)}` : ''} yet.
      </p>
    );

  const recentPaymentsBody = financialData ? (
    financialData.recentPayments.length === 0 ? (
      <p className="px-5 py-6 text-center text-sm text-muted">
        No payments recorded yet.
      </p>
    ) : (
      <div className="divide-y divide-line">
        {financialData.recentPayments.map((payment) => (
          <div
            key={payment.id}
            className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
          >
            <div className="min-w-0">
              <p className="truncate font-mono text-sm font-medium text-slate-700">
                {payment.transactionNo}
                {payment.receiptNo ? (
                  <span className="ml-1.5 font-normal text-muted">
                    · {payment.receiptNo}
                  </span>
                ) : null}
              </p>
              <p className="break-words text-sm text-muted">
                {formatDate(payment.paymentDate)} · {paymentMethodLabel(payment.method)} ·{' '}
                {payment.enteredByName}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Money value={payment.amountPaisa} className="text-base" />
              <StatusBadge status={payment.status} />
            </div>
          </div>
        ))}
      </div>
    )
  ) : null;

  const fastTips = (
    <ul className="space-y-3 text-sm leading-relaxed text-slate-600">
      <li className="flex gap-2.5">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        After submitting, the student &amp; amount clear automatically while keeping the
        class and date ready for the next student.
      </li>
      <li className="flex gap-2.5">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        Multiple partial payments on the same day or across Monday/Thursday sessions are
        stored as separate receipted transactions.
      </li>
      <li className="flex gap-2.5">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        Every transaction records your collector ID, payment date, entry timestamp, and
        academic session.
      </li>
      {has('reports.export') ? (
        <li className="flex gap-2.5">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          Daily, monthly, and class-wise reports update immediately after each payment.
        </li>
      ) : null}
    </ul>
  );

  return (
    <div className="pb-6 lg:pb-0">
      {!isPhone ? (
        <PageHeader
          title="Collect fee"
          subtitle="Choose a student, enter the payment, then check the balance and save."
        />
      ) : null}

      {result ? (
        <SuccessPanel
          result={result}
          onDismiss={() => setResult(null)}
        />
      ) : null}

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="min-w-0 space-y-5">
          <Panel
            className="relative z-10 min-w-0 !overflow-visible"
            title={<StepTitle step={1}>Choose student</StepTitle>}
            subtitle={
              isPhone
                ? undefined
                : selected
                  ? `Selected ${selected.name} (${selected.registrationNo})`
                  : 'Set the payment date and optional filters, then search for a student.'
            }
            action={
              isPhone ? undefined : (
                <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                  {user ? (
                    <Badge tone="slate" className="max-w-full">
                      <span className="truncate">Collector: {user.fullName}</span>
                    </Badge>
                  ) : null}
                  {selected ? (
                    <Badge tone="indigo">
                      <UserRound className="h-4 w-4" /> {selected.registrationNo}
                    </Badge>
                  ) : null}
                </div>
              )
            }
          >
            <div className="min-w-0 space-y-4">
              {isPhone ? (
                <>
                  {studentSearchField}
                  <div>
                    <button
                      type="button"
                      onClick={() => setMobileFiltersOpen((value) => !value)}
                      aria-expanded={mobileFiltersOpen}
                      className="flex min-h-14 w-full items-center justify-between gap-2 rounded-xl border border-line bg-slate-50 px-3.5 py-2.5 text-left"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <SlidersHorizontal className="h-4 w-4 shrink-0 text-muted" />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-ink">
                            Date &amp; class filters
                          </span>
                          <span className="block truncate text-sm text-muted">
                            {filterSummary}
                          </span>
                        </span>
                      </span>
                      <ChevronDown
                        className={cx(
                          'h-5 w-5 shrink-0 text-muted transition-transform',
                          mobileFiltersOpen && 'rotate-180',
                        )}
                      />
                    </button>
                    {mobileFiltersOpen ? (
                      <div className="mt-3 grid gap-4 rounded-xl border border-line bg-white p-3.5">
                        {paymentDateField}
                        {classFilterField}
                        {fatherField}
                      </div>
                    ) : null}
                  </div>
                </>
              ) : (
                <>
                  <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                    {paymentDateField}
                    {classFilterField}
                  </div>
                  <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)]">
                    {studentSearchField}
                    {fatherField}
                  </div>
                </>
              )}

              {!selected ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-slate-50 px-3.5 py-2.5">
                  <label className="flex min-h-12 cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={transportOnly}
                      onChange={(event) => setTransportOnly(event.target.checked)}
                      className="h-5 w-5 rounded border-slate-300 text-primary focus:ring-primary"
                    />
                    <Bus className="h-4 w-4 text-sky-700" />
                    Transport students only
                  </label>
                  {!isPhone ? (
                    <span className="text-sm text-muted">
                      {transportOnly
                        ? 'Listing only students who opted in to transport'
                        : selectedClassId
                          ? 'Showing all active students in the selected class'
                          : 'Showing all active students'}
                    </span>
                  ) : null}
                </div>
              ) : null}

              {selected && financialLoading && !financialData ? (
                <p className="rounded-xl border border-line bg-slate-50 py-6 text-center text-sm text-muted">
                  Loading student record…
                </p>
              ) : null}

              {selected && financialData ? (
                <div className="rounded-xl border border-primary/20 bg-primary-soft/40 p-3 sm:p-4">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words text-base font-semibold text-ink">
                        {financialData.student.name}{' '}
                        <span className="break-all font-mono text-sm font-normal text-muted">
                          ({financialData.student.registrationNo})
                        </span>
                      </p>
                      <p className="break-words text-sm text-slate-600">
                        Father: {financialData.student.fatherName} · Class:{' '}
                        {financialData.classOnDate?.name ?? financialData.student.className ?? '—'} ·{' '}
                        {activeSessionName}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {financialData.financials.transportConfig ? (
                        <Badge
                          tone={
                            financialData.financials.transportConfig.enabled &&
                              !financialData.financials.transportConfig.isExempt
                              ? 'sky'
                              : 'slate'
                          }
                        >
                          <Bus className="h-4 w-4" />
                          {financialData.financials.transportConfig.isExempt
                            ? 'Transport exempt'
                            : financialData.financials.transportConfig.enabled
                              ? `${financialData.financials.transportConfig.vanCode
                                ? `${financialData.financials.transportConfig.vanCode} · `
                                : ''
                              }Transport ${formatMoney(financialData.financials.transportConfig.effectiveRatePaisa)}/mo`
                              : 'No transport'}
                        </Badge>
                      ) : null}
                      <StatusBadge status={financialData.financials.status} />
                    </div>
                  </div>

                  {financialData.classOnDate &&
                    financialData.student.classId &&
                    financialData.classOnDate.id !== financialData.student.classId ? (
                    <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                      On {formatDate(paymentDate)}, this student was enrolled in{' '}
                      <strong>{financialData.classOnDate.name}</strong>. The payment will be recorded
                      under {financialData.classOnDate.name}.
                    </p>
                  ) : null}

                  <div className="mt-3 hidden grid-cols-2 gap-2.5 text-sm sm:grid sm:grid-cols-4">
                    {bootstrap?.tuitionFeeEnabled !== false ? (
                      <div className="rounded-xl border border-line/70 bg-white px-3 py-2.5">
                        <p className="text-sm font-medium text-muted">
                          Tuition ({monthLabel(financialData.currentPeriod).split(' ')[0]})
                        </p>
                        <p className="mt-0.5 font-semibold text-ink">
                          {formatMoney(
                            financialData.financials.currentMonthTuitionPaisa ??
                            financialData.financials.currentMonthExpectedPaisa,
                          )}
                        </p>
                      </div>
                    ) : null}
                    <div className="rounded-xl border border-line/70 bg-white px-3 py-2.5">
                      <p className="text-sm font-medium text-muted">
                        Transport ({monthLabel(financialData.currentPeriod).split(' ')[0]})
                      </p>
                      <p className="mt-0.5 font-semibold text-sky-700">
                        {formatMoney(financialData.financials.currentMonthTransportPaisa ?? 0)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-line/70 bg-white px-3 py-2.5">
                      <p className="text-sm font-medium text-muted">Previously paid</p>
                      <p className="mt-0.5 font-semibold text-emerald-700">
                        {formatMoney(financialData.financials.paidPaisa)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-line/70 bg-white px-3 py-2.5">
                      <p className="text-sm font-medium text-muted">
                        {(financialData.financials.currentMonthOverpaidPaisa ?? 0) > 0
                          ? 'Month overpayment'
                          : 'Total remaining'}
                      </p>
                      <p
                        className={`mt-0.5 font-semibold ${(financialData.financials.currentMonthOverpaidPaisa ?? 0) <= 0 &&
                            financialData.financials.outstandingPaisa > 0
                            ? 'text-due'
                            : 'text-emerald-700'
                          }`}
                      >
                        {formatMoney(
                          (financialData.financials.currentMonthOverpaidPaisa ?? 0) > 0
                            ? financialData.financials.currentMonthOverpaidPaisa ?? 0
                            : Math.max(0, financialData.financials.outstandingPaisa),
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-line/70 bg-white px-3 py-2.5 text-sm sm:hidden">
                    <span className="font-medium text-muted">
                      {hasMonthOverpayment ? 'Month overpayment' : 'Total remaining'}
                    </span>
                    <span className={cx('font-semibold tabular-nums', remainingToneClass)}>
                      {formatMoney(remainingPaisa)}
                    </span>
                  </div>

                  {has('students.manage') ? (
                    <div className="mt-3 border-t border-primary/15 pt-3">
                      {!editingTransport ? (
                        <div className="flex flex-wrap items-center justify-end gap-2 text-sm sm:justify-between">
                          <span className="hidden text-slate-600 sm:inline">
                            {financialData.financials.transportConfig?.enabled
                              ? `Transport active (${financialData.financials.transportConfig.vanName
                                ? `${financialData.financials.transportConfig.vanCode} ${financialData.financials.transportConfig.vanName} · `
                                : ''
                              }${financialData.financials.transportConfig.source === 'student_default'
                                ? 'custom student rate'
                                : financialData.financials.transportConfig.source === 'van'
                                  ? 'van rate'
                                  : financialData.financials.transportConfig.source === 'class'
                                    ? 'class rate'
                                    : financialData.financials.transportConfig.source === 'student'
                                      ? 'student override'
                                      : 'institution default'
                              })`
                              : 'Student does not use transport (not included in transport totals)'}
                          </span>
                          {has('students.manage') ? (
                            <button
                              type="button"
                              onClick={() => setEditingTransport(true)}
                              className="inline-flex min-h-12 items-center gap-1.5 rounded-lg px-2 font-semibold text-primary transition hover:bg-white hover:text-primary-hover hover:underline"
                            >
                              <Bus className="h-4 w-4" />
                              {financialData.financials.transportConfig?.enabled
                                ? 'Edit transport / van'
                                : 'Enable transport'}
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <div className="space-y-3 rounded-xl border border-line bg-white p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="flex min-h-12 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
                              <input
                                type="checkbox"
                                checked={transportEnabledDraft}
                                onChange={(event) => {
                                  const enabled = event.target.checked;
                                  setTransportEnabledDraft(enabled);
                                  if (!enabled) setTransportVanDraft('');
                                }}
                                className="h-5 w-5 rounded border-slate-300 text-primary"
                              />
                              Student uses transport
                            </label>
                            <span className="text-sm text-muted">
                              Default:{' '}
                              {formatMoney(
                                financialData.financials.transportConfig?.defaultRatePaisa ?? 0,
                              )}
                            </span>
                          </div>
                          <div className="grid min-w-0 gap-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto] sm:items-center">
                            <Select
                              value={transportVanDraft}
                              onChange={(event) => setTransportVanDraft(event.target.value)}
                              disabled={!transportEnabledDraft || savingTransport}
                              className="min-w-0"
                            >
                              <option value="">No van assigned</option>
                              {(bootstrap?.vans ?? [])
                                .filter(
                                  (van) => van.active || String(van.id) === transportVanDraft,
                                )
                                .map((van) => (
                                  <option key={van.id} value={van.id}>
                                    {van.code} — {van.name}
                                    {van.monthlyFeePaisa > 0
                                      ? ` (${formatMoney(van.monthlyFeePaisa)})`
                                      : ''}
                                  </option>
                                ))}
                            </Select>
                            <NumericInput
                              maxDigits={8}
                              value={transportFeeDraft}
                              onValueChange={setTransportFeeDraft}
                              disabled={!transportEnabledDraft || savingTransport}
                              placeholder="Custom Rs (blank = van/default)"
                              className="min-w-0"
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setEditingTransport(false)}
                              disabled={savingTransport}
                              className="w-full sm:w-auto"
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={saveQuickTransport}
                              loading={savingTransport}
                              className="w-full sm:w-auto"
                            >
                              Save
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </Panel>

          {!isPhone || selected ? (
            <Panel
              title={<StepTitle step={2}>Enter payment</StepTitle>}
              subtitle={
                isPhone
                  ? undefined
                  : 'Enter the amount and payment method. Reference and remarks are optional.'
              }
            >
              <div className="min-w-0 space-y-4">
                {!isPhone && !selected ? (
                  <p className="rounded-xl border border-line bg-slate-50 px-3.5 py-3 text-sm text-muted">
                    Choose a student in step 1 to enable the amount field.
                  </p>
                ) : null}

                <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
                  <Field
                    label="Amount received (Rs)"
                    required
                    error={error}
                    hint={
                      amount && Number(amount) > 0
                        ? amountInWords(Math.round(Number(amount) * 100))
                        : undefined
                    }
                    htmlFor="payment-amount"
                  >
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-medium text-muted">
                        Rs
                      </span>
                      <input
                        ref={amountInputRef}
                        id="payment-amount"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        enterKeyHint="done"
                        autoComplete="off"
                        value={amount}
                        onFocus={(event) => event.currentTarget.select()}
                        onChange={(event) => {
                          const digits = event.target.value
                            .replace(/[^0-9]/g, '')
                            .replace(/^0+(?=\d)/, '')
                            .slice(0, 8);
                          setAmount(digits);
                          if (error) setError(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && selected && !saving) {
                            event.preventDefault();
                            submit(false);
                          }
                        }}
                        className={cx('input pl-10 text-lg font-semibold', error && 'input-error')}
                        placeholder="Enter amount collected"
                        disabled={saving || !selected}
                      />
                    </div>
                  </Field>

                  <Field label="Payment method" htmlFor="payment-method">
                    <Select
                      id="payment-method"
                      value={method}
                      onChange={(event) => setMethod(event.target.value)}
                      disabled={saving}
                    >
                      {activeMethods.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>

                {financials ? (
                  <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 no-scrollbar sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAmount(
                          financials.outstandingPaisa > 0
                            ? (financials.outstandingPaisa / 100).toFixed(2)
                            : '',
                        );
                        if (
                          remarks === 'Transport contribution' ||
                          remarks === 'Tuition contribution'
                        )
                          setRemarks('');
                      }}
                      className="chip shrink-0"
                    >
                      <CircleDollarSign className="h-4 w-4" />
                      Use total remaining · {formatMoney(Math.max(0, financials.outstandingPaisa))}
                    </button>
                    {(financials.currentMonthTransportRemainingPaisa ?? 0) > 0 ||
                      (financials.transportRemainingPaisa ?? 0) > 0 ||
                      (financials.transportConfig?.enabled &&
                        (financials.transportConfig.effectiveRatePaisa ?? 0) > 0) ? (
                      <button
                        type="button"
                        onClick={() => {
                          const transportDue =
                            (financials.transportRemainingPaisa ?? 0) > 0
                              ? financials.transportRemainingPaisa!
                              : (financials.currentMonthTransportPaisa ?? 0) > 0
                                ? financials.currentMonthTransportPaisa!
                                : financials.transportConfig?.effectiveRatePaisa ?? 0;
                          if (transportDue > 0) {
                            setAmount((transportDue / 100).toFixed(2));
                            if (!remarks.trim() || remarks === 'Tuition contribution') {
                              setRemarks('Transport contribution');
                            }
                          }
                        }}
                        className="chip shrink-0 border-sky-200 bg-sky-50 text-sky-800 hover:border-sky-300 hover:text-sky-900"
                      >
                        <Bus className="h-4 w-4 text-sky-700" />
                        Use transport due{' '}
                        {formatMoney(
                          (financials.transportRemainingPaisa ?? 0) > 0
                            ? financials.transportRemainingPaisa!
                            : (financials.currentMonthTransportPaisa ?? 0) > 0
                              ? financials.currentMonthTransportPaisa!
                              : financials.transportConfig?.effectiveRatePaisa ?? 0,
                        )}
                      </button>
                    ) : null}
                    {bootstrap?.tuitionFeeEnabled !== false &&
                      (financials.tuitionRemainingPaisa ?? 0) > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAmount((financials.tuitionRemainingPaisa! / 100).toFixed(2));
                          if (!remarks.trim() || remarks === 'Transport contribution') {
                            setRemarks('Tuition contribution');
                          }
                        }}
                        className="chip shrink-0"
                      >
                        <GraduationCap className="h-4 w-4" />
                        Use tuition due · {formatMoney(financials.tuitionRemainingPaisa!)}
                      </button>
                    ) : null}
                    {financials.currentMonthRemainingPaisa !== undefined &&
                      financials.currentMonthRemainingPaisa > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAmount((financials.currentMonthRemainingPaisa! / 100).toFixed(2));
                          if (
                            remarks === 'Transport contribution' ||
                            remarks === 'Tuition contribution'
                          )
                            setRemarks('');
                        }}
                        className="chip shrink-0"
                      >
                        <CalendarDays className="h-4 w-4" />
                        Use this month due · {formatMoney(financials.currentMonthRemainingPaisa)}
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {isPhone ? (
                  <div className="overflow-hidden rounded-xl border border-line">
                    <button
                      type="button"
                      onClick={() => setMobileExtrasOpen((value) => !value)}
                      aria-expanded={mobileExtrasOpen}
                      className="flex min-h-12 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-ink">
                          Reference &amp; remarks <span className="font-normal text-muted">(optional)</span>
                        </span>
                        {!mobileExtrasOpen && (reference.trim() || remarks.trim()) ? (
                          <span className="mt-0.5 block truncate text-sm text-muted">
                            {[
                              reference.trim() ? `Ref: ${reference.trim()}` : '',
                              remarks.trim() ? `Note: ${remarks.trim()}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        ) : null}
                      </span>
                      <ChevronDown
                        className={cx(
                          'h-5 w-5 shrink-0 text-muted transition-transform',
                          mobileExtrasOpen && 'rotate-180',
                        )}
                      />
                    </button>
                    {mobileExtrasOpen ? (
                      <div className="grid gap-4 border-t border-line p-3.5">
                        {referenceField}
                        {remarksField}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                    {referenceField}
                    {remarksField}
                  </div>
                )}
              </div>
            </Panel>
          ) : null}

          {!isPhone || selected ? (
            <Panel
              title={<StepTitle step={3}>Check balance &amp; save</StepTitle>}
              subtitle={
                isPhone ? undefined : 'Review the balance, then confirm and submit the payment.'
              }
            >
              <div className="min-w-0 space-y-4">
                {!selected ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-slate-50 px-4 py-8 text-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-slate-500 ring-1 ring-line">
                      <UserRound className="h-6 w-6" />
                    </span>
                    <p className="mt-3 text-base font-medium text-ink">No student selected</p>
                    <p className="mt-1 max-w-sm text-sm text-muted">
                      Search in step 1 by name, registration number, or father&apos;s name to load the
                      contribution balance.
                    </p>
                  </div>
                ) : financialLoading && !financialData ? (
                  <p className="rounded-xl border border-line bg-slate-50 py-8 text-center text-sm text-muted">
                    Loading student record…
                  </p>
                ) : financials && financialData ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm text-muted">
                        {activeSessionName} · As of {formatDate(financialData.financials.asOfDate)}
                      </p>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-muted">Month status</span>
                        <StatusBadge
                          status={financials.currentMonthStatus ?? financials.status}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-line bg-slate-50 p-3.5 sm:p-4">
                      <div className="flex items-end justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-muted">
                            {hasMonthOverpayment
                              ? 'Month overpayment'
                              : 'Total remaining balance'}
                          </p>
                          <p className={cx('mt-1 text-2xl font-semibold tabular-nums', remainingToneClass)}>
                            {formatMoney(remainingPaisa)}
                          </p>
                        </div>
                        <CircleDollarSign
                          className={cx(
                            'hidden h-9 w-9 shrink-0 sm:block',
                            remainingIsDue ? 'text-due/40' : 'text-emerald-600/40',
                          )}
                        />
                      </div>
                    </div>

                    <details
                      open={!isPhone}
                      className="group overflow-hidden rounded-xl border border-line bg-white sm:overflow-visible sm:rounded-none sm:border-0 sm:bg-transparent"
                    >
                      <summary className="flex min-h-12 cursor-pointer list-none select-none items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden sm:hidden">
                        View full fee breakdown
                        <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
                      </summary>
                      <div className="space-y-3 border-t border-line p-3.5 sm:border-0 sm:p-0">
                        <div className="grid grid-cols-2 gap-3 text-sm">
                          <div className="rounded-xl border border-line bg-white p-3">
                            <p className="text-sm font-medium text-muted">Total expected</p>
                            <p className="mt-0.5 font-semibold text-ink">
                              {formatMoney(financials.expectedPaisa)}
                            </p>
                          </div>
                          <div className="rounded-xl border border-line bg-white p-3">
                            <p className="text-sm font-medium text-muted">Previously paid</p>
                            <p className="mt-0.5 font-semibold text-ink">
                              {formatMoney(financials.paidPaisa)}
                            </p>
                          </div>
                        </div>

                        <div className="rounded-xl border border-primary/20 bg-primary-soft/50 p-4">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-primary">
                              {monthLabel(financialData.currentPeriod)} expected contribution
                            </p>
                            {financials.currentMonthStatus ? (
                              <StatusBadge status={financials.currentMonthStatus} />
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-xl font-semibold text-ink">
                            {formatMoney(financials.currentMonthExpectedPaisa)}
                          </p>
                          <p className="text-sm text-slate-600">
                            {currentObligation
                              ? currentObligation.method === 'class_day'
                                ? `${currentObligation.detail?.classDays ?? 0} class days × ${formatMoney(
                                  currentObligation.detail?.ratePaisa ?? 0,
                                )}`
                                : 'Monthly contribution structure'
                              : 'No contribution obligation configured for this month'}
                            {financials.currentMonthPaidPaisa !== undefined
                              ? ` · Paid this month: ${formatMoney(financials.currentMonthPaidPaisa)}`
                              : ''}
                          </p>
                          {(bootstrap?.tuitionFeeEnabled !== false &&
                            (financials.tuitionPaisa ?? 0) > 0) ||
                            (financials.transportPaisa ?? 0) > 0 ? (
                            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-primary/15 pt-2.5 text-sm">
                              {bootstrap?.tuitionFeeEnabled !== false ? (
                                <div>
                                  <span className="text-muted">Tuition due: </span>
                                  <span className="font-semibold text-ink">
                                    {formatMoney(financials.tuitionRemainingPaisa ?? 0)}
                                  </span>
                                </div>
                              ) : null}
                              <div>
                                <span className="text-muted">Transport due: </span>
                                <span className="font-semibold text-sky-700">
                                  {formatMoney(financials.transportRemainingPaisa ?? 0)}
                                </span>
                              </div>
                            </div>
                          ) : null}
                        </div>

                        <Link
                          to={`/students/${financialData.student.id}`}
                          className="inline-flex min-h-12 items-center gap-1.5 text-sm font-semibold text-primary hover:text-primary-hover hover:underline"
                        >
                          Open full student profile <ArrowRight className="h-4 w-4" />
                        </Link>
                      </div>
                    </details>
                  </div>
                ) : null}

                <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <label className="flex min-h-12 cursor-pointer items-center gap-2.5 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={requireConfirm}
                      onChange={(event) => setRequireConfirm(event.target.checked)}
                      className="h-5 w-5 rounded border-slate-300 text-primary focus:ring-primary"
                    />
                    Confirm before submitting
                  </label>

                  <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setResult(null);
                        prepareNextEntry(false);
                      }}
                      disabled={saving}
                      className="w-full sm:w-auto"
                    >
                      Reset all
                    </Button>
                    <Button
                      variant="primary"
                      size="lg"
                      onClick={() => submit(false)}
                      loading={saving}
                      disabled={!selected}
                      className="w-full sm:w-auto"
                      icon={<Wallet className="h-5 w-5" />}
                    >
                      Submit payment
                    </Button>
                  </div>
                </div>
              </div>
            </Panel>
          ) : null}
        </div>

        <div className="min-w-0 space-y-5">
          {isPhone ? (
            <MobileCollapse
              title="Recent collections"
              subtitle={
                paymentDate
                  ? `Payments recorded on ${formatDate(paymentDate)}`
                  : 'Latest recorded payments'
              }
            >
              {recentCollectionsBody}
              {has('receipts.view') ? (
                <div className="border-t border-line px-4 py-1">
                  <Link
                    to="/receipts"
                    className="inline-flex min-h-12 items-center gap-1.5 text-sm font-semibold text-primary hover:text-primary-hover hover:underline"
                  >
                    All receipts <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              ) : null}
            </MobileCollapse>
          ) : (
            <Panel
              title="Recent collections"
              subtitle={
                paymentDate
                  ? `Payments recorded on ${formatDate(paymentDate)}`
                  : 'Latest recorded payments'
              }
              action={
                has('receipts.view') ? (
                  <Link
                    to="/receipts"
                    className="inline-flex min-h-12 items-center gap-1.5 text-sm font-semibold text-primary hover:text-primary-hover hover:underline"
                  >
                    All receipts <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : null
              }
              noPadding
            >
              {recentCollectionsBody}
            </Panel>
          )}

          {selected && financialData ? (
            isPhone ? (
              <MobileCollapse title="Recent payments" subtitle="Latest entries for this student">
                {recentPaymentsBody}
              </MobileCollapse>
            ) : (
              <Panel title="Recent payments" subtitle="Latest entries for this student" noPadding>
                {recentPaymentsBody}
              </Panel>
            )
          ) : null}

          {isPhone ? (
            <MobileCollapse title="Fast collection tips" subtitle="Built for continuous counter entry">
              <div className="p-4">{fastTips}</div>
            </MobileCollapse>
          ) : (
            <Panel title="Fast collection tips" subtitle="Built for continuous counter entry">
              {fastTips}
            </Panel>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        onClose={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm) void executePayment(pendingConfirm);
        }}
        title="Confirm payment submission"
        description={
          selected && pendingConfirm ? (
            <span>
              Record <strong>{formatMoney(Math.round(Number(pendingConfirm.amount) * 100))}</strong>{' '}
              for <strong>{selected.name}</strong> ({selected.registrationNo}) on{' '}
              <strong>{formatDate(String(pendingConfirm.paymentDate))}</strong> via{' '}
              <strong>{paymentMethodLabel(String(pendingConfirm.method))}</strong>?
            </span>
          ) : null
        }
        confirmLabel="Submit payment"
        loading={saving}
      />

      <ConfirmDialog
        open={Boolean(duplicate)}
        onClose={() => setDuplicate(null)}
        onConfirm={confirmDuplicate}
        title="Possible duplicate payment"
        description={
          <span>
            {duplicate?.message} Please confirm this is a separate payment and not an accidental
            double entry.
          </span>
        }
        confirmLabel="Confirm separate payment"
        tone="danger"
        loading={saving}
      />
    </div>
  );
}

function SuccessPanel({
  result,
  onDismiss,
}: {
  result: PaymentCreateResult;
  onDismiss: () => void;
}) {
  const toast = useToast();
  const { payment, receipt } = result;

  // Keep the receipt confirmation brief; it also stays available in Recent collections.
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 15_000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const download = async () => {
    try {
      await downloadFile(`/receipts/${receipt.id}/pdf`, `${receipt.receiptNo}.pdf`);
    } catch (err) {
      toast.error('Could not download receipt', errorDetails(err));
    }
  };

  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-3 shadow-sm sm:px-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="break-words text-base font-semibold text-ink">
              {result.duplicate ? 'Payment already recorded' : 'Payment recorded'}
              <span className="ml-1.5 font-normal text-muted">
                {payment.studentName} ({payment.registrationNo}) · {formatMoney(payment.amountPaisa)}
              </span>
            </p>
            <p className="mt-0.5 break-words text-sm text-muted">
              <span className="font-mono">{payment.transactionNo}</span> · Receipt{' '}
              <span className="font-mono">{receipt.receiptNo}</span> ·{' '}
              {paymentMethodLabel(payment.method)} · {formatDate(payment.paymentDate)}
            </p>
          </div>
        </div>
        <div className="flex w-full shrink-0 items-center gap-1.5 sm:w-auto">
          <Link
            to={`/receipts/${receipt.id}`}
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-3 text-sm font-semibold text-slate-700 transition hover:border-primary/40 hover:text-primary sm:flex-none"
          >
            <ReceiptText className="h-4 w-4" /> Receipt
          </Link>
          <button
            type="button"
            onClick={download}
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-3 text-sm font-semibold text-slate-700 transition hover:border-primary/40 hover:text-primary sm:flex-none"
          >
            <Download className="h-4 w-4" /> PDF
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss receipt confirmation"
            className="inline-flex h-12 w-12 items-center justify-center rounded-xl text-muted transition hover:bg-white hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
