import { HttpError, getSetting } from '../util.js';

export const DEFAULT_PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash', active: true },
  { value: 'bank', label: 'Bank Transfer', active: true },
  { value: 'easypaisa', label: 'EasyPaisa', active: false },
  { value: 'online', label: 'Online', active: true },
  { value: 'other', label: 'Other', active: true },
];

const SLUG_RE = /^[a-z0-9_-]{1,30}$/;

export function normalizePaymentMethodsList(input) {
  let raw = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      throw new HttpError(422, 'INVALID_PAYMENT_METHODS', 'Payment methods must be valid JSON.');
    }
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpError(422, 'INVALID_PAYMENT_METHODS', 'At least one payment method is required.');
  }

  const seen = new Set();
  const normalized = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      throw new HttpError(422, 'INVALID_PAYMENT_METHODS', 'Each payment method must be an object.');
    }
    const value = String(item.value ?? '').trim().toLowerCase();
    const label = String(item.label ?? '').trim();
    const active = item.active !== false && item.active !== 0 && item.active !== '0';
    if (!SLUG_RE.test(value)) {
      throw new HttpError(
        422,
        'INVALID_PAYMENT_METHOD_CODE',
        `Payment method code "${value}" must use 1–30 lowercase letters, numbers, underscores or hyphens.`,
      );
    }
    if (!label || label.length > 60) {
      throw new HttpError(
        422,
        'INVALID_PAYMENT_METHOD_LABEL',
        `Payment method "${value}" requires a display label (1–60 characters).`,
      );
    }
    if (seen.has(value)) {
      throw new HttpError(422, 'DUPLICATE_PAYMENT_METHOD', `Duplicate payment method code: "${value}".`);
    }
    seen.add(value);
    normalized.push({ value, label, active });
  }

  if (!normalized.some((m) => m.active)) {
    throw new HttpError(
      422,
      'NO_ACTIVE_PAYMENT_METHODS',
      'At least one payment method must remain active.',
    );
  }
  return normalized;
}

export async function getPaymentMethods(db) {
  const raw = await getSetting(db, 'payment_methods', null);
  if (!raw) return DEFAULT_PAYMENT_METHODS.map((m) => ({ ...m }));
  try {
    return normalizePaymentMethodsList(raw);
  } catch {
    return DEFAULT_PAYMENT_METHODS.map((m) => ({ ...m }));
  }
}

export async function getActivePaymentMethods(db) {
  const all = await getPaymentMethods(db);
  return all.filter((m) => m.active).map(({ value, label }) => ({ value, label }));
}

export async function getDefaultPaymentMethod(db) {
  const active = await getActivePaymentMethods(db);
  const configured = String(await getSetting(db, 'default_payment_method', 'cash')).trim().toLowerCase();
  if (active.some((m) => m.value === configured)) return configured;
  return active[0]?.value ?? 'cash';
}

export function methodLabelMap(methods) {
  return new Map((methods ?? DEFAULT_PAYMENT_METHODS).map((m) => [m.value, m.label]));
}

export function resolveMethodLabel(code, methodsOrMap = null) {
  if (!code) return '—';
  const key = String(code);
  if (methodsOrMap instanceof Map) {
    if (methodsOrMap.has(key)) return methodsOrMap.get(key);
  } else if (Array.isArray(methodsOrMap)) {
    const found = methodsOrMap.find((m) => m.value === key);
    if (found) return found.label;
  }
  const fallback = DEFAULT_PAYMENT_METHODS.find((m) => m.value === key);
  if (fallback) return fallback.label;
  return key.charAt(0).toUpperCase() + key.slice(1);
}
