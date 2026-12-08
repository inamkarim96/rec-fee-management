import { nowIso, jsonOrNull } from './util.js';

/**
 * Append-only audit trail. Rows are never updated or deleted by the application.
 */
export function writeAudit(
  db,
  { user, action, entityType, entityId, oldValues = null, newValues = null, reason = null },
) {
  db.prepare(
    `INSERT INTO audit_logs
      (user_id, user_name, action, entity_type, entity_id, old_values, new_values, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    user?.id ?? null,
    user?.fullName ?? user?.username ?? 'System',
    action,
    entityType,
    entityId == null ? null : String(entityId),
    jsonOrNull(oldValues),
    jsonOrNull(newValues),
    reason,
    nowIso(),
  );
}

export function listAuditLogs(
  db,
  { page = 1, pageSize = 25, userId, action, entityType, entityId, from, to, search } = {},
) {
  const where = [];
  const params = [];
  if (userId) {
    where.push('user_id = ?');
    params.push(userId);
  }
  if (action) {
    where.push('action = ?');
    params.push(action);
  }
  if (entityType) {
    where.push('entity_type = ?');
    params.push(entityType);
  }
  if (entityId) {
    where.push('entity_id = ?');
    params.push(String(entityId));
  }
  if (from) {
    where.push('created_at >= ?');
    params.push(`${from}T00:00:00.000Z`);
  }
  if (to) {
    where.push('created_at <= ?');
    params.push(`${to}T23:59:59.999Z`);
  }
  if (search) {
    where.push('(user_name LIKE ? OR action LIKE ? OR entity_type LIKE ? OR reason LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM audit_logs ${clause}`).get(...params).c;
  const rows = db
    .prepare(
      `SELECT * FROM audit_logs ${clause}
       ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, (page - 1) * pageSize);
  return { total, rows };
}
