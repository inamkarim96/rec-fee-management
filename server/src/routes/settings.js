import express from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import { asyncHandler, currentPeriodPKT, getSetting, setSetting, validate } from '../util.js';
import { markAllObligationsStale } from '../services/contributions.js';

const router = express.Router();

const KEYS = [
  'org_name',
  'currency',
  'receipt_prefix',
  'transaction_prefix',
  'address_line',
  'contact_line',
  'report_footer',
  'default_tuition_contribution_paisa',
  'default_transport_contribution_paisa',
  'proration_policy',
  'auto_generate_obligations',
];

const DEFAULTS = {
  org_name: 'REC Islamabad (JK)',
  currency: 'PKR',
  receipt_prefix: 'RCP',
  transaction_prefix: 'TXN',
  address_line: '',
  contact_line: '',
  report_footer: 'This is a computer-generated document.',
  default_tuition_contribution_paisa: '0',
  default_transport_contribution_paisa: '0',
  proration_policy: 'full_month',
  auto_generate_obligations: '0',
};

const MONEY_KEYS = ['default_tuition_contribution_paisa', 'default_transport_contribution_paisa'];

// Settings that change what students owe; obligations must be rebuilt so the
// current month reflects the new amounts immediately.
const contribution_AFFECTING_KEYS = new Set([
  'default_tuition_contribution_paisa',
  'default_transport_contribution_paisa',
  'proration_policy',
]);

async function allSettings(db) {
  const values = {};
  for (const key of KEYS) {
    values[key] = await getSetting(db, key, DEFAULTS[key]);
  }
  for (const key of MONEY_KEYS) {
    values[key] = Number(values[key]) || 0;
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
  default_tuition_contribution_paisa: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  default_transport_contribution_paisa: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  proration_policy: z.enum(['full_month', 'daily']).optional(),
  auto_generate_obligations: z
    .union([z.boolean(), z.enum(['0', '1', 'true', 'false'])])
    .optional(),
});

router.put(
  '/',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(settingsSchema, req.body);
    const oldValues = await allSettings(db);
    const changed = {};
    for (const [key, value] of Object.entries(data)) {
      if (!KEYS.includes(key)) continue;
      const normalized =
        key === 'auto_generate_obligations'
          ? value === true || value === '1' || value === 'true'
            ? '1'
            : '0'
          : String(value);
      if (String(oldValues[key]) === String(normalized)) continue;
      await setSetting(db, key, normalized, req.user.id);
      changed[key] = normalized;
    }
    if (changed.default_transport_contribution_paisa !== undefined) {
      // A newly set (or changed) default transport contribution starts from the current
      // month so it is never back-filled across historical months.
      if ((Number(changed.default_transport_contribution_paisa) || 0) > 0) {
        await setSetting(db, 'default_transport_effective_from', currentPeriodPKT(), req.user.id);
      }
    }
    if (Object.keys(changed).length) {
      if (Object.keys(changed).some((key) => contribution_AFFECTING_KEYS.has(key))) {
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
