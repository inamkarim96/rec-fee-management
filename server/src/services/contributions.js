import {
  currentPeriodPKT,
  getSetting,
  HttpError,
  isValidPeriod,
  monthEnd,
  monthStart,
  nowIso,
  parseMoneyToPaisa,
  periodOf,
  periodsBetween,
  todayPKT,
} from '../util.js';
import { sessionForPeriod } from './sessions.js';
import { isFeeCategoryEnabled, loadFeeFlags, normalizeFeeFlag } from './feeSettings.js';
import { resolveDefaultTransportRate } from './transportRates.js';

/**
 * ============================================================================
 * Contribution obligations engine
 * ----------------------------------------------------------------------------
 * Obligations are the single source of truth for "what should have been paid".
 * Each obligation is split into tuition, transport, other charges and a
 * discount. Amounts are derived from effective-dated contribution rules and scheduled
 * class days, never from client input.
 *
 * Resolution priority for every category:
 *   1. student-specific rule
 *   2. class-specific rule
 *   3. legacy student fields / institution default
 *
 * Historical obligations (periods before the current month) are frozen: a
 * later contribution change never silently rewrites a previous month's records.
 * ============================================================================
 */

export const FEE_CATEGORIES = ['tuition', 'transport', 'other'];
export const PRORATION_POLICIES = ['full_month', 'daily'];

export async function classAtDate(db, studentId, date, ctx = null) {
  if (ctx) {
    const rows = ctx.histories.get(studentId) ?? [];
    const match = rows.find(
      (h) => h.start_date <= date && (h.end_date === null || h.end_date > date),
    );
    return match ? (ctx.classes.get(match.class_id) ?? null) : null;
  }
  return (
    (await db.get(
      `SELECT c.id, c.name, c.code
       FROM student_class_history h
       JOIN classes c ON c.id = h.class_id
       WHERE h.student_id = $1 AND h.start_date <= $2
         AND (h.end_date IS NULL OR h.end_date > $3)
       ORDER BY h.start_date DESC, h.id DESC
       LIMIT 1`,
      [studentId, date, date],
    )) ?? null
  );
}

async function lastKnownClassForPeriod(db, student, period, ctx = null) {
  const end = monthEnd(period);
  if (ctx) {
    const current = await classAtDate(db, student.id, end, ctx);
    if (current) return current;
    const rows = ctx.histories.get(student.id) ?? [];
    const latest = rows.find((h) => h.start_date <= end);
    if (latest) return ctx.classes.get(latest.class_id) ?? null;
    return student.class_id ? (ctx.classes.get(student.class_id) ?? null) : null;
  }
  const current = await classAtDate(db, student.id, end);
  if (current) return current;
  return (
    (await db.get(
      `SELECT c.id, c.name, c.code
       FROM student_class_history h
       JOIN classes c ON c.id = h.class_id
       WHERE h.student_id = $1 AND h.start_date <= $2
       ORDER BY h.start_date DESC, h.id DESC LIMIT 1`,
      [student.id, end],
    )) ??
    (student.class_id
      ? await db.get('SELECT id, name, code FROM classes WHERE id = $1', [student.class_id])
      : null)
  );
}

function mapRule(row, source) {
  return {
    id: row.id,
    source,
    method: row.method,
    amountPaisa: row.amount_paisa,
    discountPaisa: row.discount_paisa ?? 0,
    isExempt: Boolean(row.is_exempt),
    note: row.note ?? null,
  };
}

function ruleByScopeFromContext(ctx, { scope, studentId, classId, category, period }) {
  const key =
    scope === 'student'
      ? `student:${studentId}:${category}`
      : scope === 'class'
        ? `class:${classId}:${category}`
        : null;
  if (!key) return null;
  const rows = ctx.feeStructuresByKey.get(key);
  if (!rows) return null;
  for (const row of rows) {
    if (row.effective_from <= period && (!row.effective_to || row.effective_to >= period)) {
      return mapRule(row, scope);
    }
  }
  return null;
}

async function settingValue(db, key, fallback, ctx) {
  if (ctx) return ctx.settings.has(key) ? ctx.settings.get(key) : fallback;
  return getSetting(db, key, fallback);
}

function defaultTransportRateFromContext(ctx, period) {
  const legacy = {
    amountPaisa: Number(ctx.settings.get('default_transport_fee_paisa') || 0) || 0,
    effectiveFrom: String(ctx.settings.get('default_transport_effective_from') || ''),
  };
  return resolveDefaultTransportRate(ctx.defaultTransportRates ?? [], period, legacy);
}

async function defaultTransportRateForPeriod(db, period, ctx = null) {
  if (ctx && ctx.settings) return defaultTransportRateFromContext(ctx, period);
  const rows = await db.all(
    `SELECT id, effective_from, amount_paisa, applies_mode
     FROM default_transport_rates
     ORDER BY effective_from DESC, id DESC`,
  );
  const rates = rows.map((row) => ({
    id: row.id,
    effectiveFrom: row.effective_from,
    amountPaisa: Number(row.amount_paisa) || 0,
    appliesMode: row.applies_mode === 'only' ? 'only' : 'from',
  }));
  const legacy = {
    amountPaisa: Number(await getSetting(db, 'default_transport_fee_paisa', '0')) || 0,
    effectiveFrom: String((await getSetting(db, 'default_transport_effective_from', '')) || ''),
  };
  return resolveDefaultTransportRate(rates, period, legacy);
}

async function categoryEnabled(db, category, ctx) {
  if (category !== 'tuition' && category !== 'other') return true;
  const key = category === 'tuition' ? 'tuition_fee_enabled' : 'other_fee_enabled';
  const raw = await settingValue(db, key, '1', ctx);
  return normalizeFeeFlag(raw, true);
}

function sessionFromContext(ctx, period) {
  const date = monthStart(period);
  const matching = ctx.sessions.find((s) => s.start_date <= date && s.end_date >= date);
  if (matching) return matching;
  return ctx.sessions.find((s) => Number(s.is_current) === 1) ?? null;
}

/**
 * Load every shared lookup used while computing obligations. on the serverless
 * Vercel deployment each remote query costs real latency, so resolving rules,
 * settings, sessions and class days from memory avoids thousands of round trips.
 */
async function loadObligationContext(db, studentIds = null) {
  const historyPromise =
    studentIds && studentIds.length
      ? db.all(
          `SELECT id, student_id, class_id, start_date, end_date
           FROM student_class_history
           WHERE student_id = ANY($1::int[])
           ORDER BY student_id, start_date DESC, id DESC`,
          [studentIds],
        )
      : db.all(
          `SELECT id, student_id, class_id, start_date, end_date
           FROM student_class_history
           ORDER BY student_id, start_date DESC, id DESC`,
        );

  const [
    settingRows,
    sessionRows,
    classRows,
    historyRows,
    structureRows,
    vanRows,
    classDayRows,
    transportRows,
    defaultTransportRateRows,
  ] = await Promise.all([
    db.all('SELECT key, value FROM system_settings'),
    db.all('SELECT * FROM academic_sessions ORDER BY is_current DESC, start_date DESC, id DESC'),
    db.all('SELECT id, name, code FROM classes'),
    historyPromise,
    db.all('SELECT * FROM fee_structures ORDER BY id'),
    db.all('SELECT id, code, name, monthly_fee_paisa FROM transport_vans'),
    db.all(
      `SELECT class_id, substr(date, 1, 7) AS period, COUNT(*) AS c
       FROM scheduled_class_dates
       GROUP BY class_id, substr(date, 1, 7)`,
    ),
    db.all(
      `SELECT * FROM student_transport_history
       ${studentIds?.length ? 'WHERE student_id = ANY($1::int[])' : ''}
       ORDER BY effective_period DESC`,
      studentIds?.length ? [studentIds] : [],
    ),
    db.all(
      `SELECT id, effective_from, amount_paisa, applies_mode
       FROM default_transport_rates
       ORDER BY effective_from DESC, id DESC`,
    ),
  ]);

  const transportHistory = new Map();
  for (const row of transportRows) {
    if (!transportHistory.has(row.student_id)) transportHistory.set(row.student_id, []);
    transportHistory.get(row.student_id).push(row);
  }

  const histories = new Map();
  for (const row of historyRows) {
    if (!histories.has(row.student_id)) histories.set(row.student_id, []);
    histories.get(row.student_id).push(row);
  }
  for (const rows of histories.values()) {
    rows.sort((a, b) =>
      a.start_date === b.start_date ? b.id - a.id : a.start_date < b.start_date ? 1 : -1,
    );
  }

  const feeStructuresByKey = new Map();
  for (const row of structureRows) {
    const key =
      row.scope === 'student'
        ? `student:${row.student_id}:${row.category}`
        : row.scope === 'class'
          ? `class:${row.class_id}:${row.category}`
          : null;
    if (!key) continue;
    if (!feeStructuresByKey.has(key)) feeStructuresByKey.set(key, []);
    feeStructuresByKey.get(key).push(row);
  }
  for (const rows of feeStructuresByKey.values()) {
    rows.sort((a, b) =>
      a.effective_from === b.effective_from
        ? b.id - a.id
        : a.effective_from < b.effective_from
          ? 1
          : -1,
    );
  }

  return {
    settings: new Map(settingRows.map((row) => [row.key, row.value])),
    sessions: sessionRows,
    classes: new Map(classRows.map((row) => [row.id, row])),
    histories,
    transportHistory,
    feeStructuresByKey,
    vans: new Map(vanRows.map((row) => [row.id, row])),
    defaultTransportRates: defaultTransportRateRows.map((row) => ({
      id: row.id,
      effectiveFrom: row.effective_from,
      amountPaisa: Number(row.amount_paisa) || 0,
      appliesMode: row.applies_mode === 'only' ? 'only' : 'from',
    })),
    classDayCounts: new Map(
      classDayRows.map((row) => [`${row.class_id}:${row.period}`, Number(row.c) || 0]),
    ),
  };
}

