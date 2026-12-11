import { nowIso, jsonOrNull } from './util.js';

/**
 * Append-only audit trail. Rows are never updated or deleted by the application.
 */
export async function writeAudit(
  db,
  { user, action, entityType, entityId, oldValues = null, newValues = null, reason = null },
) {
  await db.run(
    `INSERT INTO audit_logs
      (user_id, user_name, action, entity_type, entity_id, old_values, new_values, reason, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      user?.id ?? null,
      user?.fullName ?? user?.username ?? 'System',
      action,
      entityType,
      entityId == null ? null : String(entityId),
      jsonOrNull(oldValues),
      jsonOrNull(newValues),
      reason,
      nowIso(),
    ],
  );
}

export async function listAuditLogs(
  db,
  { page = 1, pageSize = 25, userId, action, entityType, entityId, from, to, search } = {},
) {
  const where = [];
  const params = [];
  const push = (v) => `$${params.push(v)}`;
  if (userId) {
    where.push(`user_id = ${push(userId)}`);
  }
  if (action) {
    where.push(`action = ${push(action)}`);
  }
  if (entityType) {
    where.push(`entity_type = ${push(entityType)}`);
  }
  if (entityId) {
    where.push(`entity_id = ${push(String(entityId))}`);
  }
  if (from) {
    where.push(`created_at >= ${push(`${from}T00:00:00.000Z`)}`);
  }
  if (to) {
    where.push(`created_at <= ${push(`${to}T23:59:59.999Z`)}`);
  }
  if (search) {
    const q = `%${search}%`;
    const p1 = push(q);
    const p2 = push(q);
    const p3 = push(q);
    const p4 = push(q);
    where.push(`(user_name ILIKE ${p1} OR action ILIKE ${p2} OR entity_type ILIKE ${p3} OR reason ILIKE ${p4})`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (await db.get(`SELECT COUNT(*) AS c FROM audit_logs ${clause}`, params)).c;
  const limitPlaceholder = `$${params.length + 1}`;
  const offsetPlaceholder = `$${params.length + 2}`;
  const rows = await db.all(
    `SELECT * FROM audit_logs ${clause}
     ORDER BY created_at DESC, id DESC LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { total, rows };
}
