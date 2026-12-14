import express from 'express';
import { ALL_PERMISSIONS, requireAuth } from '../auth.js';
import { getDb } from '../db.js';
import { asyncHandler, currentPeriodPKT, getSetting, todayPKT } from '../util.js';
import { currentSession, listSessions, serializeSession } from '../services/sessions.js';

const router = express.Router();

router.get(
  '/public',
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json({
      appName: 'REC Contribution Management',
      orgName: await getSetting(db, 'org_name', 'REC Islamabad (JK)'),
      currency: await getSetting(db, 'currency', 'PKR'),
      version: '2.0.0',
    });
  }),
);

router.get(
  '/bootstrap',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = await db.all(
      'SELECT id, name, code, active, sort_order, next_class_id, is_final FROM classes ORDER BY sort_order, name',
    );
    const classes = rows.map((c) => ({
      id: c.id,
      name: c.name,
      code: c.code,
      active: Boolean(c.active),
      sortOrder: c.sort_order,
      nextClassId: c.next_class_id ?? null,
      isFinal: Boolean(c.is_final),
    }));
    const sessions = await listSessions(db);
    const active = await currentSession(db);
    res.json({
      orgName: await getSetting(db, 'org_name', 'REC Islamabad (JK)'),
      currency: await getSetting(db, 'currency', 'PKR'),
      paymentMethods: [
        { value: 'cash', label: 'Cash' },
        { value: 'bank', label: 'Bank Transfer' },
        { value: 'online', label: 'Online' },
        { value: 'other', label: 'Other' },
      ],
      permissions: ALL_PERMISSIONS,
      classes,
      sessions,
      currentSession: serializeSession(active),
      today: todayPKT(),
      currentPeriod: currentPeriodPKT(),
    });
  }),
);

export default router;