export async function resolveRuleByScope(
  db,
  { scope, studentId, classId, category, period },
  ctx = null,
) {
  if (ctx) return ruleByScopeFromContext(ctx, { scope, studentId, classId, category, period });
  if (scope === 'student' && studentId) {
    const row = await db.get(
      `SELECT * FROM fee_structures
       WHERE scope = 'student' AND student_id = $1 AND category = $2
         AND effective_from <= $3 AND (effective_to IS NULL OR effective_to >= $4)
       ORDER BY effective_from DESC, id DESC LIMIT 1`,
      [studentId, category, period, period],
    );
    return row ? mapRule(row, 'student') : null;
  }
  if (scope === 'class' && classId) {
    const row = await db.get(
      `SELECT * FROM fee_structures
       WHERE scope = 'class' AND class_id = $1 AND category = $2
         AND effective_from <= $3 AND (effective_to IS NULL OR effective_to >= $4)
       ORDER BY effective_from DESC, id DESC LIMIT 1`,
      [classId, category, period, period],
    );
    return row ? mapRule(row, 'class') : null;
  }
  return null;
}

export async function resolveFeeRule(db, { studentId, classId, category, period }) {
  return (
    (await resolveRuleByScope(db, { scope: 'student', studentId, category, period })) ??
    (await resolveRuleByScope(db, { scope: 'class', classId, category, period }))
  );
}

/** Kept for compatibility: resolves the tuition rule only. */
export async function feeConfigFor(db, student, classId, period) {
  if (!isFeeCategoryEnabled('tuition', await loadFeeFlags(db))) return null;
  const rule = await resolveFeeRule(db, {
    studentId: student.id,
    classId,
    category: 'tuition',
    period,
  });
  if (rule) {
    return {
      method: rule.method,
      amountPaisa: rule.isExempt ? 0 : rule.amountPaisa,
      source: rule.source,
      structureId: rule.id,
      discountPaisa: rule.discountPaisa,
      isExempt: rule.isExempt,
    };
  }
  if (student.fee_method === 'class_day' && Number(student.class_day_rate_paisa) > 0) {
    return {
      method: 'class_day',
      amountPaisa: Number(student.class_day_rate_paisa),
      source: 'student_default',
      structureId: null,
      discountPaisa: 0,
      isExempt: false,
    };
  }
  if (student.fee_method === 'monthly' && Number(student.monthly_fee_paisa) > 0) {
    return {
      method: 'monthly',
      amountPaisa: Number(student.monthly_fee_paisa),
      source: 'student_default',
      structureId: null,
      discountPaisa: 0,
      isExempt: false,
    };
  }
  const fallback = Number(await getSetting(db, 'default_tuition_fee_paisa', '0')) || 0;
  if (fallback > 0) {
    return {
      method: 'monthly',
      amountPaisa: fallback,
      source: 'institution_default',
      structureId: null,
      discountPaisa: 0,
      isExempt: false,
    };
  }
  return null;
}

export async function classDayCount(db, classId, period, ctx = null) {
  if (ctx) return ctx.classDayCounts.get(`${classId}:${period}`) ?? 0;
  const row = await db.get(
    `SELECT COUNT(*) AS c FROM scheduled_class_dates
     WHERE class_id = $1 AND date BETWEEN $2 AND $3`,
    [classId, monthStart(period), monthEnd(period)],
  );
  return row.c;
}

export function cutoffPeriodFor(
  student,
  currentPeriod = currentPeriodPKT(),
  today = todayPKT(),
) {
  if (student.status === 'active') return currentPeriod;
  const date = student.status_date || today;
  const p = periodOf(date);
  return p < currentPeriod ? p : currentPeriod;
}

function daysInMonth(period) {
  return Number(monthEnd(period).slice(8, 10));
}

function daysBetweenInclusive(start, end) {
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  const a = Date.UTC(y1, m1 - 1, d1);
  const b = Date.UTC(y2, m2 - 1, d2);
  return Math.floor((b - a) / 86400000) + 1;
}

export async function prorationFor(db, student, period, ctx = null) {
  const policy = await settingValue(db, 'proration_policy', 'full_month', ctx);
  if (policy !== 'daily') return null;
  const start = monthStart(period);
  const end = monthEnd(period);
  let effectiveStart = start;
  let effectiveEnd = end;
  if (student.admission_date > effectiveStart) effectiveStart = student.admission_date;
  if (student.admission_date > end) {
    return { policy, days: 0, totalDays: daysInMonth(period), factor: 0 };
  }
  if (student.status !== 'active' && student.status_date) {
    if (student.status_date < effectiveEnd) effectiveEnd = student.status_date;
  }
  if (effectiveEnd < effectiveStart) {
    return { policy, days: 0, totalDays: daysInMonth(period), factor: 0 };
  }
  const totalDays = daysInMonth(period);
  const days = daysBetweenInclusive(effectiveStart, effectiveEnd);
  return {
    policy,
    days,
    totalDays,
    factor: Math.max(0, Math.min(1, days / totalDays)),
    effectiveStart,
    effectiveEnd,
  };
}

function applyProration(amount, proration) {
  if (!proration || proration.factor >= 1) return amount;
  return Math.round(amount * proration.factor);
}

async function tuitionResolution(db, student, classId, period, ctx = null) {
  if (!(await categoryEnabled(db, 'tuition', ctx))) {
    return {
      method: 'monthly',
      ratePaisa: 0,
      discountPaisa: 0,
      isExempt: false,
      source: 'disabled',
      structureId: null,
      note: null,
    };
  }
  const rule =
    (await resolveRuleByScope(
      db,
      {
        scope: 'student',
        studentId: student.id,
        category: 'tuition',
        period,
      },
      ctx,
    )) ??
    (await resolveRuleByScope(
      db,
      { scope: 'class', classId, category: 'tuition', period },
      ctx,
    ));
  if (rule) {
    return {
      method: rule.method,
      ratePaisa: rule.isExempt ? 0 : rule.amountPaisa,
      discountPaisa: rule.isExempt ? 0 : rule.discountPaisa,
      isExempt: rule.isExempt,
      source: rule.source,
      structureId: rule.id,
      note: rule.note,
    };
  }
  if (student.fee_method === 'class_day' && Number(student.class_day_rate_paisa) > 0) {
    return {
      method: 'class_day',
      ratePaisa: Number(student.class_day_rate_paisa),
      discountPaisa: 0,
      isExempt: false,
      source: 'student_default',
      structureId: null,
    };
  }
  if (student.fee_method === 'monthly' && Number(student.monthly_fee_paisa) > 0) {
    return {
      method: 'monthly',
      ratePaisa: Number(student.monthly_fee_paisa),
      discountPaisa: 0,
      isExempt: false,
      source: 'student_default',
      structureId: null,
    };
  }
  const fallback = Number(await settingValue(db, 'default_tuition_fee_paisa', '0', ctx)) || 0;
  return {
    method: 'monthly',
    ratePaisa: fallback,
    discountPaisa: 0,
    isExempt: false,
    source: fallback > 0 ? 'institution_default' : 'none',
    structureId: null,
  };
}

