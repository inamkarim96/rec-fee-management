import { useEffect, useMemo, useRef, useState } from 'react';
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
          <GraduationCap className="h-4 w-4 shrink-0 text-slate-400" />
          <span className={selectedClass ? 'font-medium text-slate-900' : 'text-slate-400'}>
            {selectedClass ? selectedClass.name : 'Select a class…'}
          </span>
          {selectedClass?.code ? (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
              {selectedClass.code}
            </span>
          ) : null}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>

      {open && !disabled ? (
        <div className="absolute z-30 mt-1.5 w-full max-h-[min(60dvh,22rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center gap-2 border-b border-slate-100 px-3">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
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
              className="h-10 flex-1 border-0 bg-transparent text-base outline-none placeholder:text-slate-400 sm:h-9 sm:text-sm"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Clear class search"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
          <div role="listbox" className="max-h-[min(60dvh,19rem)] overflow-y-auto overscroll-contain p-1">
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-slate-400">No matching classes.</p>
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
                    'flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition sm:min-h-0',
                    index === highlight ? 'bg-indigo-50 text-indigo-950' : 'hover:bg-slate-50',
                  )}
                >
                  <span className="font-medium">{klass.name}</span>
                  <span className="flex items-center gap-2">
                    {klass.code ? (
                      <span className="font-mono text-[11px] text-slate-400">{klass.code}</span>
                    ) : null}
                    {klass.id === value ? <Check className="h-4 w-4 text-indigo-600" /> : null}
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
  const [searchParams] = useSearchParams();
  const initialStudentId = Number(searchParams.get('studentId') ?? '') || null;
  const initialClassId = Number(searchParams.get('classId') ?? '') || null;

  const [selected, setSelected] = useState<StudentOption | null>(null);
  const [selectedClassId, setSelectedClassId] = useState<number | null>(initialClassId);
  const [fatherFilter, setFatherFilter] = useState('');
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

  return (
    <div className="pb-6 lg:pb-0">
      <PageHeader
        title="Collect payment"
        subtitle="Find a student, check their balance, and record a contribution."
      />

      {result ? (
        <SuccessPanel
          result={result}
          onDismiss={() => setResult(null)}
        />
      ) : null}

      <div className="grid min-w-0 gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <Panel
          className="relative z-10 min-w-0 !overflow-visible"
          title="Student & payment details"
          subtitle={
            selected
              ? `Ready to record payment for ${selected.name} (${selected.registrationNo})`
              : selectedClassId
                ? 'Type a student name, registration no, or father’s name'
                : 'Select a student to view their balance'
          }
          action={
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              {user ? (
                <Badge tone="slate" className="max-w-full">
                  <span className="truncate">Collector: {user.fullName}</span>
                </Badge>
              ) : null}
              {selected ? (
                <Badge tone="indigo">
                  <UserRound className="h-3 w-3" /> {selected.registrationNo}
                </Badge>
              ) : null}
            </div>
          }
        >
          <div className="min-w-0 space-y-4">
            <details className="rounded-xl border border-slate-200 p-3 sm:hidden">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-slate-700">
                Class, date &amp; father details
              </summary>
              <div className="mt-3 space-y-3">
                <Field
                  label="Payment date"
                  required
                  htmlFor="mobile-payment-date"
                  hint={fullDayDateLabel(paymentDate) || 'Defaults to today'}
                >
                  <Input
                    id="mobile-payment-date"
                    type="date"
                    value={paymentDate}
                    max={bootstrap?.today}
                    onChange={(event) => setPaymentDate(event.target.value)}
                    disabled={saving}
                  />
                </Field>
                <Field label="Class filter" htmlFor="mobile-collection-class" hint="Optional">
                  <SearchableClassSelect
                    classes={activeClasses}
                    value={selectedClassId}
                    onChange={handleClassChange}
                    disabled={saving}
                  />
                </Field>
                <Field label="Father’s name" htmlFor="mobile-father-filter" hint="Optional filter">
                  <Input
                    id="mobile-father-filter"
                    value={fatherFilter}
                    onChange={(event) => setFatherFilter(event.target.value)}
                    placeholder="Optional father’s name…"
                    disabled={saving || Boolean(selected)}
                  />
                </Field>
              </div>
            </details>

            <div className="hidden min-w-0 gap-4 sm:grid sm:grid-cols-2">
              <Field
                label="Payment date"
                required
                htmlFor="payment-date"
                hint={fullDayDateLabel(paymentDate) || 'Defaults to today'}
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

              <Field label="Class filter" htmlFor="collection-class">
                <SearchableClassSelect
                  classes={activeClasses}
                  value={selectedClassId}
                  onChange={handleClassChange}
                  disabled={saving}
                />
              </Field>
            </div>

            <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)]">
              <Field
                label="Student search"
                className="min-w-0"
                required
                htmlFor="student-autocomplete"
                hint={
                  preloading
                    ? 'Loading student…'
                    : selectedClassId
                      ? transportOnly
                        ? 'Only transport students are listed — by name, reg. no, or father’s name'
                        : 'Search by name, reg. no, or father’s name'
                      : 'Tap to search all students by name or registration number'
                }
              >
                <StudentPicker
                  id="student-autocomplete"
                  value={selected}
                  onChange={(student) => {
                    setSelected(student);
                    setEditingTransport(false);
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

              <Field
                label="Father’s name"
                htmlFor="father-filter"
                hint="Optional filter"
                className="hidden sm:block"
              >
                <Input
                  id="father-filter"
                  value={fatherFilter}
                  onChange={(event) => setFatherFilter(event.target.value)}
                  placeholder="Optional father’s name…"
                  disabled={saving || Boolean(selected)}
                />
              </Field>
            </div>

            {!selected ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
                <label className="flex min-h-10 cursor-pointer items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={transportOnly}
                    onChange={(event) => setTransportOnly(event.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  <Bus className="h-3.5 w-3.5 text-sky-600" />
                  Transport students only
                </label>
                <span className="text-[11px] text-slate-400">
                  {transportOnly
                    ? 'Listing only students who opted in to transport'
                    : selectedClassId
                      ? 'Showing all active students in the selected class'
                      : 'Showing all active students'}
                </span>
              </div>
            ) : null}

            {selected && financialData ? (
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5">
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-slate-900">
                      {financialData.student.name}{' '}
                      <span className="break-all font-mono text-xs font-normal text-slate-500">
                        ({financialData.student.registrationNo})
                      </span>
                    </p>
                    <p className="break-words text-xs text-slate-600">
                      Father: {financialData.student.fatherName} · Class:{' '}
                      {financialData.classOnDate?.name ?? financialData.student.className ?? '—'} ·{' '}
                      {activeSessionName}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {financialData.financials.transportConfig ? (
                      <Badge
                        tone={
                          financialData.financials.transportConfig.enabled &&
                          !financialData.financials.transportConfig.isExempt
                            ? 'sky'
                            : 'slate'
                        }
                      >
                        <Bus className="h-3 w-3" />
                        {financialData.financials.transportConfig.isExempt
                          ? 'Transport exempt'
                          : financialData.financials.transportConfig.enabled
                            ? `${
                                financialData.financials.transportConfig.vanCode
                                  ? `${financialData.financials.transportConfig.vanCode} · `
                                  : ''
                              }Transport ${formatMoney(financialData.financials.transportConfig.effectiveRatePaisa)}/mo`
                            : 'No transport'}
                      </Badge>
                    ) : null}
                    <StatusBadge status={financialData.financials.currentMonthStatus ?? financialData.financials.status} />
                  </div>
                </div>

                {financialData.classOnDate &&
                financialData.student.classId &&
                financialData.classOnDate.id !== financialData.student.classId ? (
                  <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
                    On {formatDate(paymentDate)}, this student was enrolled in{' '}
                    <strong>{financialData.classOnDate.name}</strong>. The payment will be recorded
                    under {financialData.classOnDate.name}.
                  </p>
                ) : null}

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  {bootstrap?.tuitionFeeEnabled !== false ? <div className="rounded-lg bg-white/90 px-2.5 py-2">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                      Tuition ({monthLabel(financialData.currentPeriod).split(' ')[0]})
                    </p>
                    <p className="mt-0.5 font-semibold text-slate-900">
                      {formatMoney(financialData.financials.currentMonthTuitionPaisa ?? financialData.financials.currentMonthExpectedPaisa)}
                    </p>
                  </div> : null}
                  <div className="rounded-lg bg-white/90 px-2.5 py-2">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                      Transport ({monthLabel(financialData.currentPeriod).split(' ')[0]})
                    </p>
                    <p className="mt-0.5 font-semibold text-sky-700">
                      {formatMoney(financialData.financials.currentMonthTransportPaisa ?? 0)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/90 px-2.5 py-2">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                      Previously paid
                    </p>
                    <p className="mt-0.5 font-semibold text-emerald-700">
                      {formatMoney(financialData.financials.paidPaisa)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/90 px-2.5 py-2">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                      {(financialData.financials.currentMonthOverpaidPaisa ?? 0) > 0 ? 'Month overpayment' : 'Total remaining'}
                    </p>
                    <p
                      className={`mt-0.5 font-semibold ${
                        (financialData.financials.currentMonthOverpaidPaisa ?? 0) <= 0 && financialData.financials.outstandingPaisa > 0
                          ? 'text-rose-600'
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

                {has('students.manage') ? (
                  <div className="mt-2.5 border-t border-indigo-100/80 pt-2">
                    {!editingTransport ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-500">
                          {financialData.financials.transportConfig?.enabled
                            ? `Transport active (${
                                financialData.financials.transportConfig.vanName
                                  ? `${financialData.financials.transportConfig.vanCode} ${financialData.financials.transportConfig.vanName} · `
                                  : ''
                              }${
                                financialData.financials.transportConfig.source === 'student_default'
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
                            className="-mx-1 inline-flex min-h-10 items-center gap-1 px-1 font-medium text-sky-700 hover:text-sky-800 hover:underline"
                          >
                            <Bus className="h-3 w-3" />
                            {financialData.financials.transportConfig?.enabled
                              ? 'Edit transport / van'
                              : 'Enable transport'}
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <div className="mt-1 space-y-2 rounded-lg border border-sky-200 bg-white p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                            <input
                              type="checkbox"
                              checked={transportEnabledDraft}
                              onChange={(event) => {
                                const enabled = event.target.checked;
                                setTransportEnabledDraft(enabled);
                                if (!enabled) setTransportVanDraft('');
                              }}
                              className="h-4 w-4 rounded border-slate-300 text-sky-600"
                            />
                            Student uses transport
                          </label>
                          <span className="text-[11px] text-slate-400">
                            Default: {formatMoney(financialData.financials.transportConfig?.defaultRatePaisa ?? 0)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            value={transportVanDraft}
                            onChange={(event) => setTransportVanDraft(event.target.value)}
                            disabled={!transportEnabledDraft || savingTransport}
                            className="min-w-0 flex-1 basis-full sm:min-w-[160px] sm:basis-auto"
                          >
                            <option value="">No van assigned</option>
                            {(bootstrap?.vans ?? [])
                              .filter((van) => van.active || String(van.id) === transportVanDraft)
                              .map((van) => (
                                <option key={van.id} value={van.id}>
                                  {van.code} — {van.name}
                                  {van.monthlyFeePaisa > 0 ? ` (${formatMoney(van.monthlyFeePaisa)})` : ''}
                                </option>
                              ))}
                          </Select>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={transportFeeDraft}
                            onChange={(event) => setTransportFeeDraft(event.target.value)}
                            disabled={!transportEnabledDraft || savingTransport}
                            placeholder="Custom Rs (blank = van/default)"
                            className="min-w-0 flex-1 basis-full sm:basis-auto"
                          />
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setEditingTransport(false)}
                            disabled={savingTransport}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={saveQuickTransport}
                            loading={savingTransport}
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
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-medium text-slate-400">
                    Rs
                  </span>
                  <input
                    ref={amountInputRef}
                    id="payment-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={(event) => {
                      setAmount(event.target.value);
                      if (error) setError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && selected && !saving) {
                        event.preventDefault();
                        submit(false);
                      }
                    }}
                    className={cx('input pl-9 text-base font-semibold sm:text-lg', error && 'input-error')}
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
                    if (remarks === 'Transport contribution' || remarks === 'Tuition contribution') setRemarks('');
                  }}
                  className="chip shrink-0 transition hover:border-indigo-300 hover:text-indigo-700"
                >
                  <CircleDollarSign className="h-3.5 w-3.5" />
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
                    className="chip shrink-0 border-sky-200 bg-sky-50/80 text-sky-800 transition hover:border-sky-400 hover:bg-sky-100"
                  >
                    <Bus className="h-3.5 w-3.5 text-sky-600" />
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
                {bootstrap?.tuitionFeeEnabled !== false && (financials.tuitionRemainingPaisa ?? 0) > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAmount((financials.tuitionRemainingPaisa! / 100).toFixed(2));
                      if (!remarks.trim() || remarks === 'Transport contribution') {
                        setRemarks('Tuition contribution');
                      }
                    }}
                    className="chip shrink-0 transition hover:border-indigo-300 hover:text-indigo-700"
                  >
                    <GraduationCap className="h-3.5 w-3.5" />
                    Use tuition due · {formatMoney(financials.tuitionRemainingPaisa!)}
                  </button>
                ) : null}
                {financials.currentMonthRemainingPaisa !== undefined &&
                financials.currentMonthRemainingPaisa > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAmount((financials.currentMonthRemainingPaisa! / 100).toFixed(2));
                      if (remarks === 'Transport contribution' || remarks === 'Tuition contribution') setRemarks('');
                    }}
                    className="chip shrink-0 transition hover:border-indigo-300 hover:text-indigo-700"
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    Use this month due · {formatMoney(financials.currentMonthRemainingPaisa)}
                  </button>
                ) : null}
              </div>
            ) : null}

            <details className="rounded-xl border border-slate-200 p-3 sm:hidden">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-slate-700">More payment details</summary>
              <div className="mt-3 space-y-3">
                <Field label="Reference (optional)" htmlFor="mobile-payment-reference">
                  <Input id="mobile-payment-reference" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Cheque / bank transaction ref" disabled={saving} />
                </Field>
                <Field label="Remarks (optional)" htmlFor="mobile-payment-remarks">
                  <Input id="mobile-payment-remarks" value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder="Optional remarks" disabled={saving} />
                </Field>
              </div>
            </details>
            <div className="hidden min-w-0 gap-4 sm:grid sm:grid-cols-2">
              <Field label="Reference (optional)" htmlFor="payment-reference">
                <Input
                  id="payment-reference"
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder="Cheque / bank transaction ref"
                  disabled={saving}
                />
              </Field>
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
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={requireConfirm}
                  onChange={(event) => setRequireConfirm(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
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
                  icon={<Wallet className="h-4 w-4" />}
                >
                  Submit payment
                </Button>
              </div>
            </div>
          </div>
        </Panel>

        <div className="space-y-5">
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
                  className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
                >
                  All receipts <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : null
            }
            noPadding
          >
            {recentCollections.loading && !recentCollections.data ? (
              <p className="px-5 py-6 text-center text-sm text-slate-400">
                Loading recent collections…
              </p>
            ) : recentCollections.error ? (
              <p className="px-5 py-6 text-center text-sm text-rose-500">
                {recentCollections.error}
              </p>
            ) : recentCollections.data && recentCollections.data.rows.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {recentCollections.data.rows.map((payment) => (
                  <div
                    key={payment.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {payment.studentName}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        <span className="font-mono">{payment.registrationNo}</span> ·{' '}
                        {payment.className} · {formatDateTime(payment.createdAt)}
                      </p>
                      <p className="truncate font-mono text-[11px] text-slate-400">
                        {payment.transactionNo}
                        {payment.receiptNo ? ` · ${payment.receiptNo}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="flex items-center gap-1.5">
                        <Money value={payment.amountPaisa} className="text-sm" />
                        <StatusBadge status={payment.status} />
                      </div>
                      {payment.receiptId && has('receipts.view') ? (
                        <Link
                          to={`/receipts/${payment.receiptId}`}
                          className="inline-flex min-h-11 items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-700"
                        >
                          <ReceiptText className="h-3 w-3" /> Receipt
                        </Link>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="px-5 py-6 text-center text-sm text-slate-400">
                No payments recorded{paymentDate ? ` on ${formatDate(paymentDate)}` : ''} yet.
              </p>
            )}
          </Panel>

          {!selected ? (
            <Panel
              title="Student contribution summary"
              subtitle="Search a student to auto-fill contribution details"
            >
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                  <UserRound className="h-6 w-6" />
                </span>
                <p className="mt-3 text-sm font-medium text-slate-700">No student selected</p>
                <p className="mt-1 max-w-xs text-xs text-slate-400">
                  Start typing a name, registration number, or father&apos;s name. Class is optional
                  and contribution details load automatically on selection.
                </p>
              </div>
            </Panel>
          ) : financialLoading && !financialData ? (
            <Panel title="Student contribution summary">
              <p className="py-8 text-center text-sm text-slate-400">Loading student record…</p>
            </Panel>
          ) : financials && financialData ? (
            <>
              <Panel
                title="Student contribution summary"
                subtitle={`${activeSessionName} · As of ${formatDate(financialData.financials.asOfDate)}`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium uppercase tracking-wide text-slate-400">
                      Month status
                    </span>
                    <StatusBadge status={financials.currentMonthStatus ?? financials.status} />
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                    <div className="flex items-end justify-between">
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                          {(financials.currentMonthOverpaidPaisa ?? 0) > 0 ? 'Month overpayment' : 'Total remaining balance'}
                        </p>
                        <p
                          className={`mt-1 text-2xl font-semibold ${
                            (financials.currentMonthOverpaidPaisa ?? 0) <= 0 && financials.outstandingPaisa > 0 ? 'text-rose-600' : 'text-emerald-600'
                          }`}
                        >
                          {formatMoney(
                            (financials.currentMonthOverpaidPaisa ?? 0) > 0
                              ? financials.currentMonthOverpaidPaisa ?? 0
                              : Math.max(0, financials.outstandingPaisa),
                          )}
                        </p>
                      </div>
                      <CircleDollarSign
                        className={`h-8 w-8 ${
                          (financials.currentMonthOverpaidPaisa ?? 0) <= 0 && financials.outstandingPaisa > 0 ? 'text-rose-200' : 'text-emerald-200'
                        }`}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                        Total expected
                      </p>
                      <p className="mt-0.5 font-semibold text-slate-800">
                        {formatMoney(financials.expectedPaisa)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                        Previously paid
                      </p>
                      <p className="mt-0.5 font-semibold text-slate-800">
                        {formatMoney(financials.paidPaisa)}
                      </p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-indigo-500">
                        {monthLabel(financialData.currentPeriod)} expected contribution
                      </p>
                      {financials.currentMonthStatus ? (
                        <StatusBadge status={financials.currentMonthStatus} />
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-lg font-semibold text-indigo-900">
                      {formatMoney(financials.currentMonthExpectedPaisa)}
                    </p>
                    <p className="text-[11px] text-indigo-700">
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
                    {(bootstrap?.tuitionFeeEnabled !== false && (financials.tuitionPaisa ?? 0) > 0) || (financials.transportPaisa ?? 0) > 0 ? (
                      <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-indigo-100/80 pt-2 text-[11px]">
                        {bootstrap?.tuitionFeeEnabled !== false ? <div>
                          <span className="text-slate-500">Tuition due: </span>
                          <span className="font-semibold text-slate-800">
                            {formatMoney(financials.tuitionRemainingPaisa ?? 0)}
                          </span>
                        </div> : null}
                        <div>
                          <span className="text-slate-500">Transport due: </span>
                          <span className="font-semibold text-sky-700">
                            {formatMoney(financials.transportRemainingPaisa ?? 0)}
                          </span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <Link
                    to={`/students/${financialData.student.id}`}
                    className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-700"
                  >
                    Open full student profile <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </Panel>

              <Panel title="Recent payments" subtitle="Latest entries for this student" noPadding>
                {financialData.recentPayments.length === 0 ? (
                  <p className="px-5 py-6 text-center text-sm text-slate-400">
                    No payments recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {financialData.recentPayments.map((payment) => (
                      <div
                        key={payment.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono text-xs font-medium text-slate-700">
                            {payment.transactionNo}
                            {payment.receiptNo ? (
                              <span className="ml-1.5 font-normal text-slate-400">
                                · {payment.receiptNo}
                              </span>
                            ) : null}
                          </p>
                          <p className="break-words text-[11px] text-slate-400">
                            {formatDate(payment.paymentDate)} · {paymentMethodLabel(payment.method)} ·{' '}
                            {payment.enteredByName}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Money value={payment.amountPaisa} className="text-sm" />
                          <StatusBadge status={payment.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </>
          ) : null}

          <Panel title="Fast collection tips" subtitle="Built for continuous counter entry">
            <ul className="space-y-2.5 text-xs leading-relaxed text-slate-500">
              <li className="flex gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                After submitting, the student &amp; amount clear automatically while keeping the
                class and date ready for the next student.
              </li>
              <li className="flex gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                Multiple partial payments on the same day or across Monday/Thursday sessions are
                stored as separate receipted transactions.
              </li>
              <li className="flex gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                Every transaction records your collector ID, payment date, entry timestamp, and
                academic session.
              </li>
              {has('reports.export') ? (
                <li className="flex gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  Daily, monthly, and class-wise reports update immediately after each payment.
                </li>
              ) : null}
            </ul>
          </Panel>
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
            <CheckCircle2 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900">
              {result.duplicate ? 'Payment already recorded' : 'Payment recorded'}
              <span className="ml-1.5 font-normal text-slate-600">
                {payment.studentName} ({payment.registrationNo}) · {formatMoney(payment.amountPaisa)}
              </span>
            </p>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              <span className="font-mono">{payment.transactionNo}</span> · Receipt{' '}
              <span className="font-mono">{receipt.receiptNo}</span> ·{' '}
              {paymentMethodLabel(payment.method)} · {formatDate(payment.paymentDate)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Link
            to={`/receipts/${receipt.id}`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700"
          >
            <ReceiptText className="h-3.5 w-3.5" /> Receipt
          </Link>
          <button
            type="button"
            onClick={download}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700"
          >
            <Download className="h-3.5 w-3.5" /> PDF
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss receipt confirmation"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
