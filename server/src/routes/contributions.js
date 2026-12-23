import express from 'express';
import { z } from 'zod';
import { requirePermission } from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import {
  asyncHandler,
  currentPeriodPKT,
  HttpError,
  isValidDateString,
  isValidPeriod,
  monthEnd,
  monthLabel,
  monthStart,
  nowIso,
  parseMoneyToPaisa,
  todayPKT,
  validate,
} from '../util.js';
import {
  feeComponentsFor,
  generateMonthlyObligations,
  markAllObligationsStale,
  markClassObligationsStale,
  markStudentObligationsStale,
} from '../services/contributions.js';
import { buildMonthlyReport } from '../services/reports.js';
import { isFeeCategoryEnabled, loadFeeFlags } from '../services/feeSettings.js';

const router = express.Router();

const periodField = z
  .string()
  .refine((v) => isValidPeriod(v), 'Enter a valid month (YYYY-MM).');

const structureSchema = z.object({
  scope: z.enum(['class', 'student']),
  classId: z.coerce.number().int().positive().optional().nullable(),
  studentId: z.coerce.number().int().positive().optional().nullable(),
  category: z.enum(['tuition', 'transport', 'other']).optional(),
  method: z.enum(['monthly', 'class_day']),
  amount: z.union([z.string(), z.number()]),
  discount: z.union([z.string(), z.number()]).optional().nullable(),
  isExempt: z.boolean().optional(),
  effectiveFrom: periodField,
  effectiveTo: periodField.optional().nullable(),
  note: z.string().trim().max(300).optional().nullable(),
});

async function assertCategoryEnabled(db, category) {
  if (isFeeCategoryEnabled(category, await loadFeeFlags(db))) return;
  const label = category === 'tuition' ? 'Tuition' : 'Other charge';
  throw new HttpError(
    422,
    'FEE_CATEGORY_DISABLED',
    `${label} contributions are turned off by the Super Admin.`,
  );
}

async function validateTarget(db, data) {
  if (data.scope === 'class') {
    if (!data.classId) {
      throw new HttpError(422, 'CLASS_REQUIRED', 'Select a class for a class-level contribution structure.');
    }
    const klass = await db.get('SELECT * FROM classes WHERE id = $1', [data.classId]);
    if (!klass) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
  } else {
    if (!data.studentId) {
      throw new HttpError(422, 'STUDENT_REQUIRED', 'Select a student for a student-level contribution structure.');
    }
    const student = await db.get('SELECT * FROM students WHERE id = $1', [data.studentId]);
    if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }
}

async function markStaleFor(db, row) {
  if (row.scope === 'class' && row.class_id) await markClassObligationsStale(db, row.class_id);
  if (row.scope === 'student' && row.student_id) await markStudentObligationsStale(db, row.student_id);
}

async function structureRow(db, id) {
  return db.get(
    `SELECT fs.*, c.name AS class_name, s.name AS student_name, s.registration_no
     FROM fee_structures fs
     LEFT JOIN classes c ON c.id = fs.class_id
     LEFT JOIN students s ON s.id = fs.student_id
     WHERE fs.id = $1`,
    [id],
  );
}

router.get(
  '/structures',
  requirePermission('fees.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const where = [];
    const params = [];
    const ph = (value) => {
      params.push(value);
      return `$${params.length}`;
    };
    const feeFlags = await loadFeeFlags(db);
    const requestedCategory = req.query.category ? String(req.query.category) : null;
    if (requestedCategory && !isFeeCategoryEnabled(requestedCategory, feeFlags)) {
      res.json({ rows: [] });
      return;
    }
    if (req.query.classId) where.push(`fs.class_id = ${ph(Number(req.query.classId))}`);
    if (req.query.studentId) where.push(`fs.student_id = ${ph(Number(req.query.studentId))}`);
    if (req.query.scope) where.push(`fs.scope = ${ph(String(req.query.scope))}`);
    if (requestedCategory) where.push(`fs.category = ${ph(requestedCategory)}`);
    if (!feeFlags.tuitionFeeEnabled) where.push("COALESCE(fs.category, 'tuition') <> 'tuition'");
    if (!feeFlags.otherFeeEnabled) where.push("COALESCE(fs.category, 'tuition') <> 'other'");
    const rows = (
      await db.all(
        `SELECT fs.*, c.name AS class_name, s.name AS student_name, s.registration_no
         FROM fee_structures fs
         LEFT JOIN classes c ON c.id = fs.class_id
         LEFT JOIN students s ON s.id = fs.student_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY fs.effective_from DESC, fs.id DESC`,
        params,
      )
    ).map((r) => ({
      id: r.id,
      scope: r.scope,
      classId: r.class_id,
      className: r.class_name,
      studentId: r.student_id,
      studentName: r.student_name,
      registrationNo: r.registration_no,
      category: r.category ?? 'tuition',
      method: r.method,
      amountPaisa: r.amount_paisa,
      discountPaisa: r.discount_paisa ?? 0,
      isExempt: Boolean(r.is_exempt),
      effectiveFrom: r.effective_from,
      effectiveTo: r.effective_to,
      note: r.note,
      createdAt: r.created_at,
    }));
    res.json({ rows });
  }),
);