async function transportResolution(db, student, classId, period, ctx = null, { ignoreHistory = false } = {}) {
  const change = ignoreHistory
    ? null
    : ctx
      ? (ctx.transportHistory.get(student.id) ?? []).find((row) => row.effective_period <= period)
      : await db.get(
          `SELECT enabled, van_id, fee_paisa FROM student_transport_history
           WHERE student_id = $1 AND effective_period <= $2
           ORDER BY effective_period DESC LIMIT 1`,
          [student.id, period],
        );
  if (change) {
    student = { ...student, transport_enabled: change.enabled, van_id: change.van_id, transport_fee_paisa: change.fee_paisa };
  }
  // Strict opt-in: students who do not use transport never receive a transport charge.
  if (Number(student.transport_enabled) !== 1) {
    return {
      applicable: false,
      ratePaisa: 0,
      discountPaisa: 0,
      isExempt: false,
      source: 'not_applicable',
      structureId: null,
    };
  }
  const studentRule = await resolveRuleByScope(
    db,
    {
      scope: 'student',
      studentId: student.id,
      category: 'transport',
      period,
    },
    ctx,
  );
  if (studentRule) {
    return {
      applicable: true,
      ratePaisa: studentRule.isExempt ? 0 : studentRule.amountPaisa,
      discountPaisa: studentRule.isExempt ? 0 : studentRule.discountPaisa,
      isExempt: studentRule.isExempt,
      source: 'student',
      structureId: studentRule.id,
    };
  }
  const legacy = Number(student.transport_fee_paisa) || 0;
  if (legacy > 0) {
    return {
      applicable: true,
      ratePaisa: legacy,
      discountPaisa: 0,
      isExempt: false,
      source: 'student_default',
      structureId: null,
    };
  }
  if (student.van_id) {
    const van = ctx
      ? ctx.vans.get(student.van_id)
      : await db.get(
          'SELECT id, code, name, monthly_fee_paisa FROM transport_vans WHERE id = $1',
          [student.van_id],
        );
    if (van && Number(van.monthly_fee_paisa) > 0) {
      return {
        applicable: true,
        ratePaisa: Number(van.monthly_fee_paisa),
        discountPaisa: 0,
        isExempt: false,
        source: 'van',
        structureId: null,
        vanId: van.id,
        vanCode: van.code,
        vanName: van.name,
      };
    }
  }
  const classRule = await resolveRuleByScope(
    db,
    {
      scope: 'class',
      classId,
      category: 'transport',
      period,
    },
    ctx,
  );
  if (classRule) {
    return {
      applicable: true,
      ratePaisa: classRule.isExempt ? 0 : classRule.amountPaisa,
      discountPaisa: classRule.isExempt ? 0 : classRule.discountPaisa,
      isExempt: classRule.isExempt,
      source: 'class',
      structureId: classRule.id,
    };
  }
  const defaultRate = await defaultTransportRateForPeriod(db, period, ctx);
  const fallback = defaultRate.amountPaisa > 0 ? defaultRate.amountPaisa : 0;
  return {
    applicable: fallback > 0,
    ratePaisa: fallback,
    discountPaisa: 0,
    isExempt: false,
    source: fallback > 0 ? 'institution_default' : 'none',
    structureId: null,
  };
}

async function otherResolution(db, student, classId, period, ctx = null) {
  if (!(await categoryEnabled(db, 'other', ctx))) {
    return {
      applicable: false,
      ratePaisa: 0,
      discountPaisa: 0,
      isExempt: false,
      source: 'disabled',
      structureId: null,
      note: null,
    };
  }
  const rule =
    (await resolveRuleByScope(
      db,
      {
        scope: 'student',
        studentId: student.id,
        category: 'other',
        period,
      },
      ctx,
    )) ??
    (await resolveRuleByScope(
      db,
      { scope: 'class', classId, category: 'other', period },
      ctx,
    ));
  if (!rule) {
    return {
      applicable: false,
      ratePaisa: 0,
      discountPaisa: 0,
      isExempt: false,
      source: 'none',
      structureId: null,
    };
  }
  return {
    applicable: true,
    ratePaisa: rule.isExempt ? 0 : rule.amountPaisa,
    discountPaisa: rule.isExempt ? 0 : rule.discountPaisa,
    isExempt: rule.isExempt,
    source: rule.source,
    structureId: rule.id,
    note: rule.note,
  };
}

/**
 * Resolve all contribution components for a student/class/period.
 * The returned amountPaisa always equals tuition + transport + other - discount.
 */
export async function feeComponentsFor(db, student, classId, period, ctx = null) {
  const tuition = await tuitionResolution(db, student, classId, period, ctx);
  const transport = await transportResolution(db, student, classId, period, ctx);
  const other = await otherResolution(db, student, classId, period, ctx);

  let tuitionPaisa = tuition.ratePaisa;
  let classDays = null;
  if (tuition.method === 'class_day') {
    classDays = await classDayCount(db, classId, period, ctx);
    if (classDays === 0) tuitionPaisa = 0;
    else tuitionPaisa = tuition.ratePaisa * classDays;
  }
  if (tuition.isExempt) tuitionPaisa = 0;
  let transportPaisa = transport.applicable && !transport.isExempt ? transport.ratePaisa : 0;
  let otherPaisa = other.applicable && !other.isExempt ? other.ratePaisa : 0;

  const gross = tuitionPaisa + transportPaisa + otherPaisa;
  let discountPaisa = 0;
  if (!tuition.isExempt) discountPaisa += tuition.discountPaisa;
  if (transport.applicable && !transport.isExempt) discountPaisa += transport.discountPaisa;
  if (other.applicable && !other.isExempt) discountPaisa += other.discountPaisa;
  discountPaisa = Math.min(discountPaisa, gross);

  const proration = await prorationFor(db, student, period, ctx);
  if (proration && proration.factor < 1) {
    tuitionPaisa = applyProration(tuitionPaisa, proration);
    transportPaisa = applyProration(transportPaisa, proration);
    otherPaisa = applyProration(otherPaisa, proration);
    discountPaisa = applyProration(discountPaisa, proration);
  }
  const amountPaisa = Math.max(0, tuitionPaisa + transportPaisa + otherPaisa - discountPaisa);
  const session = ctx ? sessionFromContext(ctx, period) : await sessionForPeriod(db, period);
  return {
    method: tuition.method,
    amountPaisa,
    tuitionPaisa,
    transportPaisa,
    otherPaisa,
    discountPaisa,
    sessionId: session?.id ?? null,
    detail: {
      sessionId: session?.id ?? null,
      sessionName: session?.name ?? null,
      tuition: {
        source: tuition.source,
        structureId: tuition.structureId,
        method: tuition.method,
        ratePaisa: tuition.ratePaisa,
        classDays,
        isExempt: tuition.isExempt,
        grossPaisa: tuitionPaisa,
      },
      transport: {
        source: transport.source,
        structureId: transport.structureId,
        applicable: transport.applicable,
        isExempt: transport.isExempt,
        ratePaisa: transport.ratePaisa,
        grossPaisa: transportPaisa,
      },
      other: {
        source: other.source,
        structureId: other.structureId,
        applicable: other.applicable,
        isExempt: other.isExempt,
        ratePaisa: other.ratePaisa,
        grossPaisa: otherPaisa,
      },
      discountPaisa,
      proration,
    },
  };
}

