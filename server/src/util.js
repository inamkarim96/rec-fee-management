export const PKT_TIMEZONE = 'Asia/Karachi';

// Intl formatters are expensive to construct; reuse them across requests.
const pktDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: PKT_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const pktFileStampFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: PKT_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const monthLabelFormatter = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const longDateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const pktDateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: PKT_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});
const paisaFormatter = new Intl.NumberFormat('en-PK', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export class HttpError extends Error {
  constructor(status, code, message, details = undefined, retryAfterSeconds = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function nowIso() {
  return new Date().toISOString();
}

/** Current business date in Pakistan Standard Time, as YYYY-MM-DD. */
export function todayPKT() {
  return pktDateFormatter.format(new Date());
}

export function currentPeriodPKT() {
  return todayPKT().slice(0, 7);
}

export function isValidDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidPeriod(value) {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= 2000 && year <= 2100;
}

export function periodOf(date) {
  return date.slice(0, 7);
}

export function monthStart(period) {
  return `${period}-01`;
}

export function monthEnd(period) {
  const [y, m] = period.split('-').map(Number);
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${period}-${String(day).padStart(2, '0')}`;
}

export function addMonths(period, count) {
  const [y, m] = period.split('-').map(Number);
  const idx = y * 12 + (m - 1) + count;
  const year = Math.floor(idx / 12);
  const month = (idx % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function comparePeriods(a, b) {
  return a === b ? 0 : a < b ? -1 : 1;
}

export function periodsBetween(startPeriod, endPeriod) {
  const out = [];
  let p = startPeriod;
  let guard = 0;
  while (comparePeriods(p, endPeriod) <= 0 && guard < 1200) {
    out.push(p);
    p = addMonths(p, 1);
    guard += 1;
  }
  return out;
}

export function monthLabel(period) {
  const [y, m] = period.split('-').map(Number);
  return monthLabelFormatter.format(new Date(Date.UTC(y, m - 1, 1)));
}

export function formatDateLong(date) {
  if (!date) return '—';
  const [y, m, d] = date.split('-').map(Number);
  return longDateFormatter.format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatDateTimePKT(iso) {
  if (!iso) return '—';
  return pktDateTimeFormatter.format(new Date(iso)) + ' PKT';
}

export function formatDateTimeFileStamp(iso = nowIso()) {
  const d = new Date(iso);
  const parts = pktFileStampFormatter.formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}`;
}

export function addDays(date, count) {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + count));
  return dt.toISOString().slice(0, 10);
}

/**
 * Convert a rupee amount (string or number) to integer paisa without floating point math.
 * Accepts "1,250", "1250.5", 1250.50. Rejects more than 2 decimal places.
 */
export function parseMoneyToPaisa(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new HttpError(400, 'INVALID_AMOUNT', 'Amount must be a valid number.');
    }
    value = String(value);
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_AMOUNT', 'Amount is required.');
  }
  const raw = value.trim().replace(/,/g, '');
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(raw)) {
    throw new HttpError(
      400,
      'INVALID_AMOUNT',
      'Enter a valid amount with at most two decimal places.',
    );
  }
  const [rupees, decimals = ''] = raw.split('.');
  const paisa = Number(rupees) * 100 + Number((decimals + '00').slice(0, 2));
  if (!Number.isSafeInteger(paisa)) {
    throw new HttpError(400, 'INVALID_AMOUNT', 'Amount is too large.');
  }
  return paisa;
}

export function formatPaisa(paisa, { symbol = false, currency = 'Rs' } = {}) {
  const value = Number(paisa || 0) / 100;
  const formatted = paisaFormatter.format(value);
  return symbol ? `${currency} ${formatted}` : formatted;
}

export function toInt(value, fallback = 0) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function parsePagination(query, { defaultSize = 20, maxSize = 100 } = {}) {
  const page = Math.max(1, toInt(query.page, 1));
  const pageSize = Math.min(maxSize, Math.max(1, toInt(query.pageSize, defaultSize)));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function safeJsonParse(value, fallback = null) {
  if (value == null) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function jsonOrNull(value) {
  return value == null ? null : JSON.stringify(value);
}

export function validate(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(
      422,
      'VALIDATION_ERROR',
      'Please check the submitted values.',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  return result.data;
}

export function csvEscape(value) {
  if (value == null) return '';
  const s = String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) lines.push(row.map(csvEscape).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

export async function getSetting(db, key, fallback = null) {
  const row = await db.get('SELECT value FROM system_settings WHERE key = $1', [key]);
  return row ? row.value : fallback;
}

export async function getSettingsMap(db, keys) {
  if (!keys.length) return new Map();
  const rows = await db.all(
    'SELECT key, value FROM system_settings WHERE key = ANY($1::text[])',
    [keys],
  );
  return new Map(rows.map((row) => [row.key, row.value]));
}

export async function setSetting(db, key, value, userId = null) {
  await db.run(
    `INSERT INTO system_settings (key, value, updated_at, updated_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    [key, String(value), nowIso(), userId],
  );
}

/** Upsert many settings in a single round trip. */
export async function setSettings(db, values, userId = null) {
  const entries = Object.entries(values);
  if (entries.length === 0) return;
  const keys = entries.map(([key]) => key);
  const vals = entries.map(([, value]) => String(value));
  await db.run(
    `INSERT INTO system_settings (key, value, updated_at, updated_by)
     SELECT k, v, $3, $4 FROM unnest($1::text[], $2::text[]) AS t(k, v)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
    [keys, vals, nowIso(), userId],
  );
}

export async function nextCounter(db, name) {
  const row = await db.get(
    `INSERT INTO counters (name, value) VALUES ($1, 1)
     ON CONFLICT(name) DO UPDATE SET value = counters.value + 1
     RETURNING value`,
    [name],
  );
  return row.value;
}

export function padNumber(value, width = 6) {
  return String(value).padStart(width, '0');
}
