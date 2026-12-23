import express from 'express';
import { requirePermission } from '../auth.js';
import { getDb } from '../db.js';
import {
  asyncHandler,
  currentPeriodPKT,
  HttpError,
  isValidDateString,
  isValidPeriod,
  todayPKT,
} from '../util.js';
import { buildClassDetail, buildDashboardOverview, buildSessionPaymentPositions } from '../services/reports.js';

const router = express.Router();

router.get(
  '/sessions/:id/payment-positions',
  requirePermission('dashboard.view'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new HttpError(422, 'INVALID_SESSION', 'Choose a valid academic session.');
    }
    const result = await buildSessionPaymentPositions(getDb(), id);
    if (!result) throw new HttpError(404, 'SESSION_NOT_FOUND', 'Academic session not found.');
    res.json(result);
  }),
);

router.get(
  '/overview',
  requirePermission('dashboard.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const date = req.query.date ? String(req.query.date) : todayPKT();
    const month = req.query.month ? String(req.query.month) : currentPeriodPKT();
    if (!isValidDateString(date)) {
      throw new HttpError(422, 'INVALID_DATE', 'Enter a valid date.');
    }
    if (!isValidPeriod(month)) {
      throw new HttpError(422, 'INVALID_MONTH', 'Enter a valid month.');
    }
    res.json(
      await buildDashboardOverview(db, {
        date,
        month,
        sessionId: req.query.sessionId ? Number(req.query.sessionId) : undefined,
      }),
    );
  }),
);

router.get(
  '/classes/:id',
  requirePermission('dashboard.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const date = req.query.date ? String(req.query.date) : todayPKT();
    const month = req.query.month ? String(req.query.month) : currentPeriodPKT();
    if (!isValidDateString(date) || !isValidPeriod(month)) {
      throw new HttpError(422, 'INVALID_FILTER', 'Enter a valid date and month.');
    }
    const detail = await buildClassDetail(db, Number(req.params.id), { date, month });
    if (!detail) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
    res.json(detail);
  }),
);

export default router;
