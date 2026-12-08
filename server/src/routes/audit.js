import express from 'express';
import { requirePermission } from '../auth.js';
import { getDb } from '../db.js';
import { listAuditLogs } from '../audit.js';
import { asyncHandler, HttpError, parsePagination, safeJsonParse } from '../util.js';

const router = express.Router();

router.get(
  '/',
  requirePermission('audit.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query, { defaultSize: 25 });
    const result = listAuditLogs(db, {
      page,
      pageSize,
      userId: req.query.userId ? Number(req.query.userId) : undefined,
      action: req.query.action || undefined,
      entityType: req.query.entityType || undefined,
      entityId: req.query.entityId || undefined,
      from: req.query.from || undefined,
      to: req.query.to || undefined,
      search: req.query.search || undefined,
    });
    res.json({
      rows: result.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        userName: r.user_name,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        oldValues: safeJsonParse(r.old_values),
        newValues: safeJsonParse(r.new_values),
        reason: r.reason,
        createdAt: r.created_at,
      })),
      total: result.total,
      page,
      pageSize,
      totalPages: Math.ceil(result.total / pageSize),
    });
  }),
);

router.get(
  '/facets',
  requirePermission('audit.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const actions = db
      .prepare('SELECT action, COUNT(*) AS count FROM audit_logs GROUP BY action ORDER BY action')
      .all();
    const entityTypes = db
      .prepare(
        'SELECT entity_type, COUNT(*) AS count FROM audit_logs GROUP BY entity_type ORDER BY entity_type',
      )
      .all();
    const users = db
      .prepare(
        `SELECT DISTINCT user_id, user_name FROM audit_logs
         WHERE user_id IS NOT NULL ORDER BY user_name`,
      )
      .all();
    res.json({ actions, entityTypes, users });
  }),
);

router.get(
  '/:id',
  requirePermission('audit.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const row = db.prepare('SELECT * FROM audit_logs WHERE id = ?').get(Number(req.params.id));
    if (!row) throw new HttpError(404, 'AUDIT_NOT_FOUND', 'Audit record not found.');
    res.json({
      id: row.id,
      userId: row.user_id,
      userName: row.user_name,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      oldValues: safeJsonParse(row.old_values),
      newValues: safeJsonParse(row.new_values),
      reason: row.reason,
      createdAt: row.created_at,
    });
  }),
);

export default router;
