import express from 'express';
import { z } from 'zod';
import { isSuperAdmin, requireAuth, requirePermission } from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import {
  asyncHandler,
  currentPeriodPKT,
  getSettingsMap,
  HttpError,
  setSettings,
  validate,
} from '../util.js';
import {
  markAllObligationsStale,
  summarizeTransportDefaultImpact,
} from '../services/contributions.js';
import { DEFAULT_PAYMENT_METHODS, normalizePaymentMethodsList } from '../services/paymentMethods.js';
import { normalizeFeeFlag, normalizeFeeFlagSetting } from '../services/feeSettings.js';
import {
  deleteDefaultTransportRate,
  latestContinuingDefaultTransportRate,
  listDefaultTransportRates,
  resolveDefaultTransportRate,
  syncDefaultTransportSettings,
  upsertDefaultTransportRate,
} from '../services/transportRates.js';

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
  'default_transport_effective_from',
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
  default_transport_effective_from: '',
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
  'default_transport_effective_from',
  'tuition_fee_enabled',
  'other_fee_enabled',
  'proration_policy',
]);

const FEE_FLAG_KEYS = new Set(['tuition_fee_enabled', 'other_fee_enabled']);

async function allSettings(db) {
  // Fetch all setting rows and transport rates concurrently instead of running
  // one query per setting key.
  const [settingMap, transportRates] = await Promise.all([
    getSettingsMap(db, KEYS),
    listDefaultTransportRates(db),
  ]);
  const values = {};
  for (const key of KEYS) {
    values[key] = settingMap.has(key) ? settingMap.get(key) : DEFAULTS[key];
  }
  for (const key of MONEY_KEYS) {
    values[key] = Number(values[key]) || 0;
  }
  for (const key of FEE_FLAG_KEYS) {
    values[key] = normalizeFeeFlag(values[key], true);
  }
  const continuingRates = transportRates.filter((rate) => rate.appliesMode !== 'only');
  const monthRates = transportRates.filter((rate) => rate.appliesMode === 'only');
  values.default_transport_applies_mode = 'from';
  const latestContinuing = latestContinuingDefaultTransportRate(transportRates);
  if (latestContinuing) {
    values.default_transport_fee_paisa = latestContinuing.amountPaisa;
    values.default_transport_effective_from =
      latestContinuing.amountPaisa > 0 ? latestContinuing.effectiveFrom : '';
  } else if (
    transportRates.length > 0 ||
    (Number(values.default_transport_fee_paisa) || 0) <= 0
  ) {
    // When schedule rows exist but none are continuing, the whole default is
    // empty. Month-specific ("only") rows must never leak into the whole default.
    values.default_transport_fee_paisa = 0;
    values.default_transport_effective_from = '';
  }
  const currentDefaultTransport = resolveDefaultTransportRate(transportRates, currentPeriodPKT(), {
    amountPaisa: Number(values.default_transport_fee_paisa) || 0,
    effectiveFrom: String(values.default_transport_effective_from || ''),
  });
  values.default_transport_current_fee_paisa = currentDefaultTransport.amountPaisa;
  values.default_transport_current_effective_from =
    currentDefaultTransport.amountPaisa > 0 ? currentDefaultTransport.effectiveFrom : '';
  values.default_transport_current_applies_mode =
    currentDefaultTransport.amountPaisa > 0 ? currentDefaultTransport.appliesMode : 'from';
  values.default_transport_rates = transportRates;
  values.default_transport_continuing_rates = continuingRates;
  values.default_transport_month_rates = monthRates;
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
  default_transport_effective_from: z
    .union([
      z.literal(''),
      z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a valid month (YYYY-MM).'),
    ])
    .optional(),
  default_transport_applies_mode: z.enum(['from', 'only']).optional(),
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
    const pendingWrites = {};
    for (const [key, value] of Object.entries(data)) {
      if (!KEYS.includes(key)) continue;
      if (key === 'default_transport_fee_paisa' || key === 'default_transport_effective_from') {
        continue;
      }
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
      pendingWrites[key] = normalized;
      changed[key] = normalized;
    }
    if (Object.keys(pendingWrites).length > 0) {
      await setSettings(db, pendingWrites, req.user.id);
    }
    const hasDefaultTransportInput =
      data.default_transport_fee_paisa !== undefined ||
      data.default_transport_effective_from !== undefined ||
      data.default_transport_applies_mode !== undefined;
    if (hasDefaultTransportInput) {
      const currentAmount = Number(oldValues.default_transport_fee_paisa) || 0;
      const currentFrom = String(oldValues.default_transport_effective_from || '');
      const nextAmount =
        data.default_transport_fee_paisa !== undefined
          ? Number(data.default_transport_fee_paisa) || 0
          : currentAmount;
      const submittedFrom =
        data.default_transport_effective_from !== undefined
          ? String(data.default_transport_effective_from || '')
          : undefined;
      const amountChanged = nextAmount !== currentAmount;
      const effectiveChanged = submittedFrom !== undefined && submittedFrom !== currentFrom;
      if (amountChanged || effectiveChanged) {
        // This endpoint edits the whole institution default ("from") only.
        // Month-specific prices are managed exclusively through
        // PUT /settings/transport-default-month-rates/:month.
        let effectiveFrom;
        if (submittedFrom) effectiveFrom = submittedFrom;
        else effectiveFrom = currentPeriodPKT();
        await upsertDefaultTransportRate(db, {
          effectiveFrom,
          amountPaisa: nextAmount,
          appliesMode: 'from',
          userId: req.user.id,
        });
        const synced = await syncDefaultTransportSettings(db, req.user.id);
        changed.default_transport_fee_paisa = String(synced.amountPaisa);
        changed.default_transport_effective_from =
          synced.amountPaisa > 0 ? synced.effectiveFrom : '';
        changed.default_transport_applies_mode = 'from';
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

router.get(
  '/transport-default-impact',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : null;
    res.json(await summarizeTransportDefaultImpact(db, month));
  }),
);

const applyTransportDefaultSchema = z.object({
  confirm: z.literal(true),
  effectiveFrom: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a valid month (YYYY-MM).')
    .optional(),
});

router.post(
  '/transport-default/apply',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(applyTransportDefaultSchema, req.body);
    const [rates, legacySettings] = await Promise.all([
      listDefaultTransportRates(db),
      getSettingsMap(db, ['default_transport_fee_paisa', 'default_transport_effective_from']),
    ]);
    const legacyEffectiveFrom = String(legacySettings.get('default_transport_effective_from') || '');
    const effectiveFrom = data.effectiveFrom || legacyEffectiveFrom || currentPeriodPKT();
    const resolvedDefault = resolveDefaultTransportRate(rates, effectiveFrom, {
      amountPaisa: Number(legacySettings.get('default_transport_fee_paisa') || 0) || 0,
      effectiveFrom: legacyEffectiveFrom,
    });
    const defaultRatePaisa = resolvedDefault.amountPaisa;
    if (defaultRatePaisa <= 0) {
      throw new HttpError(
        422,
        'DEFAULT_TRANSPORT_REQUIRED',
        `Set a default transport contribution above Rs 0 for ${effectiveFrom} before applying it to students.`,
      );
    }
    const students = await db.all(
      `SELECT id, van_id, transport_enabled, transport_fee_paisa
       FROM students
       WHERE status = 'active' AND transport_enabled = 1 AND COALESCE(transport_fee_paisa, 0) > 0`,
    );
    const studentIds = students.map((s) => s.id);
    const now = new Date().toISOString();
    await db.transaction(async (tx) => {
        if (studentIds.length > 0) {
          await tx.run(
            'UPDATE students SET transport_fee_paisa = NULL, updated_at = $1 WHERE id = ANY($2::int[])',
            [now, studentIds],
          );
          await tx.run(
            `INSERT INTO student_transport_history
             (student_id, effective_period, enabled, van_id, fee_paisa, reason, created_by, created_at)
           SELECT s.id, $2, 1, s.van_id, NULL, $3, $4, $5
           FROM students s
           WHERE s.id = ANY($1::int[])
           ON CONFLICT (student_id, effective_period) DO UPDATE SET
             enabled = excluded.enabled,
             van_id = excluded.van_id,
             fee_paisa = NULL,
             reason = excluded.reason,
             created_by = excluded.created_by,
             created_at = excluded.created_at`,
            [studentIds, effectiveFrom, 'Bulk apply default transport rate', req.user.id, now],
          );
        }
        await markAllObligationsStale(tx);
      });
    await writeAudit(db, {
      user: req.user,
      action: 'settings.transport_default_bulk_apply',
      entityType: 'settings',
      entityId: 'default_transport_fee_paisa',
      newValues: {
        defaultRatePaisa,
        effectiveFrom,
        updatedStudents: studentIds.length,
        studentIds,
      },
    });
    res.json({
      updatedStudents: studentIds.length,
      effectiveFrom,
      impact: await summarizeTransportDefaultImpact(db, effectiveFrom),
    });
  }),
);

