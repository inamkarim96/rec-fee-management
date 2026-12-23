import express from 'express';
import { z } from 'zod';
import { requirePermission } from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import {
  asyncHandler,
  currentPeriodPKT,
  HttpError,
  monthEnd,
  monthStart,
  nowIso,
  todayPKT,
  validate,
} from '../util.js';
import { ensureAllObligations } from '../services/contributions.js';
import { buildClassDetail } from '../services/reports.js';
import { sortSchoolClasses } from '../classOrder.js';

const router = express.Router();

router.get(
  '/',
  requirePermission('classes.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    await ensureAllObligations(db);
    const today = todayPKT();
    const period = currentPeriodPKT();
    const activeOnly = req.query.activeOnly === '1' || req.query.activeOnly === 'true';
    const rows = sortSchoolClasses((
      await db.all(
        `SELECT c.*,
           (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.status = 'active') AS total_students,
           (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS all_students,
           (SELECT COALESCE(SUM(p.amount_paisa), 0) FROM payments p
             WHERE p.class_id = c.id AND p.status = 'posted' AND p.payment_date BETWEEN $1 AND $2) AS month_collection,
           (SELECT COALESCE(SUM(p.amount_paisa), 0) FROM payments p
             WHERE p.class_id = c.id AND p.status = 'posted' AND p.payment_date = $3) AS today_collection,
           (SELECT COALESCE(SUM(p.amount_paisa), 0) FROM payments p
             WHERE p.class_id = c.id AND p.status = 'posted') AS overall_collection,
           (SELECT COALESCE(SUM(o.amount_due_paisa), 0) FROM fee_obligations o
             WHERE o.class_id = c.id) AS overall_expected,
           (SELECT COALESCE(SUM(GREATEST(0, b.expected - b.paid)), 0)
            FROM (
              SELECT o.student_id, o.period,
                     SUM(o.amount_due_paisa) AS expected,
                     COALESCE((
                       SELECT SUM(p.amount_paisa) FROM payments p
                       WHERE p.student_id = o.student_id
                         AND p.status = 'posted'
                         AND substr(p.payment_date, 1, 7) = o.period
                     ), 0) AS paid
              FROM fee_obligations o
              WHERE o.class_id = c.id
              GROUP BY o.student_id, o.period
            ) b) AS outstanding_paisa
         FROM classes c
         ${activeOnly ? 'WHERE c.active = 1' : ''}
         ORDER BY c.sort_order, c.name`,
        [monthStart(period), monthEnd(period), today],
      )
    ));
    const serializedRows = rows.map((c) => ({
      id: c.id,
      name: c.name,
      code: c.code,
      description: c.description,
      active: Boolean(c.active),
      sortOrder: c.sort_order,
      nextClassId: c.next_class_id ?? null,
      isFinal: Boolean(c.is_final),
      totalStudents: c.total_students,
      allStudents: c.all_students,
      monthCollectionPaisa: c.month_collection,
      todayCollectionPaisa: c.today_collection,
      overallCollectionPaisa: c.overall_collection,
      overallExpectedPaisa: c.overall_expected,
      outstandingPaisa: c.outstanding_paisa,
      createdAt: c.created_at,
    }));
    res.json({ rows: serializedRows, today, month: period });
  }),
);