router.post(
  '/structures',
  requirePermission('fees.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(structureSchema, req.body);
    await validateTarget(db, data);
    const category = data.category || 'tuition';
    await assertCategoryEnabled(db, category);
    const isExempt = Boolean(data.isExempt);
    const amountPaisa = parseMoneyToPaisa(data.amount);
    const discountPaisa = data.discount == null || data.discount === '' ? 0 : parseMoneyToPaisa(data.discount);
    if (!isExempt && amountPaisa <= 0) {
      throw new HttpError(422, 'INVALID_AMOUNT', 'Contribution amount must be greater than zero.');
    }
    if (discountPaisa > amountPaisa) {
      throw new HttpError(422, 'INVALID_DISCOUNT', 'Discount cannot exceed the contribution amount.');
    }
    if (data.effectiveTo && data.effectiveTo < data.effectiveFrom) {
      throw new HttpError(422, 'INVALID_RANGE', 'Effective-to month cannot be before effective-from.');
    }
    const ts = nowIso();
    const result = await db.run(
      `INSERT INTO fee_structures
        (scope, class_id, student_id, category, method, amount_paisa, discount_paisa, is_exempt,
         effective_from, effective_to, note, created_by, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id`,
      [
        data.scope,
        data.scope === 'class' ? data.classId : null,
        data.scope === 'student' ? data.studentId : null,
        category,
        data.method,
        amountPaisa,
        discountPaisa,
        isExempt ? 1 : 0,
        data.effectiveFrom,
        data.effectiveTo || null,
        data.note || null,
        req.user.id,
        ts,
        ts,
      ],
    );
    const id = Number(result.lastInsertRowid);
    await markStaleFor(db, { scope: data.scope, class_id: data.classId, student_id: data.studentId });
    await writeAudit(db, {
      user: req.user,
      action: 'fee_structure.create',
      entityType: 'fee_structure',
      entityId: id,
      newValues: {
        scope: data.scope,
        classId: data.classId,
        studentId: data.studentId,
        category,
        method: data.method,
        amountPaisa,
        discountPaisa,
        isExempt,
        effectiveFrom: data.effectiveFrom,
        effectiveTo: data.effectiveTo || null,
      },
    });
    res.status(201).json(await structureRow(db, id));
  }),
);