export async function computeObligationsForStudent(
  db,
  student,
  ctx = null,
  currentPeriod = null,
) {
  const cutoff = cutoffPeriodFor(student, currentPeriod ?? currentPeriodPKT());
  const admissionPeriod = periodOf(student.admission_date);
  if (admissionPeriod > cutoff) return { cutoff, obligations: [] };

  const obligations = [];
  for (const period of periodsBetween(admissionPeriod, cutoff)) {
    const klass = await lastKnownClassForPeriod(db, student, period, ctx);
    if (!klass) continue;
    const config = await feeComponentsFor(db, student, klass.id, period, ctx);
    if (config.amountPaisa <= 0) continue;
    obligations.push({
      period,
      classId: klass.id,
      className: klass.name,
      method: config.method,
      amountPaisa: config.amountPaisa,
      tuitionPaisa: config.tuitionPaisa,
      transportPaisa: config.transportPaisa,
      otherPaisa: config.otherPaisa,
      discountPaisa: config.discountPaisa,
      sessionId: config.sessionId,
      detail: config.detail,
    });
  }
  return { cutoff, obligations };
}

/**
 * Rebuild obligations for one student. Periods before the current month that
 * already have an obligation are preserved unless `force` is true.
 */
export async function rebuildStudentObligations(db, studentId, { force = false } = {}) {
  const student = await db.get('SELECT * FROM students WHERE id = $1', [studentId]);
  if (!student) return;
  const { cutoff, obligations } = await computeObligationsForStudent(db, student);
  const existing = await db.all('SELECT * FROM fee_obligations WHERE student_id = $1', [studentId]);
  const existingByPeriod = new Map(existing.map((row) => [row.period, row]));
  const currentPeriod = currentPeriodPKT();
  const keep = new Set(obligations.map((o) => o.period));
  await db.transaction(async (tx) => {
    const ts = nowIso();
    for (const o of obligations) {
      const frozen =
        !force &&
        o.period < currentPeriod &&
        existingByPeriod.has(o.period);
      if (frozen) continue;
      await tx.run(
        `INSERT INTO fee_obligations
          (student_id, class_id, period, method, amount_due_paisa, detail, generated_at,
           session_id, tuition_paisa, transport_paisa, other_paisa, discount_paisa, proration)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (student_id, period) DO UPDATE SET
           class_id = excluded.class_id,
           method = excluded.method,
           amount_due_paisa = excluded.amount_due_paisa,
           detail = excluded.detail,
           generated_at = excluded.generated_at,
           session_id = excluded.session_id,
           tuition_paisa = excluded.tuition_paisa,
           transport_paisa = excluded.transport_paisa,
           other_paisa = excluded.other_paisa,
           discount_paisa = excluded.discount_paisa,
           proration = excluded.proration`,
        [
          studentId,
          o.classId,
          o.period,
          o.method,
          o.amountPaisa,
          JSON.stringify(o.detail),
          ts,
          o.sessionId,
          o.tuitionPaisa,
          o.transportPaisa,
          o.otherPaisa,
          o.discountPaisa,
          o.detail?.proration ? JSON.stringify(o.detail.proration) : null,
        ],
      );
    }
    for (const row of existing) {
      if (row.period >= currentPeriod && !keep.has(row.period)) {
        await tx.run('DELETE FROM fee_obligations WHERE student_id = $1 AND period = $2', [
          studentId,
          row.period,
        ]);
      }
    }
    await tx.run(
      `UPDATE students SET obligations_stale = 0, obligations_through = $1, updated_at = $2
       WHERE id = $3`,
      [cutoff, ts, studentId],
    );
  });
}

export async function ensureStudentObligations(db, studentId) {
  const student = await db.get(
    `SELECT id, admission_date, status, status_date, obligations_stale, obligations_through,
            transport_enabled
     FROM students WHERE id = $1`,
    [studentId],
  );
  if (!student) return;
  const cutoff = cutoffPeriodFor(student);
  if (await obligationsNeedRebuild(db, student, cutoff)) {
    await rebuildStudentObligations(db, studentId);
  }
  if (Number(student.transport_enabled) !== 1) {
    await waiveUnpaidTransport(db, studentId);
  }
}

/**
 * A student can be flagged as up to date while having no obligation rows at all
 * (for example records imported before any contribution rule or institution default
 * existed). Without this guard no contribution is ever billed, so reports show a zero
 * remaining balance. Rebuilding is safe here because there is nothing to keep.
 */
async function obligationsNeedRebuild(db, student, cutoff) {
  if (student.obligations_stale) return true;
  if (student.obligations_through !== cutoff) return true;
  if (periodOf(student.admission_date) > cutoff) return false;
  const existing = await db.get(
    'SELECT 1 AS present FROM fee_obligations WHERE student_id = $1 LIMIT 1',
    [student.id],
  );
  return !existing;
}