const classSchema = z.object({
  name: z.string().trim().min(1, 'Class name is required.').max(60),
  code: z.string().trim().max(20).optional().nullable(),
  description: z.string().trim().max(300).optional().nullable(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
  active: z.boolean().optional(),
  nextClassId: z.coerce.number().int().positive().optional().nullable(),
  isFinal: z.boolean().optional(),
});

router.post(
  '/',
  requirePermission('classes.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(classSchema, req.body);
    const existing = await db.get('SELECT id FROM classes WHERE LOWER(name) = LOWER($1)', [
      data.name,
    ]);
    if (existing) {
      throw new HttpError(409, 'CLASS_EXISTS', 'A class with this name already exists.');
    }
    const ts = nowIso();
    if (data.nextClassId) {
      const next = await db.get('SELECT id FROM classes WHERE id = $1', [data.nextClassId]);
      if (!next) throw new HttpError(404, 'NEXT_CLASS_NOT_FOUND', 'The next class was not found.');
    }
    const result = await db.run(
      `INSERT INTO classes
        (name, code, description, active, sort_order, next_class_id, is_final, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        data.name,
        data.code || null,
        data.description || null,
        data.active === false ? 0 : 1,
        data.sortOrder ?? 0,
        data.nextClassId || null,
        data.isFinal ? 1 : 0,
        ts,
        ts,
      ],
    );
    const id = Number(result.lastInsertRowid);
    await writeAudit(db, {
      user: req.user,
      action: 'class.create',
      entityType: 'class',
      entityId: id,
      newValues: { name: data.name, code: data.code, active: data.active !== false },
    });
    res.status(201).json(await db.get('SELECT * FROM classes WHERE id = $1', [id]));
  }),
);

router.put(
  '/:id',
  requirePermission('classes.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await db.get('SELECT * FROM classes WHERE id = $1', [id]);
    if (!old) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
    const data = validate(classSchema.partial(), req.body);
    if (data.name) {
      const duplicate = await db.get(
        'SELECT id FROM classes WHERE LOWER(name) = LOWER($1) AND id != $2',
        [data.name, id],
      );
      if (duplicate) {
        throw new HttpError(409, 'CLASS_EXISTS', 'A class with this name already exists.');
      }
    }
    if (data.nextClassId) {
      if (Number(data.nextClassId) === id) {
        throw new HttpError(422, 'INVALID_NEXT_CLASS', 'A class cannot be its own next class.');
      }
      const next = await db.get('SELECT id FROM classes WHERE id = $1', [data.nextClassId]);
      if (!next) throw new HttpError(404, 'NEXT_CLASS_NOT_FOUND', 'The next class was not found.');
    }
    const updated = {
      name: data.name ?? old.name,
      code: data.code === undefined ? old.code : data.code || null,
      description: data.description === undefined ? old.description : data.description || null,
      sortOrder: data.sortOrder ?? old.sort_order,
      active: data.active === undefined ? old.active : data.active ? 1 : 0,
      nextClassId:
        data.nextClassId === undefined ? old.next_class_id : data.nextClassId || null,
      isFinal: data.isFinal === undefined ? old.is_final : data.isFinal ? 1 : 0,
    };
    await db.run(
      `UPDATE classes SET name = $1, code = $2, description = $3, sort_order = $4, active = $5,
         next_class_id = $6, is_final = $7, updated_at = $8
       WHERE id = $9`,
      [
        updated.name,
        updated.code,
        updated.description,
        updated.sortOrder,
        updated.active,
        updated.nextClassId,
        updated.isFinal,
        nowIso(),
        id,
      ],
    );
    await writeAudit(db, {
      user: req.user,
      action: 'class.update',
      entityType: 'class',
      entityId: id,
      oldValues: {
        name: old.name,
        code: old.code,
        active: Boolean(old.active),
        sortOrder: old.sort_order,
        nextClassId: old.next_class_id,
        isFinal: Boolean(old.is_final),
      },
      newValues: {
        name: updated.name,
        code: updated.code,
        active: Boolean(updated.active),
        sortOrder: updated.sortOrder,
        nextClassId: updated.nextClassId,
        isFinal: Boolean(updated.isFinal),
      },
    });
    res.json(await db.get('SELECT * FROM classes WHERE id = $1', [id]));
  }),
);

router.delete(
  '/:id',
  requirePermission('classes.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await db.get('SELECT * FROM classes WHERE id = $1', [id]);
    if (!old) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
    await db.run('UPDATE classes SET active = 0, updated_at = $1 WHERE id = $2', [nowIso(), id]);
    await writeAudit(db, {
      user: req.user,
      action: 'class.deactivate',
      entityType: 'class',
      entityId: id,
      oldValues: { active: Boolean(old.active) },
      newValues: { active: false },
      reason: req.body?.reason || null,
    });
    res.json({ ok: true, deactivated: true });
  }),
);

router.get(
  '/:id',
  requirePermission('classes.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const detail = await buildClassDetail(db, Number(req.params.id), {
      date: req.query.date || todayPKT(),
      month: req.query.month || currentPeriodPKT(),
    });
    if (!detail) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
    res.json(detail);
  }),
);

export default router;