router.put(
  '/structures/:id',
  requirePermission('fees.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await db.get('SELECT * FROM fee_structures WHERE id = $1', [id]);
    if (!old) throw new HttpError(404, 'FEE_STRUCTURE_NOT_FOUND', 'Contribution structure not found.');
    const data = validate(structureSchema.partial(), req.body);
    const merged = {
      scope: data.scope ?? old.scope,
      classId: data.classId === undefined ? old.class_id : data.classId,
      studentId: data.studentId === undefined ? old.student_id : data.studentId,
      category: data.category ?? old.category ?? 'tuition',
      method: data.method ?? old.method,
      amount: data.amount === undefined ? old.amount_paisa / 100 : data.amount,
      discount:
        data.discount === undefined
          ? (old.discount_paisa ?? 0) / 100
          : data.discount,
      isExempt: data.isExempt === undefined ? Boolean(old.is_exempt) : data.isExempt,
      effectiveFrom: data.effectiveFrom ?? old.effective_from,
      effectiveTo: data.effectiveTo === undefined ? old.effective_to : data.effectiveTo,
      note: data.note === undefined ? old.note : data.note,
    };
    if (merged.scope === 'class') merged.studentId = null;
    if (merged.scope === 'student') merged.classId = null;
    await assertCategoryEnabled(db, merged.category);
    await validateTarget(db, merged);
    const amountPaisa = parseMoneyToPaisa(merged.amount);
    const discountPaisa =
      merged.discount == null || merged.discount === '' ? 0 : parseMoneyToPaisa(merged.discount);
    if (!merged.isExempt && amountPaisa <= 0) {
      throw new HttpError(422, 'INVALID_AMOUNT', 'Contribution amount must be greater than zero.');
    }
    if (discountPaisa > amountPaisa) {
      throw new HttpError(422, 'INVALID_DISCOUNT', 'Discount cannot exceed the contribution amount.');
    }
    if (merged.effectiveTo && merged.effectiveTo < merged.effectiveFrom) {
      throw new HttpError(422, 'INVALID_RANGE', 'Effective-to month cannot be before effective-from.');
    }
    await db.run(
      `UPDATE fee_structures SET
         scope = $1, class_id = $2, student_id = $3, category = $4, method = $5, amount_paisa = $6,
         discount_paisa = $7, is_exempt = $8, effective_from = $9, effective_to = $10, note = $11,
         updated_at = $12
       WHERE id = $13`,
      [
        merged.scope,
        merged.classId || null,
        merged.studentId || null,
        merged.category,
        merged.method,
        amountPaisa,
        discountPaisa,
        merged.isExempt ? 1 : 0,
        merged.effectiveFrom,
        merged.effectiveTo || null,
        merged.note || null,
        nowIso(),
        id,
      ],
    );
    await markStaleFor(db, { scope: old.scope, class_id: old.class_id, student_id: old.student_id });
    await markStaleFor(db, {
      scope: merged.scope,
      class_id: merged.classId,
      student_id: merged.studentId,
    });
    await writeAudit(db, {
      user: req.user,
      action: 'fee_structure.update',
      entityType: 'fee_structure',
      entityId: id,
      oldValues: {
        scope: old.scope,
        classId: old.class_id,
        studentId: old.student_id,
        category: old.category,
        method: old.method,
        amountPaisa: old.amount_paisa,
        discountPaisa: old.discount_paisa ?? 0,
        isExempt: Boolean(old.is_exempt),
        effectiveFrom: old.effective_from,
        effectiveTo: old.effective_to,
      },
      newValues: {
        scope: merged.scope,
        classId: merged.classId,
        studentId: merged.studentId,
        category: merged.category,
        method: merged.method,
        amountPaisa,
        discountPaisa,
        isExempt: Boolean(merged.isExempt),
        effectiveFrom: merged.effectiveFrom,
        effectiveTo: merged.effectiveTo,
      },
    });
    res.json(await structureRow(db, id));
  }),
);

router.delete(
  '/structures/:id',
  requirePermission('fees.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await db.get('SELECT * FROM fee_structures WHERE id = $1', [id]);
    if (!old) throw new HttpError(404, 'FEE_STRUCTURE_NOT_FOUND', 'Contribution structure not found.');
    await db.run('DELETE FROM fee_structures WHERE id = $1', [id]);
    await markStaleFor(db, { scope: old.scope, class_id: old.class_id, student_id: old.student_id });
    await writeAudit(db, {
      user: req.user,
      action: 'fee_structure.delete',
      entityType: 'fee_structure',
      entityId: id,
      oldValues: {
        scope: old.scope,
        classId: old.class_id,
        studentId: old.student_id,
        method: old.method,
        amountPaisa: old.amount_paisa,
        effectiveFrom: old.effective_from,
        effectiveTo: old.effective_to,
      },
      reason: req.body?.reason || null,
    });
    res.json({ ok: true });
  }),
);

router.get(
  '/class-days',
  requirePermission('fees.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const feeFlags = await loadFeeFlags(db);
    const month = req.query.month ? String(req.query.month) : currentPeriodPKT();
    if (!isValidPeriod(month)) {
      throw new HttpError(422, 'INVALID_MONTH', 'Enter a valid month.');
    }
    if (!feeFlags.tuitionFeeEnabled) {
      res.json({ month, rows: [] });
      return;
    }
    const where = ['date BETWEEN $1 AND $2'];
    const params = [monthStart(month), monthEnd(month)];
    if (req.query.classId) {
      params.push(Number(req.query.classId));
      where.push(`class_id = $${params.length}`);
    }
    const rows = await db.all(
      `SELECT scd.*, c.name AS class_name FROM scheduled_class_dates scd
       JOIN classes c ON c.id = scd.class_id
       WHERE ${where.join(' AND ')}
       ORDER BY date ASC`,
      params,
    );
    res.json({
      month,
      rows: rows.map((r) => ({
        id: r.id,
        classId: r.class_id,
        className: r.class_name,
        date: r.date,
        label: r.label,
      })),
    });
  }),
);