const monthRateSchema = z.object({
  amountPaisa: z.coerce.number().int().min(0).max(1_000_000_000),
});

router.put(
  '/transport-default-month-rates/:month',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const month = String(req.params.month || '').trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new HttpError(422, 'INVALID_MONTH', 'Enter a valid month (YYYY-MM).');
    }
    const data = validate(monthRateSchema, req.body);
    const existing = (await listDefaultTransportRates(db)).find(
      (rate) => rate.effectiveFrom === month && rate.appliesMode === 'only',
    );
    const rate = await db.transaction(async (tx) => {
      const saved = await upsertDefaultTransportRate(tx, {
        effectiveFrom: month,
        amountPaisa: data.amountPaisa,
        appliesMode: 'only',
        userId: req.user.id,
      });
      await syncDefaultTransportSettings(tx, req.user.id);
      await markAllObligationsStale(tx);
      return saved;
    });
    const [, settings] = await Promise.all([
      writeAudit(db, {
        user: req.user,
        action: 'settings.transport_default_month_rate_upsert',
        entityType: 'default_transport_rates',
        entityId: month,
        oldValues: existing ?? null,
        newValues: rate ?? null,
      }),
      allSettings(db),
    ]);
    res.json({ rate, settings });
  }),
);

router.delete(
  '/transport-default-rates/:month',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const month = String(req.params.month || '').trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new HttpError(422, 'INVALID_MONTH', 'Enter a valid month (YYYY-MM).');
    }
    const rawMode = typeof req.query.mode === 'string' ? req.query.mode.trim().toLowerCase() : '';
    if (rawMode && rawMode !== 'from' && rawMode !== 'only') {
      throw new HttpError(422, 'INVALID_RATE_MODE', 'Mode must be "from" or "only".');
    }
    const mode = rawMode || null;
    const ratesBefore = await listDefaultTransportRates(db);
    const matching = ratesBefore.filter(
      (rate) => rate.effectiveFrom === month && (!mode || rate.appliesMode === mode),
    );
    if (matching.length === 0) {
      throw new HttpError(
        404,
        'TRANSPORT_RATE_NOT_FOUND',
        `No scheduled default transport rate exists for ${month}${mode ? ` (${mode})` : ''}.`,
      );
    }
    await db.transaction(async (tx) => {
      await deleteDefaultTransportRate(tx, month, mode);
      await syncDefaultTransportSettings(tx, req.user.id);
      await markAllObligationsStale(tx);
    });
    const [, settings] = await Promise.all([
      writeAudit(db, {
        user: req.user,
        action: 'settings.transport_default_rate_delete',
        entityType: 'default_transport_rates',
        entityId: mode ? `${month}:${mode}` : month,
        oldValues: matching.length === 1 ? matching[0] : matching,
        newValues: { removed: true },
      }),
      allSettings(db),
    ]);
    res.json({
      settings,
      deletedRate: matching.length === 1 ? matching[0] : matching,
    });
  }),
);

export default router;
