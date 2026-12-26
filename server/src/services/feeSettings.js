import { getSetting } from '../util.js';

/**
 * Super Admin controlled switches for fee categories that can be hidden from
 * the whole system. Transport is always available; tuition and other charges
 * default to enabled so existing deployments keep working unchanged.
 */
export const FEE_FLAG_KEYS = {
  tuition: 'tuition_fee_enabled',
  other: 'other_fee_enabled',
};

export function normalizeFeeFlag(value, fallback = true) {
  if (typeof value === 'boolean') return value;
  if (value === undefined || value === null) return fallback;
  const text = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(text)) return true;
  if (['0', 'false', 'no', 'off'].includes(text)) return false;
  return fallback;
}

export function normalizeFeeFlagSetting(value, fallback = true) {
  return normalizeFeeFlag(value, fallback) ? '1' : '0';
}

export function feeFlagsFromSource(source) {
  const read = (key, camel, fallback) => {
    if (!source) return fallback;
    if (typeof source.get === 'function') {
      if (source.has(key)) return normalizeFeeFlag(source.get(key), fallback);
    } else if (Object.prototype.hasOwnProperty.call(source, key)) {
      return normalizeFeeFlag(source[key], fallback);
    } else if (Object.prototype.hasOwnProperty.call(source, camel)) {
      return normalizeFeeFlag(source[camel], fallback);
    }
    return fallback;
  };
  return {
    tuitionFeeEnabled: read('tuition_fee_enabled', 'tuitionFeeEnabled', true),
    otherFeeEnabled: read('other_fee_enabled', 'otherFeeEnabled', true),
  };
}

export async function loadFeeFlags(db) {
  const [tuition, other] = await Promise.all([
    getSetting(db, FEE_FLAG_KEYS.tuition, '1'),
    getSetting(db, FEE_FLAG_KEYS.other, '1'),
  ]);
  return {
    tuitionFeeEnabled: normalizeFeeFlag(tuition, true),
    otherFeeEnabled: normalizeFeeFlag(other, true),
  };
}

export function isFeeCategoryEnabled(category, source) {
  if (category === 'tuition') return feeFlagsFromSource(source).tuitionFeeEnabled;
  if (category === 'other') return feeFlagsFromSource(source).otherFeeEnabled;
  return true;
}

/** Transport-only deployments bill active students who opted into transport. */
export function isTransportOnlyMode(source) {
  const flags = feeFlagsFromSource(source);
  return !flags.tuitionFeeEnabled && !flags.otherFeeEnabled;
}

/** Student is part of the expected-dues cohort for the current fee switches. */
export function isDuesMember(student, source) {
  if (!student || student.status !== 'active') return false;
  if (isTransportOnlyMode(source) && Number(student.transport_enabled) !== 1) return false;
  return true;
}

/** SQL predicate matching isDuesMember for a students table alias. */
export function duesMemberSql(alias, source) {
  const active = `${alias}.status = 'active'`;
  return isTransportOnlyMode(source)
    ? `${active} AND ${alias}.transport_enabled = 1`
    : active;
}

export async function isFeeCategoryEnabledInDb(db, category) {
  if (category !== 'tuition' && category !== 'other') return true;
  return isFeeCategoryEnabled(category, await loadFeeFlags(db));
}
