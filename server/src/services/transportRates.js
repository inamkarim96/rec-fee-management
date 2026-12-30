import { nowIso, setSettings } from '../util.js';

function normalizeAppliesMode(mode) {
  return mode === 'only' ? 'only' : 'from';
}

export function mapDefaultTransportRate(row) {
  return {
    id: row.id ?? null,
    effectiveFrom: row.effective_from,
    amountPaisa: Number(row.amount_paisa) || 0,
    appliesMode: normalizeAppliesMode(row.applies_mode),
    note: row.note ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export async function listDefaultTransportRates(db) {
  const rows = await db.all(
    `SELECT id, effective_from, amount_paisa, applies_mode, note, created_at, updated_at
     FROM default_transport_rates
     ORDER BY effective_from DESC, applies_mode DESC, id DESC`,
  );
  return rows.map(mapDefaultTransportRate);
}

/**
 * Latest continuing ("from") rate. This is the whole institution default and
 * deliberately ignores month-specific ("only") rows so the two never mix.
 */
export function latestContinuingDefaultTransportRate(rates) {
  const list = Array.isArray(rates) ? rates : [];
  let best = null;
  for (const rate of list) {
    const mode = normalizeAppliesMode(rate.appliesMode ?? rate.applies_mode);
    if (mode === 'only') continue;
    const effectiveFrom = String(rate.effectiveFrom ?? rate.effective_from ?? '');
    const amountPaisa = Number(rate.amountPaisa ?? rate.amount_paisa) || 0;
    const id = Number(rate.id ?? 0);
    if (
      !best ||
      effectiveFrom > best.effectiveFrom ||
      (effectiveFrom === best.effectiveFrom && id > best.id)
    ) {
      best = { effectiveFrom, amountPaisa, id };
    }
  }
  return best
    ? { effectiveFrom: best.effectiveFrom, amountPaisa: best.amountPaisa, appliesMode: 'from' }
    : null;
}

/**
 * Resolve the institution default transport rate for a month.
 * Priority:
 *   1. A month-only entry for exactly this month.
 *   2. The latest continuing ("from") entry at or before this month.
 *   3. Legacy single-value settings when no schedule rows exist.
 */
export function resolveDefaultTransportRate(rates, period, legacy = null) {
  const list = Array.isArray(rates) ? rates : [];
  const normalized = list.map((rate) => ({
    id: rate.id ?? 0,
    effectiveFrom: String(rate.effectiveFrom ?? rate.effective_from ?? ''),
    amountPaisa: Number(rate.amountPaisa ?? rate.amount_paisa) || 0,
    appliesMode: normalizeAppliesMode(rate.appliesMode ?? rate.applies_mode),
  }));

  const only = normalized.find(
    (rate) => rate.effectiveFrom === period && rate.appliesMode === 'only',
  );
  if (only) {
    return {
      effectiveFrom: only.effectiveFrom,
      amountPaisa: only.amountPaisa,
      appliesMode: 'only',
    };
  }

  let best = null;
  for (const rate of normalized) {
    if (rate.appliesMode === 'only') continue;
    if (!rate.effectiveFrom || rate.effectiveFrom > period) continue;
    if (
      !best ||
      rate.effectiveFrom > best.effectiveFrom ||
      (rate.effectiveFrom === best.effectiveFrom && Number(rate.id) > Number(best.id))
    ) {
      best = rate;
    }
  }
  if (best) {
    return {
      effectiveFrom: best.effectiveFrom,
      amountPaisa: best.amountPaisa,
      appliesMode: 'from',
    };
  }
  if (list.length > 0) {
    return { effectiveFrom: '', amountPaisa: 0, appliesMode: 'from' };
  }

  const raw = Number(legacy?.amountPaisa ?? 0) || 0;
  const legacyFrom = String(legacy?.effectiveFrom ?? '');
  if (raw > 0 && (!legacyFrom || period >= legacyFrom)) {
    return { effectiveFrom: legacyFrom, amountPaisa: raw, appliesMode: 'from' };
  }
  return { effectiveFrom: '', amountPaisa: 0, appliesMode: 'from' };
}

export async function upsertDefaultTransportRate(
  db,
  { effectiveFrom, amountPaisa, appliesMode = 'from', note = null, userId = null },
) {
  const ts = nowIso();
  // A continuing default ("from") and a month-only override ("only") can share
  // the same month. The month-only row overrides that month without replacing
  // the continuing default that later months continue to use.
  const result = await db.run(
    `INSERT INTO default_transport_rates
       (effective_from, amount_paisa, applies_mode, note, created_by, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6)
     ON CONFLICT (effective_from, applies_mode) DO UPDATE SET
       amount_paisa = EXCLUDED.amount_paisa,
       note = COALESCE(EXCLUDED.note, default_transport_rates.note),
       updated_at = EXCLUDED.updated_at
     RETURNING id, effective_from, amount_paisa, applies_mode, note, created_at, updated_at`,
    [
      effectiveFrom,
      Math.max(0, Math.floor(Number(amountPaisa) || 0)),
      normalizeAppliesMode(appliesMode),
      note,
      userId,
      ts,
    ],
  );
  return result.rows?.[0] ? mapDefaultTransportRate(result.rows[0]) : null;
}

export async function deleteDefaultTransportRate(db, effectiveFrom, appliesMode = null) {
  if (appliesMode) {
    const result = await db.run(
      'DELETE FROM default_transport_rates WHERE effective_from = $1 AND applies_mode = $2',
      [effectiveFrom, normalizeAppliesMode(appliesMode)],
    );
    return Number(result.changes) > 0;
  }
  const result = await db.run(
    'DELETE FROM default_transport_rates WHERE effective_from = $1',
    [effectiveFrom],
  );
  return Number(result.changes) > 0;
}

/**
 * Keep legacy system_settings aligned with the whole institution default only.
 * Month-specific prices are never copied into these legacy whole-default keys.
 */
export async function syncDefaultTransportSettings(db, userId = null) {
  const rates = await listDefaultTransportRates(db);
  const latest = latestContinuingDefaultTransportRate(rates);
  const current = latest ?? { effectiveFrom: '', amountPaisa: 0, appliesMode: 'from' };
  await setSettings(
    db,
    {
      default_transport_fee_paisa: String(current.amountPaisa),
      default_transport_effective_from: current.amountPaisa > 0 ? current.effectiveFrom : '',
    },
    userId,
  );
  return current;
}
