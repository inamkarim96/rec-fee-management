import express from 'express';
import { z } from 'zod';
import {
  ALL_PERMISSIONS,
  ALL_PERMISSION_KEYS,
  hashPassword,
  parsePermissions,
  requirePermission,
} from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import {
  asyncHandler,
  HttpError,
  nowIso,
  parsePagination,
  validate,
} from '../util.js';

const router = express.Router();

function activeAdminCount(db, excludeId = null) {
  return db
    .prepare(
      `SELECT COUNT(*) AS c FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'admin' AND u.active = 1 AND (? IS NULL OR u.id != ?)`,
    )
    .get(excludeId, excludeId).c;
}

function userRow(db, id) {
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.role_id, u.active, u.created_at,
              u.updated_at, u.last_login_at, r.name AS role_name, r.label AS role_label
       FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?`,
    )
    .get(id);
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    roleId: row.role_id,
    role: row.role_name,
    roleLabel: row.role_label,
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
  };
}

router.get(
  '/permissions',
  requirePermission('users.manage'),
  (req, res) => {
    res.json({ permissions: ALL_PERMISSIONS });
  },
);

router.get(
  '/roles',
  requirePermission('users.manage'),
  (req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id AND u.active = 1) AS user_count
         FROM roles r ORDER BY r.id`,
      )
      .all()
      .map((r) => ({
        id: r.id,
        name: r.name,
        label: r.label,
        description: r.description,
        permissions: r.name === 'admin' ? ALL_PERMISSION_KEYS : parsePermissions(r.permissions),
        userCount: r.user_count,
        immutable: r.name === 'admin',
      }));
    res.json({ roles: rows, permissions: ALL_PERMISSIONS });
  },
);

const rolePermissionsSchema = z.object({
  permissions: z
    .array(z.string())
    .refine(
      (list) => list.every((p) => ALL_PERMISSION_KEYS.includes(p)),
      'One or more permissions are invalid.',
    ),
});

router.put(
  '/roles/:id/permissions',
  requirePermission('users.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(id);
    if (!role) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Role not found.');
    if (role.name === 'admin') {
      throw new HttpError(
        422,
        'ADMIN_ROLE_IMMUTABLE',
        'The administrator role always has full access and cannot be limited.',
      );
    }
    const data = validate(rolePermissionsSchema, req.body);
    const oldPermissions = parsePermissions(role.permissions);
    db.prepare('UPDATE roles SET permissions = ? WHERE id = ?').run(
      JSON.stringify([...new Set(data.permissions)]),
      id,
    );
    writeAudit(db, {
      user: req.user,
      action: 'role.update_permissions',
      entityType: 'role',
      entityId: id,
      oldValues: { permissions: oldPermissions },
      newValues: { permissions: [...new Set(data.permissions)] },
    });
    res.json({ ok: true, permissions: [...new Set(data.permissions)] });
  }),
);

router.get(
  '/users',
  requirePermission('users.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize, offset } = parsePagination(req.query, { defaultSize: 25 });
    const search = String(req.query.search || '').trim();
    const where = [];
    const params = [];
    if (search) {
      where.push('(u.username LIKE ? OR u.full_name LIKE ?)');
      const q = `%${search}%`;
      params.push(q, q);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db
      .prepare(
        `SELECT COUNT(*) AS c FROM users u JOIN roles r ON r.id = u.role_id ${clause}`,
      )
      .get(...params).c;
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.full_name, u.role_id, u.active, u.created_at,
                u.updated_at, u.last_login_at, r.name AS role_name, r.label AS role_label
         FROM users u JOIN roles r ON r.id = u.role_id
         ${clause} ORDER BY u.active DESC, u.full_name LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, offset)
      .map((u) => ({
        id: u.id,
        username: u.username,
        fullName: u.full_name,
        roleId: u.role_id,
        role: u.role_name,
        roleLabel: u.role_label,
        active: Boolean(u.active),
        createdAt: u.created_at,
        lastLoginAt: u.last_login_at,
      }));
    res.json({ rows, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
  }),
);

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters.')
    .max(50)
    .regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dots, underscores or hyphens.'),
  fullName: z.string().trim().min(2, 'Full name is required.').max(100),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(200),
  roleId: z.coerce.number().int().positive(),
  active: z.boolean().optional(),
});

