import express from 'express';
import { z } from 'zod';
import { isSuperAdmin, requireAuth, requirePermission } from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import { asyncHandler, currentPeriodPKT, getSetting, HttpError, setSetting, validate } from '../util.js';
import { markAllObligationsStale } from '../services/contributions.js';
import { DEFAULT_PAYMENT_METHODS, normalizePaymentMethodsList } from '../services/paymentMethods.js';
import { normalizeFeeFlag, normalizeFeeFlagSetting } from '../services/feeSettings.js';

const router = express.Router();

const KEYS = [
  'org_name',
  'currency',
  'receipt_prefix',
  'transaction_prefix',
  'address_line',
  'contact_line',
  'report_footer',
  'default_tuition_fee_paisa',
  'default_transport_fee_paisa',
  'tuition_fee_enabled',
  'other_fee_enabled',
  'proration_policy',
  'auto_generate_obligations',
  'payment_methods',
  'default_payment_method',
  'max_google_users',
  'login_max_attempts',
  'login_lock_minutes',
];

const DEFAULTS = {
  org_name: 'REC Islamabad (JK)',
  currency: 'PKR',
  receipt_prefix: 'RCP',
  transaction_prefix: 'TXN',
  address_line: '',
  contact_line: '',
  report_footer: 'This is a computer-generated document.',
  default_tuition_fee_paisa: '0',
  default_transport_fee_paisa: '0',
  tuition_fee_enabled: '1',
  other_fee_enabled: '1',
  proration_policy: 'full_month',
  auto_generate_obligations: '0',
  payment_methods: JSON.stringify(DEFAULT_PAYMENT_METHODS),
  default_payment_method: 'cash',
  max_google_users: String(process.env.MAX_GOOGLE_USERS || 4),
  login_max_attempts: String(process.env.LOGIN_MAX_ATTEMPTS || 5),
  login_lock_minutes: String(process.env.LOGIN_LOCK_MINUTES || 15),
};

const MONEY_KEYS = ['default_tuition_fee_paisa', 'default_transport_fee_paisa'];

// Settings that change what students owe; obligations must be rebuilt so the
// current month reflects the new amounts immediately.
const FEE_AFFECTING_KEYS = new Set([
  'default_tuition_fee_paisa',
  'default_transport_fee_paisa',
  'tuition_fee_enabled',
  'other_fee_enabled',
  'proration_policy',
]);

const FEE_FLAG_KEYS = new Set(['tuition_fee_enabled', 'other_fee_enabled']);

async function allSettings(db) {
  const values = {};
  for (const key of KEYS) {
    values[key] = await getSetting(db, key, DEFAULTS[key]);
  }
  for (const key of MONEY_KEYS) {
    values[key] = Number(values[key]) || 0;
  }
  for (const key of FEE_FLAG_KEYS) {
    values[key] = normalizeFeeFlag(values[key], true);
  }
  values.max_google_users = Number.parseInt(values.max_google_users, 10);
  if (!Number.isSafeInteger(values.max_google_users) || values.max_google_users < 1) {
    values.max_google_users = Number(process.env.MAX_GOOGLE_USERS) || 4;
  }
  values.login_max_attempts = Number.parseInt(values.login_max_attempts, 10);
  if (!Number.isSafeInteger(values.login_max_attempts) || values.login_max_attempts < 1) {
    values.login_max_attempts = Number(process.env.LOGIN_MAX_ATTEMPTS) || 5;
  }
  values.login_lock_minutes = Number.parseInt(values.login_lock_minutes, 10);
  if (!Number.isSafeInteger(values.login_lock_minutes) || values.login_lock_minutes < 1) {
    values.login_lock_minutes = Number(process.env.LOGIN_LOCK_MINUTES) || 15;
  }
  try {
    values.payment_methods = normalizePaymentMethodsList(values.payment_methods);
  } catch {
    values.payment_methods = DEFAULT_PAYMENT_METHODS.map((m) => ({ ...m }));
  }
  return values;
}

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json({ settings: await allSettings(db) });
  }),
);