export async function ensureAllObligations(db) {
  const currentPeriod = currentPeriodPKT();
  const today = todayPKT();
  // One lightweight query loads student state. The expensive charge-potential
  // lookup is only needed for students who have no obligation rows at all;
  // when every student is already flagged up to date, the common read path
  // avoids both that query and loading fee flags.
  const students = await db.all(
    `SELECT s.*,
            EXISTS (SELECT 1 FROM fee_obligations o WHERE o.student_id = s.id) AS has_obligations
     FROM students s`,
  );

  const candidates = [];
  const missingCandidates = [];
  for (const student of students) {
    const cutoff = cutoffPeriodFor(student, currentPeriod, today);
    const flagNeedsUpdate =
      Boolean(student.obligations_stale) || student.obligations_through !== cutoff;
    if (flagNeedsUpdate) {
      candidates.push({ student, cutoff, flagNeedsUpdate: true });
      continue;
    }
    if (periodOf(student.admission_date) <= cutoff && !student.has_obligations) {
      missingCandidates.push({ student, cutoff });
    }
  }

  if (missingCandidates.length) {
    const feeFlags = await loadFeeFlags(db);
    const tuitionEnabled = feeFlags.tuitionFeeEnabled ? 1 : 0;
    const otherEnabled = feeFlags.otherFeeEnabled ? 1 : 0;
    const missingIds = missingCandidates.map(({ student }) => student.id);
    // has_charge_potential lets us skip students who cannot owe anything under
    // the current configuration (for example non-transport students on a
    // transport-only deployment). Without it, those students would be
    // recomputed on every request because they legitimately have no rows.
    const potentialRows = await db.all(
      `SELECT s.id,
              (
                EXISTS (
                  SELECT 1 FROM fee_structures fs
                  WHERE fs.is_exempt = 0
                    AND fs.effective_from <= $1
                    AND (fs.effective_to IS NULL OR fs.effective_to >= substr(s.admission_date, 1, 7))
                    AND (
                      (fs.category = 'transport' AND s.transport_enabled = 1)
                      OR (fs.category = 'tuition' AND $2 = 1)
                      OR (fs.category = 'other' AND $3 = 1)
                    )
                    AND (
                      (fs.scope = 'student' AND fs.student_id = s.id)
                      OR (
                        fs.scope = 'class'
                        AND (
                          fs.class_id = s.class_id
                          OR EXISTS (
                            SELECT 1 FROM student_class_history h
                            WHERE h.student_id = s.id AND h.class_id = fs.class_id
                          )
                        )
                      )
                    )
                )
                OR (
                  $2 = 1
                  AND (
                    (s.fee_method = 'monthly' AND COALESCE(s.monthly_fee_paisa, 0) > 0)
                    OR (s.fee_method = 'class_day' AND COALESCE(s.class_day_rate_paisa, 0) > 0)
                    OR EXISTS (
                      SELECT 1 FROM system_settings
                      WHERE key = 'default_tuition_fee_paisa' AND value ~ '^[1-9][0-9]*$'
                    )
                  )
                )
                OR (
                  s.transport_enabled = 1
                  AND (
                    COALESCE(s.transport_fee_paisa, 0) > 0
                    OR EXISTS (
                      SELECT 1 FROM transport_vans v
                      WHERE v.id = s.van_id AND v.monthly_fee_paisa > 0
                    )
                    OR EXISTS (
                      SELECT 1 FROM default_transport_rates r
                      WHERE r.effective_from = $1
                        AND r.applies_mode = 'only'
                        AND r.amount_paisa > 0
                    )
                    OR (
                      NOT EXISTS (
                        SELECT 1 FROM default_transport_rates r
                        WHERE r.effective_from = $1 AND r.applies_mode = 'only'
                      )
                      AND EXISTS (
                        SELECT 1 FROM default_transport_rates r
                        WHERE r.effective_from <= $1
                          AND r.applies_mode = 'from'
                          AND r.amount_paisa > 0
                          AND r.effective_from = (
                            SELECT MAX(r2.effective_from)
                            FROM default_transport_rates r2
                            WHERE r2.effective_from <= $1 AND r2.applies_mode = 'from'
                          )
                      )
                    )
                    OR (
                      NOT EXISTS (SELECT 1 FROM default_transport_rates)
                      AND EXISTS (
                        SELECT 1 FROM system_settings
                        WHERE key = 'default_transport_fee_paisa' AND value ~ '^[1-9][0-9]*$'
                      )
                    )
                  )
                )
              ) AS has_charge_potential
       FROM students s
       WHERE s.id = ANY($4::int[])`,
      [currentPeriod, tuitionEnabled, otherEnabled, missingIds],
    );
    const billable = new Set(
      potentialRows
        .filter((row) => Boolean(row.has_charge_potential))
        .map((row) => row.id),
    );
    for (const { student, cutoff } of missingCandidates) {
      if (billable.has(student.id)) {
        candidates.push({ student, cutoff, flagNeedsUpdate: false });
      }
    }
  }

  if (!candidates.length) {
    await reconcileDisabledTransportStudents(db);
    return;
  }

  const studentIds = candidates.map((candidate) => candidate.student.id);
  const [ctx, existingRows] = await Promise.all([
    loadObligationContext(db, studentIds),
    db.all('SELECT * FROM fee_obligations WHERE student_id = ANY($1::int[])', [studentIds]),
  ]);

  const existingByStudent = new Map();
  for (const row of existingRows) {
    if (!existingByStudent.has(row.student_id)) existingByStudent.set(row.student_id, []);
    existingByStudent.get(row.student_id).push(row);
  }

  const ts = nowIso();
  const upsertRows = [];
  const deletePairs = [];
  const updateByCutoff = new Map();

  for (const { student, cutoff, flagNeedsUpdate } of candidates) {
    const { obligations } = await computeObligationsForStudent(
      db,
      student,
      ctx,
      currentPeriod,
    );
    const existing = existingByStudent.get(student.id) ?? [];
    const existingByPeriod = new Map(existing.map((row) => [row.period, row]));
    const keep = new Set(obligations.map((o) => o.period));

    for (const o of obligations) {
      // Historical months that already have an obligation stay frozen.
      if (o.period < currentPeriod && existingByPeriod.has(o.period)) continue;
      upsertRows.push([
        student.id,
        o.classId,
        o.period,
        o.method,
        o.amountPaisa,
        JSON.stringify(o.detail),
        ts,
        o.sessionId,
        o.tuitionPaisa,
        o.transportPaisa,
        o.otherPaisa,
        o.discountPaisa,
        o.detail?.proration ? JSON.stringify(o.detail.proration) : null,
      ]);
    }

    for (const row of existing) {
      if (row.period >= currentPeriod && !keep.has(row.period)) deletePairs.push([student.id, row.period]);
    }

    if (flagNeedsUpdate) {
      if (!updateByCutoff.has(cutoff)) updateByCutoff.set(cutoff, []);
      updateByCutoff.get(cutoff).push(student.id);
    }
  }

  if (upsertRows.length || deletePairs.length || updateByCutoff.size) {
    await db.transaction(async (tx) => {
      const DELETE_CHUNK = 1000;
      for (let i = 0; i < deletePairs.length; i += DELETE_CHUNK) {
        const chunk = deletePairs.slice(i, i + DELETE_CHUNK);
        const params = [];
        const tuples = chunk.map(([studentId, period]) => {
          params.push(studentId, period);
          return `($${params.length - 1}, $${params.length})`;
        });
        await tx.run(
          `DELETE FROM fee_obligations WHERE (student_id, period) IN (${tuples.join(', ')})`,
          params,
        );
      }

      const UPSERT_CHUNK = 500;
      for (let i = 0; i < upsertRows.length; i += UPSERT_CHUNK) {
        const chunk = upsertRows.slice(i, i + UPSERT_CHUNK);
        const params = [];
        const tuples = chunk.map((row) => {
          const start = params.length;
          params.push(...row);
          return `(${row.map((_, index) => `$${start + index + 1}`).join(', ')})`;
        });
        await tx.run(
          `INSERT INTO fee_obligations
             (student_id, class_id, period, method, amount_due_paisa, detail, generated_at,
              session_id, tuition_paisa, transport_paisa, other_paisa, discount_paisa, proration)
           VALUES ${tuples.join(', ')}
           ON CONFLICT (student_id, period) DO UPDATE SET
             class_id = excluded.class_id,
             method = excluded.method,
             amount_due_paisa = excluded.amount_due_paisa,
             detail = excluded.detail,
             generated_at = excluded.generated_at,
             session_id = excluded.session_id,
             tuition_paisa = excluded.tuition_paisa,
             transport_paisa = excluded.transport_paisa,
             other_paisa = excluded.other_paisa,
             discount_paisa = excluded.discount_paisa,
             proration = excluded.proration`,
          params,
        );
      }

      for (const [cutoff, ids] of updateByCutoff) {
        await tx.run(
          `UPDATE students SET obligations_stale = 0, obligations_through = $1, updated_at = $2
           WHERE id = ANY($3::int[])`,
          [cutoff, ts, ids],
        );
      }
    });
  }
  await reconcileDisabledTransportStudents(db);
}

export async function markClassObligationsStale(db, classId) {
  await db.run(
    `UPDATE students SET obligations_stale = 1
     WHERE class_id = $1
        OR id IN (SELECT student_id FROM student_class_history WHERE class_id = $2)`,
    [classId, classId],
  );
}

export async function markAllObligationsStale(db) {
  await db.run('UPDATE students SET obligations_stale = 1');
}

export async function markStudentObligationsStale(db, studentId) {
  await db.run('UPDATE students SET obligations_stale = 1 WHERE id = $1', [studentId]);
}

/** Sum of expected contributions through the given period (inclusive). */
export async function expectedThrough(db, studentId, period) {
  await ensureStudentObligations(db, studentId);
  const row = await db.get(
    `SELECT COALESCE(SUM(amount_due_paisa), 0) AS total
     FROM fee_obligations WHERE student_id = $1 AND period <= $2`,
    [studentId, period],
  );
  return row.total;
}

/** Sum of valid (non-reversed, non-corrected) payments through a date. */
export async function paidThrough(db, studentId, date) {
  const row = await db.get(
    `SELECT COALESCE(SUM(amount_paisa), 0) AS total
     FROM payments WHERE student_id = $1 AND status = 'posted' AND payment_date <= $2`,
    [studentId, date],
  );
  return row.total;
}

export function paymentStatusFor(expectedPaisa, paidPaisa) {
  if (expectedPaisa === 0 && paidPaisa === 0) return 'NO_DUES';
  if (paidPaisa > expectedPaisa) return 'OVERPAID';
  if (paidPaisa === expectedPaisa) return 'PAID';
  if (paidPaisa > 0) return 'PARTIAL';
  return 'UNPAID';
}

/** Net components: the discount reduces tuition first, then transport, then other. */
export function netComponents(row) {
  let discount = row.discount_paisa ?? 0;
  let tuition = row.tuition_paisa ?? 0;
  let transport = row.transport_paisa ?? 0;
  let other = row.other_paisa ?? 0;
  const take = (value) => {
    const used = Math.min(discount, value);
    discount -= used;
    return value - used;
  };
  tuition = take(tuition);
  transport = take(transport);
  other = take(other);
  return { tuitionPaisa: tuition, transportPaisa: transport, otherPaisa: other };
}

