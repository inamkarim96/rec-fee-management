export function cx(...values: (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(' ');
}

export function sortClassesBySchoolSequence<T extends { name: string; sortOrder?: number }>(
  classes: T[],
): T[] {
  const position = (name: string) => {
    const normalized = name.trim().toLowerCase().replace(/[\s-]+/g, ' ');
    const kg = /^kg\s*([12])$/.exec(normalized);
    if (kg) return Number(kg[1]) - 1;
    const grade = /^(?:class|primary)\s*(\d+)$/.exec(normalized);
    if (grade) return 1 + Number(grade[1]);
    if (/^hre(?:\s|$)/.test(normalized)) return 12;
    return 100;
  };
  return [...classes].sort((a, b) => {
    const rank = position(a.name) - position(b.name);
    if (rank !== 0) return rank;
    const order = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    return order || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

export function formatMoney(paisa: number | null | undefined, symbol = true): string {
  const value = Number(paisa ?? 0) / 100;
  const formatted = new Intl.NumberFormat('en-PK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return symbol ? `Rs ${formatted}` : formatted;
}

export function formatMoneyShort(paisa: number | null | undefined): string {
  const value = Number(paisa ?? 0) / 100;
  if (Math.abs(value) >= 10_000_000) return `Rs ${(value / 10_000_000).toFixed(2)}Cr`;
  if (Math.abs(value) >= 100_000) return `Rs ${(value / 100_000).toFixed(2)}L`;
  if (Math.abs(value) >= 10_000) return `Rs ${(value / 1_000).toFixed(1)}k`;
  return formatMoney(paisa);
}

export function toRupeesInput(paisa: number | null | undefined): string {
  if (paisa == null) return '';
  return (Number(paisa) / 100).toFixed(2);
}

export function formatDate(date: string | null | undefined): string {
  if (!date) return '—';
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return date;
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatDateShort(date: string | null | undefined): string {
  if (!date) return '—';
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return date;
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));
}

export function monthLabel(period: string | null | undefined): string {
  if (!period) return '—';
  const [y, m] = period.split('-').map(Number);
  if (!y || !m) return period;
  return new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function monthShortLabel(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentPeriod(): string {
  return todayISO().slice(0, 7);
}

export function addMonths(period: string, count: number): string {
  const [y, m] = period.split('-').map(Number);
  const index = y * 12 + (m - 1) + count;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function monthEnd(period: string): string {
  const [y, m] = period.split('-').map(Number);
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${period}-${String(day).padStart(2, '0')}`;
}

export function monthStart(period: string): string {
  return `${period}-01`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitWords(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}

function threeDigitWords(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return `${hundreds ? `${ONES[hundreds]} Hundred` : ''}${hundreds && rest ? ' ' : ''}${
    rest ? twoDigitWords(rest) : ''
  }`;
}

function numberWords(n: number): string {
  if (n === 0) return 'Zero';
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (crore) parts.push(`${threeDigitWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigitWords(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigitWords(thousand)} Thousand`);
  if (rest) parts.push(threeDigitWords(rest));
  return parts.join(' ');
}

export function amountInWords(paisa: number): string {
  if (!Number.isFinite(paisa) || paisa < 0) return '';
  const rupees = Math.floor(paisa / 100);
  const remainder = paisa % 100;
  return `Rupees ${numberWords(rupees)}${
    remainder ? ` and ${twoDigitWords(remainder)} Paisa` : ''
  } Only`;
}

export function statusLabel(status: string | null | undefined): string {
  const map: Record<string, string> = {
    PAID: 'Paid',
    PARTIAL: 'Partial',
    UNPAID: 'Unpaid',
    OVERPAID: 'Overpaid',
    NO_DUES: 'No dues',
    posted: 'Posted',
    reversed: 'Reversed',
    corrected: 'Corrected',
    active: 'Active',
    inactive: 'Inactive',
    transferred: 'Transferred',
    graduated: 'Graduated',
    withdrawn: 'Withdrawn',
    planned: 'Planned',
    closed: 'Closed',
    void: 'Void',
    promote: 'Promote',
    repeat: 'Repeat',
    graduate: 'Graduate',
    withdraw: 'Withdraw',
    promoted: 'Promoted',
    repeated: 'Repeated',
    enrolled: 'Enrolled',
    completed: 'Completed',
    applied: 'Applied',
    reverted: 'Reverted',
  };
  return map[status ?? ''] ?? status ?? '—';
}

export function statusTone(status: string | null | undefined): string {
  switch (status) {
    case 'PAID':
    case 'posted':
    case 'active':
    case 'applied':
    case 'promote':
    case 'promoted':
    case 'enrolled':
    case 'graduate':
    case 'graduated':
    case 'NO_DUES':
    case 'completed':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-600/25';
    case 'PARTIAL':
    case 'corrected':
    case 'planned':
    case 'repeat':
    case 'repeated':
    case 'reverted':
      return 'bg-amber-50 text-amber-700 ring-amber-600/25';
    case 'UNPAID':
    case 'reversed':
    case 'void':
    case 'withdraw':
    case 'withdrawn':
      return 'bg-rose-50 text-rose-700 ring-rose-600/25';
    case 'OVERPAID':
    case 'transferred':
      return 'bg-sky-50 text-sky-700 ring-sky-600/25';
    case 'inactive':
    case 'closed':
      return 'bg-slate-100 text-slate-600 ring-slate-500/20';
    default:
      return 'bg-slate-100 text-slate-600 ring-slate-500/20';
  }
}

let dynamicPaymentMethodLabels: Record<string, string> = {
  cash: 'Cash',
  bank: 'Bank Transfer',
  easypaisa: 'EasyPaisa',
  online: 'Online',
  other: 'Other',
};

export function setPaymentMethodLabels(
  methods: { value: string; label: string }[] | undefined | null,
): void {
  if (!methods || methods.length === 0) return;
  const next: Record<string, string> = { ...dynamicPaymentMethodLabels };
  for (const item of methods) {
    if (item?.value && item?.label) {
      next[item.value] = item.label;
    }
  }
  dynamicPaymentMethodLabels = next;
}

export function paymentMethodLabel(method: string | null | undefined): string {
  return dynamicPaymentMethodLabels[method ?? ''] ?? method ?? '—';
}

export function percent(value: number, digits = 1): string {
  return `${Number(value || 0).toFixed(digits)}%`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function classDisplayName(className: string | null | undefined): string {
  return className || 'Unassigned';
}
