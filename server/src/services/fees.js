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

/**
 * ============================================================================
 * Fee obligations engine
 * ----------------------------------------------------------------------------
 * Obligations are the single source of truth for "what should have been paid".
 * Each obligation is split into tuition, transport, other charges and a
 * discount. Amounts are derived from effective-dated fee rules and scheduled
 * class days, never from client input.
 *
 * Resolution priority for every category:
 *   1. student-specific rule
 *   2. class-specific rule
 *   3. legacy student fields / institution default
 *
 * Historical obligations (periods before the current month) are frozen: a
 * later fee change never silently rewrites a previous month's records.
 * ============================================================================
 */

export const FEE_CATEGORIES = ['tuition', 'transport', 'other'];
export const PRORATION_POLICIES = ['full_month', 'daily'];

export function classAtDate(db, studentId, date) {
  return (
    db
      .prepare(
        `SELECT c.id, c.name, c.code
         FROM student_class_history h
         JOIN classes c ON c.id = h.class_id
         WHERE h.student_id = ? AND h.start_date <= ?
           AND (h.end_date IS NULL OR h.end_date > ?)
         ORDER BY h.start_date DESC, h.id DESC
         LIMIT 1`,
      )
      .get(studentId, date, date) ?? null
  );
}

function lastKnownClassForPeriod(db, student, period) {
  const end = monthEnd(period);
  const current = classAtDate(db, student.id, end);
  if (current) return current;
  return (
    db
      .prepare(
        `SELECT c.id, c.name, c.code
         FROM student_class_history h
         JOIN classes c ON c.id = h.class_id
         WHERE h.student_id = ? AND h.start_date <= ?
         ORDER BY h.start_date DESC, h.id DESC LIMIT 1`,
      )
      .get(student.id, end) ??
    (student.class_id
      ? db.prepare('SELECT id, name, code FROM classes WHERE id = ?').get(student.class_id)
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

export function resolveRuleByScope(db, { scope, studentId, classId, category, period }) {
  if (scope === 'student' && studentId) {
    const row = db
      .prepare(
        `SELECT * FROM fee_structures
         WHERE scope = 'student' AND student_id = ? AND category = ?
           AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
         ORDER BY effective_from DESC, id DESC LIMIT 1`,
      )
      .get(studentId, category, period, period);
    return row ? mapRule(row, 'student') : null;
  }
  if (scope === 'class' && classId) {
    const row = db
      .prepare(
        `SELECT * FROM fee_structures
         WHERE scope = 'class' AND class_id = ? AND category = ?
           AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
         ORDER BY effective_from DESC, id DESC LIMIT 1`,
      )
      .get(classId, category, period, period);
    return row ? mapRule(row, 'class') : null;
  }
  return null;
}

export function resolveFeeRule(db, { studentId, classId, category, period }) {
  return (
    resolveRuleByScope(db, { scope: 'student', studentId, category, period }) ??
    resolveRuleByScope(db, { scope: 'class', classId, category, period })
  );
}

/** Kept for compatibility: resolves the tuition rule only. */
export function feeConfigFor(db, student, classId, period) {
  const rule = resolveFeeRule(db, {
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
  const fallback = Number(getSetting(db, 'default_tuition_fee_paisa', '0')) || 0;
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

export function classDayCount(db, classId, period) {
  return db
    .prepare(
      `SELECT COUNT(*) AS c FROM scheduled_class_dates
       WHERE class_id = ? AND date BETWEEN ? AND ?`,
    )
    .get(classId, monthStart(period), monthEnd(period)).c;
}

export function cutoffPeriodFor(student) {
  const current = currentPeriodPKT();
  if (student.status === 'active') return current;
  const date = student.status_date || todayPKT();
  const p = periodOf(date);
  return p < current ? p : current;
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

export function prorationFor(db, student, period) {
  const policy = getSetting(db, 'proration_policy', 'full_month');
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

function tuitionResolution(db, student, classId, period) {
  const rule = resolveRuleByScope(db, {
    scope: 'student',
    studentId: student.id,
    category: 'tuition',
    period,
  }) ?? resolveRuleByScope(db, { scope: 'class', classId, category: 'tuition', period });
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
  const fallback = Number(getSetting(db, 'default_tuition_fee_paisa', '0')) || 0;
  return {
    method: 'monthly',
    ratePaisa: fallback,
    discountPaisa: 0,
    isExempt: false,
    source: fallback > 0 ? 'institution_default' : 'none',
    structureId: null,
  };
}

function transportResolution(db, student, classId, period) {
  const studentRule = resolveRuleByScope(db, {
    scope: 'student',
    studentId: student.id,
    category: 'transport',
    period,
  });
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
  if (!student.transport_enabled) {
    return {
      applicable: false,
      ratePaisa: 0,
      discountPaisa: 0,
      isExempt: false,
      source: 'not_applicable',
      structureId: null,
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
  const classRule = resolveRuleByScope(db, {
    scope: 'class',
    classId,
    category: 'transport',
    period,
  });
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
  const fallback = Number(getSetting(db, 'default_transport_fee_paisa', '0')) || 0;
  return {
    applicable: fallback > 0,
    ratePaisa: fallback,
    discountPaisa: 0,
    isExempt: false,
    source: fallback > 0 ? 'institution_default' : 'none',
    structureId: null,
  };
}

function otherResolution(db, student, classId, period) {
  const rule = resolveRuleByScope(db, {
    scope: 'student',
    studentId: student.id,
    category: 'other',
    period,
  }) ?? resolveRuleByScope(db, { scope: 'class', classId, category: 'other', period });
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
 * Resolve all fee components for a student/class/period.
 * The returned amountPaisa always equals tuition + transport + other - discount.
 */
export function feeComponentsFor(db, student, classId, period) {
  const tuition = tuitionResolution(db, student, classId, period);
  const transport = transportResolution(db, student, classId, period);
  const other = otherResolution(db, student, classId, period);

  let tuitionPaisa = tuition.ratePaisa;
  let classDays = null;
  if (tuition.method === 'class_day') {
    classDays = classDayCount(db, classId, period);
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

  const proration = prorationFor(db, student, period);
  if (proration && proration.factor < 1) {
    tuitionPaisa = applyProration(tuitionPaisa, proration);
    transportPaisa = applyProration(transportPaisa, proration);
    otherPaisa = applyProration(otherPaisa, proration);
    discountPaisa = applyProration(discountPaisa, proration);
  }
  const amountPaisa = Math.max(0, tuitionPaisa + transportPaisa + otherPaisa - discountPaisa);
  const session = sessionForPeriod(db, period);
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

export function computeObligationsForStudent(db, student) {
  const cutoff = cutoffPeriodFor(student);
  const admissionPeriod = periodOf(student.admission_date);
  if (admissionPeriod > cutoff) return { cutoff, obligations: [] };

  const obligations = [];
  for (const period of periodsBetween(admissionPeriod, cutoff)) {
    const klass = lastKnownClassForPeriod(db, student, period);
    if (!klass) continue;
    const config = feeComponentsFor(db, student, klass.id, period);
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
export function rebuildStudentObligations(db, studentId, { force = false } = {}) {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) return;
  const { cutoff, obligations } = computeObligationsForStudent(db, student);
  const existing = db
    .prepare('SELECT * FROM fee_obligations WHERE student_id = ?')
    .all(studentId);
  const existingByPeriod = new Map(existing.map((row) => [row.period, row]));
  const currentPeriod = currentPeriodPKT();
  const keep = new Set(obligations.map((o) => o.period));
  const run = db.transaction(() => {
    const upsert = db.prepare(
      `INSERT INTO fee_obligations
        (student_id, class_id, period, method, amount_due_paisa, detail, generated_at,
         session_id, tuition_paisa, transport_paisa, other_paisa, discount_paisa, proration)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(student_id, period) DO UPDATE SET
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
    );
    const ts = nowIso();
    for (const o of obligations) {
      const frozen =
        !force &&
        o.period < currentPeriod &&
        existingByPeriod.has(o.period);
      if (frozen) continue;
      upsert.run(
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
      );
    }
    const del = db.prepare('DELETE FROM fee_obligations WHERE student_id = ? AND period = ?');
    for (const row of existing) {
      if (!keep.has(row.period)) del.run(studentId, row.period);
    }
    db.prepare(
      `UPDATE students SET obligations_stale = 0, obligations_through = ?, updated_at = ?
       WHERE id = ?`,
    ).run(cutoff, ts, studentId);
  });
  run();
}

export function ensureStudentObligations(db, studentId) {
  const student = db
    .prepare(
      `SELECT id, admission_date, status, status_date, obligations_stale, obligations_through
       FROM students WHERE id = ?`,
    )
    .get(studentId);
  if (!student) return;
  const cutoff = cutoffPeriodFor(student);
  if (student.obligations_stale || student.obligations_through !== cutoff) {
    rebuildStudentObligations(db, studentId);
  }
}

export function ensureAllObligations(db) {
  const students = db
    .prepare(
      `SELECT id, admission_date, status, status_date, obligations_stale, obligations_through
       FROM students`,
    )
    .all();
  for (const s of students) {
    const cutoff = cutoffPeriodFor(s);
    if (s.obligations_stale || s.obligations_through !== cutoff) {
      rebuildStudentObligations(db, s.id);
    }
  }
}

export function markClassObligationsStale(db, classId) {
  db.prepare(
    `UPDATE students SET obligations_stale = 1
     WHERE class_id = ?
        OR id IN (SELECT student_id FROM student_class_history WHERE class_id = ?)`,
  ).run(classId, classId);
}

export function markAllObligationsStale(db) {
  db.prepare('UPDATE students SET obligations_stale = 1').run();
}

export function markStudentObligationsStale(db, studentId) {
  db.prepare('UPDATE students SET obligations_stale = 1 WHERE id = ?').run(studentId);
}

/** Sum of expected fees through the given period (inclusive). */
export function expectedThrough(db, studentId, period) {
  ensureStudentObligations(db, studentId);
  return db
    .prepare(
      `SELECT COALESCE(SUM(amount_due_paisa), 0) AS total
       FROM fee_obligations WHERE student_id = ? AND period <= ?`,
    )
    .get(studentId, period).total;
}

/** Sum of valid (non-reversed, non-corrected) payments through a date. */
export function paidThrough(db, studentId, date) {
  return db
    .prepare(
      `SELECT COALESCE(SUM(amount_paisa), 0) AS total
       FROM payments WHERE student_id = ? AND status = 'posted' AND payment_date <= ?`,
    )
    .get(studentId, date).total;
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

export function studentFinancials(db, studentId, { asOfDate = todayPKT() } = {}) {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) return null;
  ensureStudentObligations(db, studentId);
  const asOfPeriod = periodOf(asOfDate);
  const obligationRows = db
    .prepare(
      `SELECT fo.*, c.name AS class_name FROM fee_obligations fo
       JOIN classes c ON c.id = fo.class_id
       WHERE fo.student_id = ? AND fo.period <= ?
       ORDER BY fo.period ASC`,
    )
    .all(studentId, asOfPeriod);
  const expectedPaisa = obligationRows.reduce((acc, row) => acc + row.amount_due_paisa, 0);
  const paidPaisa = paidThrough(db, studentId, asOfDate);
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
  const currentMonthPaidPaisa = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paisa), 0) AS total
       FROM payments
       WHERE student_id = ? AND status = 'posted'
         AND payment_date BETWEEN ? AND ?`,
    )
    .get(studentId, monthStart(currentPeriod), asOfDate).total;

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

  // Determine how much of the current month obligation remains unpaid per component
  // after allocating payments chronologically across prior and current obligations.
  const priorObligations = obligationRows.filter((o) => o.period < currentPeriod);
  const priorAllocated = allocatePaymentPool(priorObligations, paidPaisa);
  const currentMonthRow = obligationRows.find((o) => o.period === currentPeriod) ?? null;
  const currentMonthNet = currentMonthRow
    ? netComponents(currentMonthRow)
    : { tuitionPaisa: 0, transportPaisa: 0, otherPaisa: 0 };
  const currentMonthAlloc = currentMonthRow
    ? allocatePaymentPool([currentMonthRow], priorAllocated.unallocatedPaisa)
    : { tuitionPaidPaisa: 0, transportPaidPaisa: 0, otherPaidPaisa: 0 };

  const previewClassId = currentMonthObligation?.classId ?? student.class_id;
  const previewTransport = previewClassId
    ? transportResolution(db, student, previewClassId, currentPeriod)
    : null;
  const classOrDefaultTransport = previewClassId
    ? transportResolution(
        db,
        { ...student, transport_enabled: 1, transport_fee_paisa: null },
        previewClassId,
        currentPeriod,
      )
    : null;

  return {
    asOfDate,
    asOfPeriod,
    expectedPaisa,
    paidPaisa,
    outstandingPaisa: expectedPaisa - paidPaisa,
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
      customFeePaisa: student.transport_fee_paisa ?? null,
      effectiveRatePaisa: previewTransport?.applicable && !previewTransport.isExempt ? previewTransport.ratePaisa : 0,
      defaultRatePaisa:
        classOrDefaultTransport?.applicable && !classOrDefaultTransport.isExempt
          ? classOrDefaultTransport.ratePaisa
          : Number(getSetting(db, 'default_transport_fee_paisa', '0')) || 0,
      isExempt: Boolean(previewTransport?.isExempt),
      source: previewTransport?.source ?? 'none',
    },
    status: paymentStatusFor(expectedPaisa, paidPaisa),
    obligations,
  };
}

/**
 * Aggregate fee components and collections for a scope. Used by the dashboard,
 * session report and class-wise report so tuition/transport are reported
 * separately and consistently.
 */
export function feeComponentTotals(
  db,
  { fromPeriod, toPeriod, fromDate, toDate, classId, studentId, sessionId } = {},
) {
  const startPeriod = fromPeriod || (fromDate ? periodOf(fromDate) : null);
  const endPeriod = toPeriod || (toDate ? periodOf(toDate) : null);
  const where = [];
  const params = [];
  if (startPeriod) {
    where.push('period >= ?');
    params.push(startPeriod);
  }
  if (endPeriod) {
    where.push('period <= ?');
    params.push(endPeriod);
  }
  if (classId) {
    where.push('class_id = ?');
    params.push(Number(classId));
  }
  if (studentId) {
    where.push('student_id = ?');
    params.push(Number(studentId));
  }
  if (sessionId) {
    where.push('session_id = ?');
    params.push(Number(sessionId));
  }
  const obligations = db
    .prepare(
      `SELECT id, student_id, period, class_id, amount_due_paisa, tuition_paisa,
              transport_paisa, other_paisa, discount_paisa
       FROM fee_obligations
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY student_id, period, id`,
    )
    .all(...params);

  const payWhere = ["status = 'posted'"];
  const payParams = [];
  if (startPeriod) {
    payWhere.push('payment_date >= ?');
    payParams.push(monthStart(startPeriod));
  }
  if (endPeriod) {
    payWhere.push('payment_date <= ?');
    payParams.push(monthEnd(endPeriod));
  }
  if (classId) {
    payWhere.push('class_id = ?');
    payParams.push(Number(classId));
  }
  if (studentId) {
    payWhere.push('student_id = ?');
    payParams.push(Number(studentId));
  }
  if (sessionId) {
    payWhere.push('session_id = ?');
    payParams.push(Number(sessionId));
  }
  const payments = db
    .prepare(
      `SELECT student_id, periodOfPayment AS period, SUM(amount_paisa) AS paid
       FROM (
         SELECT student_id, substr(payment_date, 1, 7) AS periodOfPayment, amount_paisa
         FROM payments WHERE ${payWhere.join(' AND ')}
       ) GROUP BY student_id, period`,
    )
    .all(...payParams);

  const obligationGroups = new Map();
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
    advancePaisa: 0,
    obligations: 0,
    students: 0,
    transactions: 0,
  };
  const studentSet = new Set();
  for (const row of obligations) {
    totals.tuitionExpectedPaisa += row.tuition_paisa ?? 0;
    totals.transportExpectedPaisa += row.transport_paisa ?? 0;
    totals.otherExpectedPaisa += row.other_paisa ?? 0;
    totals.discountPaisa += row.discount_paisa ?? 0;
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
    totals.collectedPaisa += row.paid;
    totals.tuitionCollectedPaisa += allocation.tuitionPaidPaisa;
    totals.transportCollectedPaisa += allocation.transportPaidPaisa;
    totals.otherCollectedPaisa += allocation.otherPaidPaisa;
    totals.advancePaisa += allocation.unallocatedPaisa;
  }
  totals.students = studentSet.size;
  totals.outstandingPaisa = Math.max(0, totals.expectedPaisa - totals.collectedPaisa);
  totals.netTuitionPaisa = Math.max(
    0,
    totals.tuitionExpectedPaisa - totals.discountPaisa,
  );
  return totals;
}

export function generateMonthlyObligations(db, { period, user, notes } = {}) {
  if (!isValidPeriod(period)) {
    throw new HttpError(422, 'INVALID_MONTH', 'Enter a valid month (YYYY-MM).');
  }
  const tx = db.transaction(() => {
    ensureAllObligations(db);
    const summary = db
      .prepare(
        `SELECT COUNT(*) AS obligations, COUNT(DISTINCT student_id) AS students,
                COALESCE(SUM(amount_due_paisa), 0) AS total,
                COALESCE(SUM(tuition_paisa), 0) AS tuition,
                COALESCE(SUM(transport_paisa), 0) AS transport,
                COALESCE(SUM(other_paisa), 0) AS other,
                COALESCE(SUM(discount_paisa), 0) AS discount
         FROM fee_obligations WHERE period = ?`,
      )
      .get(period);
    const session = sessionForPeriod(db, period);
    const ts = nowIso();
    const result = db
      .prepare(
        `INSERT INTO fee_generation_runs
          (period, session_id, students_count, obligations_count, total_paisa,
           generated_by, created_at, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        period,
        session?.id ?? null,
        summary.students,
        summary.obligations,
        summary.total,
        user?.id ?? null,
        ts,
        notes || null,
      );
    return { id: Number(result.lastInsertRowid), summary, session };
  });
  const { id, summary, session } = tx();
  if (user) {
    writeAuditSafe(db, {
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
export function assertStudentClassAtDate(db, studentId, classId, date) {
  const klass = classAtDate(db, studentId, date);
  if (!klass) {
    const student = db.prepare('SELECT admission_date FROM students WHERE id = ?').get(studentId);
    if (student && date < student.admission_date) {
      return {
        ok: false,
        message: `Payment date is before the student's admission date (${student.admission_date}).`,
      };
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