const settingsSchema = z.object({
  org_name: z.string().trim().min(1).max(120).optional(),
  currency: z.string().trim().min(1).max(10).optional(),
  receipt_prefix: z
    .string()
    .trim()
    .min(1)
    .max(12)
    .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, underscores or hyphens.')
    .optional(),
  transaction_prefix: z
    .string()
    .trim()
    .min(1)
    .max(12)
    .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, underscores or hyphens.')
    .optional(),
  address_line: z.string().trim().max(200).optional(),
  contact_line: z.string().trim().max(200).optional(),
  report_footer: z.string().trim().max(300).optional(),
  default_tuition_fee_paisa: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  default_transport_fee_paisa: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  tuition_fee_enabled: z
    .union([z.boolean(), z.enum(['0', '1', 'true', 'false'])])
    .optional(),
  other_fee_enabled: z
    .union([z.boolean(), z.enum(['0', '1', 'true', 'false'])])
    .optional(),
  proration_policy: z.enum(['full_month', 'daily']).optional(),
  auto_generate_obligations: z
    .union([z.boolean(), z.enum(['0', '1', 'true', 'false'])])
    .optional(),
  payment_methods: z
    .union([
      z.string(),
      z.array(
        z.object({
          value: z.string(),
          label: z.string(),
          active: z.boolean().optional(),
        }),
      ),
    ])
    .optional(),
  default_payment_method: z.string().trim().min(1).max(30).optional(),
  max_google_users: z.coerce.number().int().min(1).max(1_000_000).optional(),
  login_max_attempts: z.coerce.number().int().min(1).max(100).optional(),
  login_lock_minutes: z.coerce.number().int().min(1).max(1440).optional(),
});

router.put(
  '/',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(settingsSchema, req.body);
    const oldValues = await allSettings(db);
    if (
      data.max_google_users !== undefined &&
      data.max_google_users !== oldValues.max_google_users &&
      !isSuperAdmin(req.user)
    ) {
      throw new HttpError(403, 'SUPER_ADMIN_REQUIRED', 'Only the Super Admin can change the Gmail account limit.');
    }
    const feeFlagLabels = {
      tuition_fee_enabled: 'tuition fee',
      other_fee_enabled: 'other fee',
    };
    for (const key of FEE_FLAG_KEYS) {
      if (data[key] === undefined) continue;
      if (normalizeFeeFlag(data[key], true) !== oldValues[key] && !isSuperAdmin(req.user)) {
        throw new HttpError(
          403,
          'SUPER_ADMIN_REQUIRED',
          `Only the Super Admin can change the ${feeFlagLabels[key]} setting.`,
        );
      }
    }
    let nextMethods = oldValues.payment_methods;
    if (data.payment_methods !== undefined) {
      nextMethods = normalizePaymentMethodsList(data.payment_methods);
      const nextCodes = new Set(nextMethods.map((m) => m.value));
      const usedRows = await db.all('SELECT DISTINCT method FROM payments');
      for (const row of usedRows) {
        if (!nextCodes.has(row.method)) {
          throw new HttpError(
            422,
            'PAYMENT_METHOD_IN_USE',
            `Payment method "${row.method}" has recorded payments and cannot be removed. Disable it instead.`,
          );
        }
      }
    }
    if (data.default_payment_method !== undefined) {
      const target = data.default_payment_method.trim().toLowerCase();
      if (!nextMethods.some((m) => m.value === target && m.active)) {
        throw new HttpError(
          422,
          'INVALID_DEFAULT_METHOD',
          'Default payment method must be an active configured payment method.',
        );
      }
    }
    const changed = {};
    for (const [key, value] of Object.entries(data)) {
      if (!KEYS.includes(key)) continue;
      let normalized;
      if (key === 'auto_generate_obligations') {
        normalized = value === true || value === '1' || value === 'true' ? '1' : '0';
      } else if (FEE_FLAG_KEYS.has(key)) {
        normalized = normalizeFeeFlagSetting(value, true);
      } else if (key === 'payment_methods') {
        normalized = JSON.stringify(nextMethods);
      } else if (key === 'default_payment_method') {
        normalized = String(value).trim().toLowerCase();
      } else if (
        key === 'max_google_users' ||
        key === 'login_max_attempts' ||
        key === 'login_lock_minutes'
      ) {
        normalized = String(Math.floor(Number(value)));
      } else {
        normalized = String(value);
      }
      const prevComparable =
        key === 'payment_methods'
          ? JSON.stringify(oldValues.payment_methods)
          : FEE_FLAG_KEYS.has(key)
            ? oldValues[key]
              ? '1'
              : '0'
            : String(oldValues[key]);
      if (prevComparable === normalized) continue;
      await setSetting(db, key, normalized, req.user.id);
      changed[key] = normalized;
    }
    if (changed.default_transport_fee_paisa !== undefined) {
      // A newly set (or changed) default transport fee starts from the current
      // month so it is never back-filled across historical months.
      if ((Number(changed.default_transport_fee_paisa) || 0) > 0) {
        await setSetting(db, 'default_transport_effective_from', currentPeriodPKT(), req.user.id);
      }
    }
    if (Object.keys(changed).length) {
      if (Object.keys(changed).some((key) => FEE_AFFECTING_KEYS.has(key))) {
        await markAllObligationsStale(db);
      }
      await writeAudit(db, {
        user: req.user,
        action: 'settings.update',
        entityType: 'settings',
        entityId: 'system',
        oldValues,
        newValues: await allSettings(db),
      });
    }
    res.json({ settings: await allSettings(db), changed });
  }),
);

export default router;