const classDaysSchema = z.object({
  classId: z.coerce.number().int().positive(),
  dates: z
    .array(z.string().refine((v) => isValidDateString(v), 'Invalid date.'))
    .min(1, 'Select at least one class date.')
    .max(93, 'Too many dates in one request.'),
  label: z.string().trim().max(120).optional().nullable(),
});

router.post(
  '/class-days',
  requirePermission('fees.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    await assertCategoryEnabled(db, 'tuition');
    const data = validate(classDaysSchema, req.body);
    const klass = await db.get('SELECT * FROM classes WHERE id = $1', [data.classId]);
    if (!klass) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
    const ts = nowIso();
    const added = await db.transaction(async (tx) => {
      let count = 0;
      for (const date of [...new Set(data.dates)].sort()) {
        const result = await tx.run(
          `INSERT INTO scheduled_class_dates (class_id, date, label, created_by, created_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (class_id, date) DO NOTHING`,
          [data.classId, date, data.label || null, req.user.id, ts],
        );
        count += result.rowCount;
      }
      await markClassObligationsStale(tx, data.classId);
      await writeAudit(tx, {
        user: req.user,
        action: 'class_days.create',
        entityType: 'class',
        entityId: data.classId,
        newValues: { dates: data.dates, label: data.label || null, added: count },
      });
      return count;
    });
    res.status(201).json({ ok: true, added });
  }),
);

const classDayUpdateSchema = z.object({
  date: z.string().refine((v) => isValidDateString(v), 'Invalid date.'),
  label: z.string().trim().max(120).optional().nullable(),
});

router.put(
  '/class-days/:id',
  requirePermission('fees.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    await assertCategoryEnabled(db, 'tuition');
    const id = Number(req.params.id);
    const old = await db.get('SELECT * FROM scheduled_class_dates WHERE id = $1', [id]);
    if (!old) throw new HttpError(404, 'CLASS_DAY_NOT_FOUND', 'Class day not found.');
    const data = validate(classDayUpdateSchema, req.body);
    const clash = await db.get(
      `SELECT id FROM scheduled_class_dates
       WHERE class_id = $1 AND date = $2 AND id != $3`,
      [old.class_id, data.date, id],
    );
    if (clash) {
      throw new HttpError(409, 'CLASS_DAY_EXISTS', 'That date is already scheduled for this class.');
    }
    await db.run('UPDATE scheduled_class_dates SET date = $1, label = $2 WHERE id = $3', [
      data.date,
      data.label || null,
      id,
    ]);
    await markClassObligationsStale(db, old.class_id);
    await writeAudit(db, {
      user: req.user,
      action: 'class_days.update',
      entityType: 'class',
      entityId: old.class_id,
      oldValues: { date: old.date, label: old.label },
      newValues: { date: data.date, label: data.label || null },
      reason: req.body?.reason || null,
    });
    res.json({ ok: true });
  }),
);

router.delete(
  '/class-days/:id',
  requirePermission('fees.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    await assertCategoryEnabled(db, 'tuition');
    const id = Number(req.params.id);
    const row = await db.get('SELECT * FROM scheduled_class_dates WHERE id = $1', [id]);
    if (!row) throw new HttpError(404, 'CLASS_DAY_NOT_FOUND', 'Class day not found.');
    await db.run('DELETE FROM scheduled_class_dates WHERE id = $1', [id]);
    await markClassObligationsStale(db, row.class_id);
    await writeAudit(db, {
      user: req.user,
      action: 'class_days.delete',
      entityType: 'class',
      entityId: row.class_id,
      oldValues: { date: row.date, label: row.label },
    });
    res.json({ ok: true });
  }),
);

