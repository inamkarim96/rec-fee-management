import express from 'express';
import { ALL_PERMISSIONS, adminGmail, maxGoogleUsersLimit, requireAuth } from '../auth.js';
import { getDb } from '../db.js';
import { asyncHandler, currentPeriodPKT, getSetting, todayPKT } from '../util.js';
import { currentSession, listSessions, serializeSession } from '../services/sessions.js';
import { getActivePaymentMethods, getDefaultPaymentMethod, getPaymentMethods } from '../services/paymentMethods.js';
import { loadFeeFlags } from '../services/feeSettings.js';
import { serializeVan } from './vans.js';
import { sortSchoolClasses } from '../classOrder.js';

const router = express.Router();

router.get(
  '/public',
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json({
      appName: 'REC Contribution Management',
      orgName: await getSetting(db, 'org_name', 'REC Islamabad (JK)'),
      currency: await getSetting(db, 'currency', 'PKR'),
      googleClientId: String(process.env.GOOGLE_CLIENT_ID || '').trim() || null,
      googleAuthEnabled: Boolean(String(process.env.GOOGLE_CLIENT_ID || '').trim()),
      adminGmailConfigured: Boolean(adminGmail()),
      maxGoogleUsers: await maxGoogleUsersLimit(db),
      version: '2.0.0',
    });
  }),
);

router.get(
  '/bootstrap',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = sortSchoolClasses(await db.all(
      'SELECT id, name, code, active, sort_order, next_class_id, is_final FROM classes',
    ));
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
    const allPaymentMethods = await getPaymentMethods(db);
    const paymentMethods = await getActivePaymentMethods(db);
    const defaultPaymentMethod = await getDefaultPaymentMethod(db);
    const feeFlags = await loadFeeFlags(db);
    const vans = (
      await db.all('SELECT * FROM transport_vans ORDER BY sort_order, LOWER(code), id')
    ).map(serializeVan);
    res.json({
      orgName: await getSetting(db, 'org_name', 'REC Islamabad (JK)'),
      currency: await getSetting(db, 'currency', 'PKR'),
      paymentMethods,
      allPaymentMethods,
      defaultPaymentMethod,
      tuitionFeeEnabled: feeFlags.tuitionFeeEnabled,
      otherFeeEnabled: feeFlags.otherFeeEnabled,
      vans,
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