function parseObligationDetail(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Plan the transport waiver for a student who does not use transport.
 * Payments are allocated chronologically (tuition, then transport, then other),
 * so only the unpaid net transport portion of each obligation is waived; any
 * transport already covered by posted payments is preserved to avoid creating
 * false overpayments or advance balances.
 */
function planTransportWaiver(obligations, paidPaisa) {
  let pool = Math.max(0, Number(paidPaisa) || 0);
  const sorted = [...obligations].sort(
    (a, b) => String(a.period).localeCompare(String(b.period)) || (a.id ?? 0) - (b.id ?? 0),
  );
  const plan = [];
  for (const row of sorted) {
    const net = netComponents(row);
    let transportPaid = 0;
    for (const [kind, due] of [
      ['tuition', net.tuitionPaisa],
      ['transport', net.transportPaisa],
      ['other', net.otherPaisa],
    ]) {
      if (pool <= 0) break;
      if (due <= 0) continue;
      const take = Math.min(pool, due);
      pool -= take;
      if (kind === 'transport') transportPaid += take;
    }
    const unpaidTransportPaisa = Math.max(0, net.transportPaisa - transportPaid);
    if (unpaidTransportPaisa > 0) plan.push({ row, unpaidTransportPaisa });
  }
  return plan;
}

async function applyTransportWaiverPlan(db, plan) {
  for (const { row, unpaidTransportPaisa } of plan) {
    const nextTransport = Math.max(0, Number(row.transport_paisa ?? 0) - unpaidTransportPaisa);
    const nextAmount = Math.max(0, Number(row.amount_due_paisa ?? 0) - unpaidTransportPaisa);
    const parsedDetail = parseObligationDetail(row.detail);
    let detail = parsedDetail;
    if (parsedDetail?.transport && typeof parsedDetail.transport === 'object') {
      const previousWaived = Number(parsedDetail.transport.waivedUnpaidPaisa ?? 0) || 0;
      const previousGross = Number(
        parsedDetail.transport.grossPaisa ?? row.transport_paisa ?? 0,
      );
      detail = {
        ...parsedDetail,
        transport: {
          ...parsedDetail.transport,
          grossPaisa: Math.max(0, previousGross - unpaidTransportPaisa),
          waivedUnpaidPaisa: previousWaived + unpaidTransportPaisa,
        },
      };
    }
    await db.run(
      `UPDATE fee_obligations
       SET transport_paisa = $1, amount_due_paisa = $2, detail = $3
       WHERE id = $4`,
      [
        nextTransport,
        nextAmount,
        detail ? JSON.stringify(detail) : row.detail ?? null,
        row.id,
      ],
    );
  }
}

async function waiveStudentUnpaidTransport(db, studentId) {
  const student = await db.get(
    'SELECT id, transport_enabled FROM students WHERE id = $1',
    [Number(studentId)],
  );
  if (!student || Number(student.transport_enabled) === 1) return 0;
  const obligations = await db.all(
    'SELECT * FROM fee_obligations WHERE student_id = $1 ORDER BY period ASC, id ASC',
    [student.id],
  );
  if (!obligations.some((row) => Number(row.transport_paisa ?? 0) > 0)) return 0;
  const paidRow = await db.get(
    `SELECT COALESCE(SUM(amount_paisa), 0) AS total
     FROM payments WHERE student_id = $1 AND status = 'posted'`,
    [student.id],
  );
  const plan = planTransportWaiver(obligations, paidRow?.total ?? 0);
  if (!plan.length) return 0;
  await applyTransportWaiverPlan(db, plan);
  return plan.reduce((total, item) => total + item.unpaidTransportPaisa, 0);
}

/** Waive unpaid net transport charges for a student who does not use transport. */
export async function waiveUnpaidTransport(db, studentId) {
  return db.transaction((tx) => waiveStudentUnpaidTransport(tx, studentId));
}

/**
 * Reconcile legacy or already-disabled students whose historical obligation rows
 * still carry unpaid transport charges. Safe to run on every read: partially or
 * fully paid transport rows are left untouched and fully waived rows are skipped.
 */
async function reconcileDisabledTransportStudents(db) {
  const candidates = await db.all(
    `SELECT DISTINCT o.student_id
     FROM fee_obligations o
     JOIN students s ON s.id = o.student_id
     WHERE COALESCE(s.transport_enabled, 0) = 0
       AND o.transport_paisa > 0
     ORDER BY o.student_id`,
  );
  if (!candidates.length) return 0;
  const studentIds = candidates.map((row) => row.student_id);
  const [obligations, paymentRows] = await Promise.all([
    db.all(
      `SELECT * FROM fee_obligations
       WHERE student_id = ANY($1::int[])
       ORDER BY student_id, period ASC, id ASC`,
      [studentIds],
    ),
    db.all(
      `SELECT student_id, COALESCE(SUM(amount_paisa), 0) AS total
       FROM payments
       WHERE status = 'posted' AND student_id = ANY($1::int[])
       GROUP BY student_id`,
      [studentIds],
    ),
  ]);
  const paidByStudent = new Map(
    paymentRows.map((row) => [row.student_id, Number(row.total) || 0]),
  );
  const obligationsByStudent = new Map();
  for (const row of obligations) {
    if (!obligationsByStudent.has(row.student_id)) {
      obligationsByStudent.set(row.student_id, []);
    }
    obligationsByStudent.get(row.student_id).push(row);
  }
  const plan = [];
  for (const studentId of studentIds) {
    const rows = obligationsByStudent.get(studentId) ?? [];
    if (!rows.some((row) => Number(row.transport_paisa ?? 0) > 0)) continue;
    plan.push(...planTransportWaiver(rows, paidByStudent.get(studentId) ?? 0));
  }
  if (!plan.length) return 0;
  await db.transaction((tx) => applyTransportWaiverPlan(tx, plan));
  return plan.reduce((total, item) => total + item.unpaidTransportPaisa, 0);
}

/**
 * Allocate a pool of money across obligations in chronological order,
 * tuition first, then transport, then other. Used for component reporting.
 */
export function allocatePaymentPool(obligations, amountPaisa) {
  let pool = Math.max(0, Number(amountPaisa) || 0);
  const result = {
    tuitionPaidPaisa: 0,
    transportPaidPaisa: 0,
    otherPaidPaisa: 0,
    allocatedPaisa: 0,
    unallocatedPaisa: 0,
  };
  const sorted = [...obligations].sort((a, b) =>
    String(a.period).localeCompare(String(b.period)) || (a.id ?? 0) - (b.id ?? 0),
  );
  for (const row of sorted) {
    if (pool <= 0) break;
    const net = netComponents(row);
    for (const [key, due] of [
      ['tuitionPaidPaisa', net.tuitionPaisa],
      ['transportPaidPaisa', net.transportPaisa],
      ['otherPaidPaisa', net.otherPaisa],
    ]) {
      if (pool <= 0) break;
      if (due <= 0) continue;
      const take = Math.min(pool, due);
      result[key] += take;
      result.allocatedPaisa += take;
      pool -= take;
    }
  }
  result.unallocatedPaisa = pool;
  return result;
}

export async function studentFinancials(db, studentId, { asOfDate = todayPKT() } = {}) {
  const student = await db.get('SELECT * FROM students WHERE id = $1', [studentId]);
  if (!student) return null;
  await ensureStudentObligations(db, studentId);
  const asOfPeriod = periodOf(asOfDate);
  const obligationRows = await db.all(
    `SELECT fo.*, c.name AS class_name FROM fee_obligations fo
     JOIN classes c ON c.id = fo.class_id
     WHERE fo.student_id = $1 AND fo.period <= $2
     ORDER BY fo.period ASC`,
    [studentId, asOfPeriod],
  );
  const expectedPaisa = obligationRows.reduce((acc, row) => acc + row.amount_due_paisa, 0);
  const paidPaisa = await paidThrough(db, studentId, asOfDate);
  const allocation = allocatePaymentPool(obligationRows, paidPaisa);
  const components = obligationRows.reduce(
    (acc, row) => {
      acc.tuitionPaisa += row.tuition_paisa ?? 0;
      acc.transportPaisa += row.transport_paisa ?? 0;
      acc.otherPaisa += row.other_paisa ?? 0;
      acc.discountPaisa += row.discount_paisa ?? 0;
      return acc;
    },
    { tuitionPaisa: 0, transportPaisa: 0, otherPaisa: 0, discountPaisa: 0 },
  );
  const obligations = obligationRows.map((o) => ({
    id: o.id,
    period: o.period,
    sessionId: o.session_id,
    classId: o.class_id,
    className: o.class_name,
    method: o.method,
    amountPaisa: o.amount_due_paisa,
    tuitionPaisa: o.tuition_paisa ?? 0,
    transportPaisa: o.transport_paisa ?? 0,
    otherPaisa: o.other_paisa ?? 0,
    discountPaisa: o.discount_paisa ?? 0,
    detail: o.detail ? JSON.parse(o.detail) : null,
  }));
  const currentPeriod = periodOf(asOfDate);
  const currentMonthObligation = obligations.find((o) => o.period === currentPeriod) ?? null;
  const currentMonthExpectedPaisa = currentMonthObligation?.amountPaisa ?? 0;
  const currentMonthPaidPaisa = (
    await db.get(
      `SELECT COALESCE(SUM(amount_paisa), 0) AS total
       FROM payments
       WHERE student_id = $1 AND status = 'posted'
         AND payment_date BETWEEN $2 AND $3`,
      [studentId, monthStart(currentPeriod), asOfDate],
    )
  ).total;

  // Compute net expected and remaining amounts per component across obligations.
  const netExpectedByComp = obligationRows.reduce(
    (acc, row) => {
      const net = netComponents(row);
      acc.tuition += net.tuitionPaisa;
      acc.transport += net.transportPaisa;
      acc.other += net.otherPaisa;
      return acc;
    },
    { tuition: 0, transport: 0, other: 0 },
  );

  // Current-month component balances must stay within the current month so an
  // overpayment in an earlier month does not automatically settle the current month.
  const currentMonthRow = obligationRows.find((o) => o.period === currentPeriod) ?? null;
  const currentMonthNet = currentMonthRow
    ? netComponents(currentMonthRow)
    : { tuitionPaisa: 0, transportPaisa: 0, otherPaisa: 0 };
  const currentMonthAlloc = currentMonthRow
    ? allocatePaymentPool([currentMonthRow], currentMonthPaidPaisa)
    : { tuitionPaidPaisa: 0, transportPaidPaisa: 0, otherPaidPaisa: 0 };

  const previewClassId = currentMonthObligation?.classId ?? student.class_id;
  const previewTransport = previewClassId
    ? await transportResolution(db, student, previewClassId, currentPeriod)
    : null;
  const classOrDefaultTransport = previewClassId
    ? await transportResolution(
        db,
        { ...student, transport_enabled: 1, transport_fee_paisa: null },
        previewClassId,
        currentPeriod,
        null,
        { ignoreHistory: true },
      )
    : null;
  const van = student.van_id
    ? await db.get('SELECT id, code, name, monthly_fee_paisa FROM transport_vans WHERE id = $1', [
        student.van_id,
      ])
    : null;
  const resolvedDefaultTransport = await defaultTransportRateForPeriod(db, currentPeriod);
  const defaultTransportPaisa =
    resolvedDefaultTransport.amountPaisa > 0 ? resolvedDefaultTransport.amountPaisa : 0;
  const transportAppliesToAll = false;

  return {
    asOfDate,
    asOfPeriod,
    expectedPaisa,
    paidPaisa,
    outstandingPaisa: Math.max(0, expectedPaisa - paidPaisa),
    overpaidPaisa: Math.max(0, paidPaisa - expectedPaisa),
    ...components,
    tuitionPaidPaisa: allocation.tuitionPaidPaisa,
    transportPaidPaisa: allocation.transportPaidPaisa,
    otherPaidPaisa: allocation.otherPaidPaisa,
    tuitionRemainingPaisa: Math.max(0, netExpectedByComp.tuition - allocation.tuitionPaidPaisa),
    transportRemainingPaisa: Math.max(0, netExpectedByComp.transport - allocation.transportPaidPaisa),
    otherRemainingPaisa: Math.max(0, netExpectedByComp.other - allocation.otherPaidPaisa),
    advancePaisa: allocation.unallocatedPaisa,
    currentMonthExpectedPaisa,
    currentMonthPaidPaisa,
    currentMonthOverpaidPaisa: Math.max(0, currentMonthPaidPaisa - currentMonthExpectedPaisa),
    currentMonthRemainingPaisa: Math.max(0, currentMonthExpectedPaisa - currentMonthPaidPaisa),
    currentMonthTuitionPaisa: currentMonthNet.tuitionPaisa,
    currentMonthTransportPaisa: currentMonthNet.transportPaisa,
    currentMonthOtherPaisa: currentMonthNet.otherPaisa,
    currentMonthTuitionRemainingPaisa: Math.max(
      0,
      currentMonthNet.tuitionPaisa - currentMonthAlloc.tuitionPaidPaisa,
    ),
    currentMonthTransportRemainingPaisa: Math.max(
      0,
      currentMonthNet.transportPaisa - currentMonthAlloc.transportPaidPaisa,
    ),
    currentMonthStatus: paymentStatusFor(currentMonthExpectedPaisa, currentMonthPaidPaisa),
    currentMonthObligation,
    transportConfig: {
      enabled: Boolean(student.transport_enabled),
      appliesToAll: transportAppliesToAll,
      vanId: student.van_id ?? null,
      vanCode: van?.code ?? null,
      vanName: van?.name ?? null,
      vanRatePaisa: van?.monthly_fee_paisa ?? null,
      customFeePaisa: student.transport_fee_paisa ?? null,
      effectiveRatePaisa: previewTransport?.applicable && !previewTransport.isExempt ? previewTransport.ratePaisa : 0,
      defaultRatePaisa: Number(student.transport_enabled) === 1
        ? van?.monthly_fee_paisa > 0
          ? Number(van.monthly_fee_paisa)
          : classOrDefaultTransport?.applicable && !classOrDefaultTransport.isExempt
            ? classOrDefaultTransport.ratePaisa
            : defaultTransportPaisa
        : 0,
      isExempt: Boolean(previewTransport?.isExempt),
      source: previewTransport?.source ?? 'not_applicable',
    },
    status: paymentStatusFor(expectedPaisa, paidPaisa),
    obligations,
  };
}

/**
 * Aggregate contribution components and collections for a scope. Used by the dashboard,
 * session report and class-wise report so tuition/transport are reported
 * separately and consistently.
 */
export async function feeComponentTotals(
  db,
  {
    fromPeriod,
    toPeriod,
    fromDate,
    toDate,
    classId,
    studentId,
    sessionId,
    activeTransportOnly = false,
    activeDuesOnly = false,
  } = {},
) {
  const startPeriod = fromPeriod || (fromDate ? periodOf(fromDate) : null);
  const endPeriod = toPeriod || (toDate ? periodOf(toDate) : null);
  const where = [];
  const params = [];
  const ph = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (startPeriod) where.push(`period >= ${ph(startPeriod)}`);
  if (endPeriod) where.push(`period <= ${ph(endPeriod)}`);
  if (classId) where.push(`class_id = ${ph(Number(classId))}`);
  if (studentId) where.push(`student_id = ${ph(Number(studentId))}`);
  if (sessionId) where.push(`session_id = ${ph(Number(sessionId))}`);
  if (activeTransportOnly) {
    where.push(
      "student_id IN (SELECT id FROM students WHERE status = 'active' AND transport_enabled = 1)",
    );
  } else if (activeDuesOnly) {
    where.push("student_id IN (SELECT id FROM students WHERE status = 'active')");
  }
  const payWhere = ["status = 'posted'"];
  const payParams = [];
  const payPh = (value) => {
    payParams.push(value);
    return `$${payParams.length}`;
  };
  const payStartDate = fromDate || (fromPeriod ? monthStart(fromPeriod) : null);
  const payEndDate = toDate || (toPeriod ? monthEnd(toPeriod) : null);
  if (payStartDate) payWhere.push(`payment_date >= ${payPh(payStartDate)}`);
  if (payEndDate) payWhere.push(`payment_date <= ${payPh(payEndDate)}`);
  if (classId) payWhere.push(`class_id = ${payPh(Number(classId))}`);
  if (studentId) payWhere.push(`student_id = ${payPh(Number(studentId))}`);
  if (sessionId) payWhere.push(`session_id = ${payPh(Number(sessionId))}`);
  if (activeTransportOnly) {
    payWhere.push(
      "student_id IN (SELECT id FROM students WHERE status = 'active' AND transport_enabled = 1)",
    );
  }
  const [obligations, payments] = await Promise.all([
    db.all(
      `SELECT id, student_id, period, class_id, amount_due_paisa, tuition_paisa,
              transport_paisa, other_paisa, discount_paisa
       FROM fee_obligations
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY student_id, period, id`,
      params,
    ),
    db.all(
      `SELECT student_id, periodOfPayment AS period, SUM(amount_paisa) AS paid
       FROM (
         SELECT student_id, substr(payment_date, 1, 7) AS periodOfPayment, amount_paisa
         FROM payments WHERE ${payWhere.join(' AND ')}
       ) AS p GROUP BY student_id, periodOfPayment`,
      payParams,
    ),
  ]);

  const obligationGroups = new Map();
  const paidByKey = new Map();
  const totals = {
    tuitionExpectedPaisa: 0,
    transportExpectedPaisa: 0,
    otherExpectedPaisa: 0,
    discountPaisa: 0,
    expectedPaisa: 0,
    collectedPaisa: 0,
    outstandingPaisa: 0,
    tuitionCollectedPaisa: 0,
    transportCollectedPaisa: 0,
    otherCollectedPaisa: 0,
    netTuitionPaisa: 0,
    advancePaisa: 0,
    obligations: 0,
    students: 0,
    transactions: 0,
  };
  const studentSet = new Set();
  for (const row of obligations) {
    const net = netComponents(row);
    totals.tuitionExpectedPaisa += row.tuition_paisa ?? 0;
    totals.transportExpectedPaisa += row.transport_paisa ?? 0;
    totals.otherExpectedPaisa += row.other_paisa ?? 0;
    totals.discountPaisa += row.discount_paisa ?? 0;
    totals.netTuitionPaisa += net.tuitionPaisa;
    totals.expectedPaisa += row.amount_due_paisa;
    totals.obligations += 1;
    studentSet.add(row.student_id);
    const key = `${row.student_id}:${row.period}`;
    if (!obligationGroups.has(key)) obligationGroups.set(key, []);
    obligationGroups.get(key).push(row);
  }
  for (const row of payments) {
    const key = `${row.student_id}:${row.period}`;
    const group = obligationGroups.get(key) ?? [];
    const allocation = allocatePaymentPool(group, row.paid);
    paidByKey.set(key, (paidByKey.get(key) ?? 0) + Number(row.paid || 0));
    totals.collectedPaisa += row.paid;
    totals.tuitionCollectedPaisa += allocation.tuitionPaidPaisa;
    totals.transportCollectedPaisa += allocation.transportPaidPaisa;
    totals.otherCollectedPaisa += allocation.otherPaidPaisa;
    totals.advancePaisa += allocation.unallocatedPaisa;
  }
  let perStudentOutstanding = 0;
  for (const [key, group] of obligationGroups) {
    const due = group.reduce((sum, item) => sum + Number(item.amount_due_paisa || 0), 0);
    const paid = paidByKey.get(key) ?? 0;
    perStudentOutstanding += Math.max(0, due - paid);
  }
  totals.students = studentSet.size;
  totals.outstandingPaisa = perStudentOutstanding;
  return totals;
}

export async function summarizeTransportDefaultImpact(db, month = null) {
  const period = isValidPeriod(month) ? month : currentPeriodPKT();
  const [students, ctx] = await Promise.all([
    db.all(
      `SELECT id, class_id, transport_enabled, van_id, transport_fee_paisa
       FROM students
       WHERE status = 'active' AND transport_enabled = 1`,
    ),
    loadObligationContext(db),
  ]);
  const resolvedDefault = defaultTransportRateFromContext(ctx, period);
  const defaultRatePaisa = resolvedDefault.amountPaisa;
  const effectiveFrom = defaultRatePaisa > 0 ? resolvedDefault.effectiveFrom : '';
  const nextScheduled = (ctx.defaultTransportRates ?? [])
    .filter((rate) => rate.effectiveFrom > period)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1))[0] ?? null;
  const overriddenCounts = {
    studentRule: 0,
    studentCustom: 0,
    vanRate: 0,
    classRule: 0,
  };
  let affectedCount = 0;
  for (const student of students) {
    const resolved = await transportResolution(db, student, student.class_id, period, ctx);
    if (resolved.source === 'student') overriddenCounts.studentRule += 1;
    else if (resolved.source === 'student_default') overriddenCounts.studentCustom += 1;
    else if (resolved.source === 'van') overriddenCounts.vanRate += 1;
    else if (resolved.source === 'class') overriddenCounts.classRule += 1;
    else if (resolved.source === 'institution_default' || resolved.source === 'none') {
      affectedCount += 1;
    }
  }
  const overriddenTotal =
    overriddenCounts.studentRule +
    overriddenCounts.studentCustom +
    overriddenCounts.vanRate +
    overriddenCounts.classRule;
  return {
    month: period,
    defaultRatePaisa,
    effectiveFrom,
    appliesMode: resolvedDefault.appliesMode ?? 'from',
    effectiveForMonth: defaultRatePaisa > 0,
    nextScheduledRate: nextScheduled
      ? {
          effectiveFrom: nextScheduled.effectiveFrom,
          amountPaisa: nextScheduled.amountPaisa,
          appliesMode: nextScheduled.appliesMode ?? 'from',
        }
      : null,
    totalActiveTransportStudents: students.length,
    affectedCount,
    overriddenTotal,
    overriddenCounts,
  };
}

