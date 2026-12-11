import express from 'express';
import { z } from 'zod';
import { requirePermission } from '../auth.js';
import { getDb } from '../db.js';
import { asyncHandler, validate } from '../util.js';
import {
  applyPromotions,
  listBatches,
  promotionHistory,
  promotionPreview,
  revertBatch,
} from '../services/promotions.js';

const router = express.Router();

const pairSchema = z.object({
  fromSessionId: z.coerce.number().int().positive(),
  toSessionId: z.coerce.number().int().positive(),
});

router.get(
  '/preview',
  requirePermission('promotions.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(pairSchema, req.query);
    res.json(await promotionPreview(db, data));
  }),
);

const applySchema = z.object({
  fromSessionId: z.coerce.number().int().positive(),
  toSessionId: z.coerce.number().int().positive(),
  notes: z.string().trim().max(500).optional().nullable(),
  rows: z
    .array(
      z.object({
        studentId: z.coerce.number().int().positive(),
        decision: z.enum(['promote', 'repeat', 'graduate', 'withdraw']).optional(),
        toClassId: z.coerce.number().int().positive().optional().nullable(),
        reason: z.string().trim().max(300).optional().nullable(),
      }),
    )
    .min(1, 'Select at least one student.'),
});

router.post(
  '/apply',
  requirePermission('promotions.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(applySchema, req.body);
    res.status(201).json(await applyPromotions(db, data, req.user));
  }),
);

router.get(
  '/history',
  requirePermission('sessions.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json({
      rows: await promotionHistory(db, {
        studentId: req.query.studentId ? Number(req.query.studentId) : undefined,
        sessionId: req.query.sessionId ? Number(req.query.sessionId) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      }),
    });
  }),
);

router.get(
  '/batches',
  requirePermission('sessions.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json({ rows: await listBatches(db) });
  }),
);

router.post(
  '/batches/:id/revert',
  requirePermission('promotions.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const batch = await revertBatch(db, Number(req.params.id), req.user, req.body?.reason || null);
    res.json({ batch });
  }),
);

export default router;