router.post(
  '/users',
  requirePermission('users.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(createUserSchema, req.body);
    const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(data.roleId);
    if (!role) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Role not found.');
    const duplicate = db
      .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE')
      .get(data.username);
    if (duplicate) {
      throw new HttpError(409, 'USERNAME_EXISTS', 'This username is already taken.');
    }
    const ts = nowIso();
    const result = db
      .prepare(
        `INSERT INTO users (username, full_name, password_hash, role_id, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        data.username,
        data.fullName,
        hashPassword(data.password),
        data.roleId,
        data.active === false ? 0 : 1,
        ts,
        ts,
      );
    const id = Number(result.lastInsertRowid);
    writeAudit(db, {
      user: req.user,
      action: 'user.create',
      entityType: 'user',
      entityId: id,
      newValues: {
        username: data.username,
        fullName: data.fullName,
        roleId: data.roleId,
        active: data.active !== false,
      },
    });
    res.status(201).json(userRow(db, id));
  }),
);

const updateUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .regex(/^[A-Za-z0-9._-]+$/)
    .optional(),
  fullName: z.string().trim().min(2).max(100).optional(),
  roleId: z.coerce.number().int().positive().optional(),
  active: z.boolean().optional(),
});

router.put(
  '/users/:id',
  requirePermission('users.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = userRow(db, id);
    if (!old) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found.');
    const data = validate(updateUserSchema, req.body);
    const newRoleId = data.roleId ?? old.roleId;
    const newActive = data.active === undefined ? old.active : data.active;
    if (data.roleId) {
      const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(data.roleId);
      if (!role) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Role not found.');
    }
    if (id === req.user.id && (!newActive || newRoleId !== old.roleId)) {
      throw new HttpError(
        422,
        'SELF_LOCKOUT',
        'You cannot change your own role or deactivate your own account.',
      );
    }
    if (old.role === 'admin' && (newRoleId !== old.roleId || !newActive)) {
      const role = db.prepare('SELECT name FROM roles WHERE id = ?').get(newRoleId);
      if (role?.name !== 'admin' || !newActive) {
        if (activeAdminCount(db, id) === 0) {
          throw new HttpError(
            422,
            'LAST_ADMIN',
            'At least one active administrator account must remain.',
          );
        }
      }
    }
    if (data.username) {
      const duplicate = db
        .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id != ?')
        .get(data.username, id);
      if (duplicate) {
        throw new HttpError(409, 'USERNAME_EXISTS', 'This username is already taken.');
      }
    }
    db.prepare(
      `UPDATE users SET username = ?, full_name = ?, role_id = ?, active = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      data.username ?? old.username,
      data.fullName ?? old.fullName,
      newRoleId,
      newActive ? 1 : 0,
      nowIso(),
      id,
    );
    if (!newActive) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    writeAudit(db, {
      user: req.user,
      action: 'user.update',
      entityType: 'user',
      entityId: id,
      oldValues: { username: old.username, fullName: old.fullName, roleId: old.roleId, active: old.active },
      newValues: {
        username: data.username ?? old.username,
        fullName: data.fullName ?? old.fullName,
        roleId: newRoleId,
        active: newActive,
      },
    });
    res.json(userRow(db, id));
  }),
);

router.delete(
  '/users/:id',
  requirePermission('users.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = userRow(db, id);
    if (!old) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found.');
    if (id === req.user.id) {
      throw new HttpError(422, 'SELF_LOCKOUT', 'You cannot deactivate your own account.');
    }
    if (old.role === 'admin' && activeAdminCount(db, id) === 0) {
      throw new HttpError(422, 'LAST_ADMIN', 'At least one active administrator account must remain.');
    }
    db.prepare('UPDATE users SET active = 0, updated_at = ? WHERE id = ?').run(nowIso(), id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    writeAudit(db, {
      user: req.user,
      action: 'user.deactivate',
      entityType: 'user',
      entityId: id,
      oldValues: { active: true },
      newValues: { active: false },
      reason: req.body?.reason || null,
    });
    res.json({ ok: true });
  }),
);

const resetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'Password must be at least 8 characters.').max(200),
});

router.post(
  '/users/:id/reset-password',
  requirePermission('users.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = userRow(db, id);
    if (!old) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found.');
    const data = validate(resetPasswordSchema, req.body);
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      hashPassword(data.newPassword),
      nowIso(),
      id,
    );
    if (id !== req.user.id) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    writeAudit(db, {
      user: req.user,
      action: 'user.reset_password',
      entityType: 'user',
      entityId: id,
      newValues: { sessionsRevoked: id !== req.user.id },
    });
    res.json({ ok: true });
  }),
);

export default router;