router.get(
  '/fee-summary',
  requirePermission('fees.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const month = req.query.month ? String(req.query.month) : currentPeriodPKT();
    if (!isValidPeriod(month)) {
      throw new HttpError(422, 'INVALID_MONTH', 'Enter a valid month.');
    }
    const report = await buildMonthlyReport(db, { month });
    const feeFlags = await loadFeeFlags(db);
    let structureByClass = new Map();
    let overrides = new Map();
    let dayCounts = new Map();
    if (feeFlags.tuitionFeeEnabled) {
      const classStructures = await db.all(
        `SELECT fs.* FROM fee_structures fs
         WHERE fs.scope = 'class' AND fs.category = 'tuition' AND fs.effective_from <= $1
           AND (fs.effective_to IS NULL OR fs.effective_to >= $2)
         ORDER BY fs.effective_from DESC, fs.id DESC`,
        [month, month],
      );
      structureByClass = new Map();
      for (const s of classStructures) {
        if (!structureByClass.has(s.class_id)) structureByClass.set(s.class_id, s);
      }
      overrides = new Map(
        (
          await db.all(
            `SELECT s.class_id, COUNT(*) AS c FROM fee_structures fs
             JOIN students s ON s.id = fs.student_id
             WHERE fs.scope = 'student' AND fs.effective_from <= $1
               AND (fs.effective_to IS NULL OR fs.effective_to >= $2)
             GROUP BY s.class_id`,
            [month, month],
          )
        ).map((r) => [r.class_id, r.c]),
      );
      dayCounts = new Map(
        (
          await db.all(
            `SELECT class_id, COUNT(*) AS c FROM scheduled_class_dates
             WHERE date BETWEEN $1 AND $2 GROUP BY class_id`,
            [monthStart(month), monthEnd(month)],
          )
        ).map((r) => [r.class_id, r.c]),
      );
    }
    const classes = report.classSummary.map((cs) => {
      const structure = structureByClass.get(cs.classId);
      return {
        ...cs,
        feeStructure: structure
          ? {
              id: structure.id,
              method: structure.method,
              amountPaisa: structure.amount_paisa,
              effectiveFrom: structure.effective_from,
              effectiveTo: structure.effective_to,
            }
          : null,
        studentOverrides: overrides.get(cs.classId) ?? 0,
        classDays: dayCounts.get(cs.classId) ?? 0,
      };
    });
    res.json({
      month,
      monthLabel: monthLabel(month),
      today: todayPKT(),
      classes,
      summary: report.summary,
    });
  }),
);

router.get(
  '/effective',
  requirePermission('fees.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const studentId = req.query.studentId ? Number(req.query.studentId) : null;
    const classId = req.query.classId ? Number(req.query.classId) : null;
    const period = req.query.month ? String(req.query.month) : currentPeriodPKT();
    if (!isValidPeriod(period)) {
      throw new HttpError(422, 'INVALID_MONTH', 'Enter a valid month.');
    }
    if (!studentId && !classId) {
      throw new HttpError(422, 'TARGET_REQUIRED', 'Select a student or a class.');
    }
    let student;
    if (studentId) {
      student = await db.get('SELECT * FROM students WHERE id = $1', [studentId]);
      if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    } else {
      const klass = await db.get('SELECT * FROM classes WHERE id = $1', [classId]);
      if (!klass) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
      student = {
        id: -1,
        fee_method: 'monthly',
        monthly_fee_paisa: 0,
        class_day_rate_paisa: 0,
        transport_fee_paisa: 0,
        transport_enabled: 1,
        admission_date: monthStart(period),
        status: 'active',
        status_date: null,
      };
    }
    const components = await feeComponentsFor(db, student, classId || student.class_id, period);
    res.json({ period, components });
  }),
);

const generateSchema = z.object({
  period: periodField,
  rebuild: z.boolean().optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});

router.post(
  '/generate',
  requirePermission('fees.generate'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(generateSchema, req.body);
    if (data.rebuild) await markAllObligationsStale(db);
    const result = await generateMonthlyObligations(db, {
      period: data.period,
      user: req.user,
      notes: data.notes,
    });
    res.status(201).json(result);
  }),
);

router.get(
  '/generation-runs',
  requirePermission('fees.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = (
      await db.all(
        `SELECT g.*, s.name AS session_name, u.full_name AS generated_by_name
         FROM fee_generation_runs g
         LEFT JOIN academic_sessions s ON s.id = g.session_id
         LEFT JOIN users u ON u.id = g.generated_by
         ORDER BY g.created_at DESC, g.id DESC LIMIT 50`,
      )
    ).map((r) => ({
      id: r.id,
      period: r.period,
      sessionId: r.session_id,
      sessionName: r.session_name,
      students: r.students_count,
      obligations: r.obligations_count,
      totalPaisa: r.total_paisa,
      generatedByName: r.generated_by_name,
      createdAt: r.created_at,
      notes: r.notes,
    }));
    res.json({ rows });
  }),
);

export default router;
