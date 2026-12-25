import express from 'express';
import { ALL_PERMISSIONS, adminGmail, maxGoogleUsersLimit, requireAuth } from '../auth.js';
import { getDb } from '../db.js';
import { asyncHandler, currentPeriodPKT, getSetting, todayPKT } from '../util.js';
import { currentSession, listSessions, serializeSession } from '../services/sessions.js';
import { getPaymentMethods } from '../services/paymentMethods.js';
import { loadFeeFlags } from '../services/feeSettings.js';
import { serializeVan } from './vans.js';
import { sortSchoolClasses } from '../classOrder.js';

const router = express.Router();

router.get(
  '/public',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const [orgName, currency, maxGoogleUsers] = await Promise.all([
      getSetting(db, 'org_name', 'REC Islamabad (JK)'),
      getSetting(db, 'currency', 'PKR'),
      maxGoogleUsersLimit(db),
    ]);
    res.json({
      appName: 'REC Contribution Management',
      orgName,
      currency,
      googleClientId: String(process.env.GOOGLE_CLIENT_ID || '').trim() || null,
      googleAuthEnabled: Boolean(String(process.env.GOOGLE_CLIENT_ID || '').trim()),
      adminGmailConfigured: Boolean(adminGmail()),
      maxGoogleUsers,
      version: '2.0.0',
    });
  }),
);

router.get(
  '/bootstrap',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    // Every lookup is independent; run them together so first paint pays one
    // database round trip instead of a long sequential waterfall.
    const [
      classRows,
      sessions,
      active,
      allPaymentMethods,
      configuredDefaultMethod,
      feeFlags,
      vanRows,
      orgName,
      currency,
    ] = await Promise.all([
      db.all('SELECT id, name, code, active, sort_order, next_class_id, is_final FROM classes'),
      listSessions(db),
      currentSession(db),
      getPaymentMethods(db),
      getSetting(db, 'default_payment_method', 'cash'),
      loadFeeFlags(db),
      db.all('SELECT * FROM transport_vans ORDER BY sort_order, LOWER(code), id'),
      getSetting(db, 'org_name', 'REC Islamabad (JK)'),
      getSetting(db, 'currency', 'PKR'),
    ]);
    const rows = sortSchoolClasses(classRows);
    const classes = rows.map((c) => ({
      id: c.id,
      name: c.name,
      code: c.code,
      active: Boolean(c.active),
      sortOrder: c.sort_order,
      nextClassId: c.next_class_id ?? null,
      isFinal: Boolean(c.is_final),
    }));
    const paymentMethods = allPaymentMethods
      .filter((method) => method.active)
      .map(({ value, label }) => ({ value, label }));
    const configuredDefault = String(configuredDefaultMethod ?? 'cash').trim().toLowerCase();
    const defaultPaymentMethod = paymentMethods.some((method) => method.value === configuredDefault)
      ? configuredDefault
      : (paymentMethods[0]?.value ?? 'cash');
    const vans = vanRows.map(serializeVan);
    const today = todayPKT();
    const currentPeriod = currentPeriodPKT();
    res.json({
      orgName,
      currency,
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
      today,
      currentPeriod,
    });
  }),
);

export default router;