export async function generateMonthlyObligations(db, { period, user, notes } = {}) {
  if (!isValidPeriod(period)) {
    throw new HttpError(422, 'INVALID_MONTH', 'Enter a valid month (YYYY-MM).');
  }
  await ensureAllObligations(db);
  const ts = nowIso();
  const { id, summary, session } = await db.transaction(async (tx) => {
    const summaryRow = await tx.get(
      `SELECT COUNT(*) AS obligations, COUNT(DISTINCT student_id) AS students,
              COALESCE(SUM(amount_due_paisa), 0) AS total,
              COALESCE(SUM(tuition_paisa), 0) AS tuition,
              COALESCE(SUM(transport_paisa), 0) AS transport,
              COALESCE(SUM(other_paisa), 0) AS other,
              COALESCE(SUM(discount_paisa), 0) AS discount
       FROM fee_obligations WHERE period = $1`,
      [period],
    );
    const sessionRow = await sessionForPeriod(tx, period);
    const result = await tx.run(
      `INSERT INTO fee_generation_runs
        (period, session_id, students_count, obligations_count, total_paisa,
         generated_by, created_at, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        period,
        sessionRow?.id ?? null,
        summaryRow.students,
        summaryRow.obligations,
        summaryRow.total,
        user?.id ?? null,
        ts,
        notes || null,
      ],
    );
    return { id: Number(result.lastInsertRowid), summary: summaryRow, session: sessionRow };
  });
  if (user) {
    await writeAuditSafe(db, {
      user,
      action: 'fees.generate',
      entityType: 'fee_obligations',
      entityId: period,
      newValues: {
        period,
        sessionId: session?.id ?? null,
        students: summary.students,
        obligations: summary.obligations,
        totalPaisa: summary.total,
        tuitionPaisa: summary.tuition,
        transportPaisa: summary.transport,
        otherPaisa: summary.other,
        discountPaisa: summary.discount,
        runId: id,
      },
      reason: notes || null,
    });
  }
  return {
    runId: id,
    period,
    session: session ? { id: session.id, name: session.name } : null,
    students: summary.students,
    obligations: summary.obligations,
    totalPaisa: summary.total,
    tuitionPaisa: summary.tuition,
    transportPaisa: summary.transport,
    otherPaisa: summary.other,
    discountPaisa: summary.discount,
  };
}

// Local import avoids a circular dependency at module evaluation time.
import { writeAudit as writeAuditSafe } from '../audit.js';

/** Validate a student's class at a given date. */
export async function assertStudentClassAtDate(db, studentId, classId, date) {
  const klass = await classAtDate(db, studentId, date);
  if (!klass) {
    const student = await db.get('SELECT admission_date FROM students WHERE id = $1', [studentId]);
    if (student && date < student.admission_date) {
      // Backdated payments are allowed before admission. No class history can
      // exist for that date, so trust the class the collector selected.
      const selected = await db.get('SELECT id, name, code FROM classes WHERE id = $1', [classId]);
      return selected
        ? { ok: true, class: selected }
        : { ok: false, message: 'Class not found.' };
    }
    return { ok: false, message: 'No class assignment found for this student on that date.' };
  }
  if (klass.id !== classId) {
    return {
      ok: false,
      message: `This student was in ${klass.name} on the selected date, not the selected class.`,
      actualClass: klass,
    };
  }
  return { ok: true, class: klass };
}

export function parseAmountInput(value) {
  return parseMoneyToPaisa(value);
}
