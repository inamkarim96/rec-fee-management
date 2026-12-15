import express from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import { asyncHandler, HttpError, nowIso, parseMoneyToPaisa, validate } from '../util.js';

const router = express.Router();

const vanCreateSchema = z.object({
  code: z.string().trim().min(1, 'Van number/code is required.').max(24),
  name: z.string().trim().min(1, 'Van name is required.').max(80),
  driverName: z.string().trim().max(80).optional().nullable(),
  driverPhone: z.string().trim().max(40).optional().nullable(),
  monthlyFee: z.union([z.string(), z.number()]).optional().nullable(),
  capacity: z.coerce.number().int().min(1).max(200).optional().nullable(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
  active: z.boolean().optional(),
});

const vanUpdateSchema = vanCreateSchema.partial();

export function serializeVan(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    driverName: row.driver_name ?? null,
    driverPhone: row.driver_phone ?? null,
    monthlyFeePaisa: Number(row.monthly_fee_paisa) || 0,
    capacity: row.capacity != null ? Number(row.capacity) : null,
    active: Boolean(row.active),
    sortOrder: Number(row.sort_order) || 0,
    studentCount: row.student_count != null ? Number(row.student_count) : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseFeePaisa(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return 0;
  return parseMoneyToPaisa(value, { allowZero: true });
}

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const activeOnly = req.query.active === '1' || req.query.active === 'true';
    const rows = await db.all(
      `SELECT v.*,
              (SELECT COUNT(*) FROM students s
               WHERE s.van_id = v.id AND s.transport_enabled = 1 AND s.status = 'active') AS student_count
       FROM transport_vans v
       ${activeOnly ? 'WHERE v.active = 1' : ''}
       ORDER BY v.sort_order, LOWER(v.code), v.id`,
    );
    res.json({ rows: rows.map(serializeVan) });
  }),
);

router.post(
  '/',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(vanCreateSchema, req.body);
    const duplicate = await db.get(
      'SELECT id FROM transport_vans WHERE LOWER(code) = LOWER($1)',
      [data.code],
    );
    if (duplicate) {
      throw new HttpError(409, 'VAN_CODE_EXISTS', 'A van with this code already exists.');
    }
    const monthlyFeePaisa = parseFeePaisa(data.monthlyFee) ?? 0;
    const maxSort = (await db.get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM transport_vans')).m;
    const sortOrder = data.sortOrder ?? Number(maxSort) + 1;
    const ts = nowIso();
    const result = await db.run(
      `INSERT INTO transport_vans
        (code, name, driver_name, driver_phone, monthly_fee_paisa, capacity, active, sort_order, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [
        data.code,
        data.name,
        data.driverName || null,
        data.driverPhone || null,
        monthlyFeePaisa,
        data.capacity ?? null,
        data.active === false ? 0 : 1,
        sortOrder,
        ts,
        ts,
      ],
    );
    const id = Number(result.lastInsertRowid);
    const created = await db.get('SELECT * FROM transport_vans WHERE id = $1', [id]);
    await writeAudit(db, {
      user: req.user,
      action: 'van.create',
      entityType: 'transport_van',
      entityId: id,
      newValues: serializeVan(created),
    });
    res.status(201).json({ van: serializeVan(created) });
  }),
);

router.put(
  '/:id',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await db.get('SELECT * FROM transport_vans WHERE id = $1', [id]);
    if (!old) throw new HttpError(404, 'VAN_NOT_FOUND', 'Van not found.');
    const data = validate(vanUpdateSchema, req.body);
    if (data.code) {
      const duplicate = await db.get(
        'SELECT id FROM transport_vans WHERE LOWER(code) = LOWER($1) AND id != $2',
        [data.code, id],
      );
      if (duplicate) {
        throw new HttpError(409, 'VAN_CODE_EXISTS', 'A van with this code already exists.');
      }
    }
    const nextFee = parseFeePaisa(data.monthlyFee);
    const feeChanged = nextFee !== undefined && nextFee !== old.monthly_fee_paisa;
    const ts = nowIso();
    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE transport_vans SET
           code = $1,
           name = $2,
           driver_name = $3,
           driver_phone = $4,
           monthly_fee_paisa = $5,
           capacity = $6,
           active = $7,
           sort_order = $8,
           updated_at = $9
         WHERE id = $10`,
        [
          data.code ?? old.code,
          data.name ?? old.name,
          data.driverName === undefined ? old.driver_name : data.driverName || null,
          data.driverPhone === undefined ? old.driver_phone : data.driverPhone || null,
          nextFee === undefined ? old.monthly_fee_paisa : nextFee,
          data.capacity === undefined ? old.capacity : data.capacity,
          data.active === undefined ? old.active : data.active ? 1 : 0,
          data.sortOrder ?? old.sort_order,
          ts,
          id,
        ],
      );
      if (feeChanged) {
        await tx.run('UPDATE students SET obligations_stale = 1 WHERE van_id = $1', [id]);
      }
      const updated = await tx.get('SELECT * FROM transport_vans WHERE id = $1', [id]);
      await writeAudit(tx, {
        user: req.user,
        action: 'van.update',
        entityType: 'transport_van',
        entityId: id,
        oldValues: serializeVan(old),
        newValues: serializeVan(updated),
      });
    });
    const row = await db.get(
      `SELECT v.*,
              (SELECT COUNT(*) FROM students s
               WHERE s.van_id = v.id AND s.transport_enabled = 1 AND s.status = 'active') AS student_count
       FROM transport_vans v WHERE v.id = $1`,
      [id],
    );
    res.json({ van: serializeVan(row) });
  }),
);

router.delete(
  '/:id',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM transport_vans WHERE id = $1', [id]);
    if (!existing) throw new HttpError(404, 'VAN_NOT_FOUND', 'Van not found.');
    const assigned = (
      await db.get('SELECT COUNT(*) AS c FROM students WHERE van_id = $1', [id])
    ).c;
    if (Number(assigned) > 0) {
      throw new HttpError(
        409,
        'VAN_IN_USE',
        'Reassign students from this van before deleting it, or mark it inactive.',
      );
    }
    await db.run('DELETE FROM transport_vans WHERE id = $1', [id]);
    await writeAudit(db, {
      user: req.user,
      action: 'van.delete',
      entityType: 'transport_van',
      entityId: id,
      oldValues: serializeVan(existing),
    });
    res.json({ ok: true });
  }),
);

export default router;
