import express from 'express';
import { z } from 'zod';
import {
  ALL_PERMISSIONS,
  ALL_PERMISSION_KEYS,
  hashPassword,
  parsePermissions,
  requireAdmin,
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

async function activeAdminCount(db, excludeId = null) {
  const row = await db.get(
    `SELECT COUNT(*) AS c FROM users u JOIN roles r ON r.id = u.role_id
     WHERE r.name = 'admin' AND u.active = 1 AND ($1::int IS NULL OR u.id != $1)`,
    [excludeId],
  );
  return row.c;
}

async function userRow(db, id) {
  const row = await db.get(
    `SELECT u.id, u.username, u.full_name, u.role_id, u.active, u.created_at,
            u.updated_at, u.last_login_at, r.name AS role_name, r.label AS role_label
     FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
    [id],
  );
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
  requireAdmin,
  (req, res) => {
    res.json({ permissions: ALL_PERMISSIONS });
  },
);

router.get(
  '/roles',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = (
      await db.all(
        `SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id AND u.active = 1) AS user_count
         FROM roles r ORDER BY r.id`,
      )
    ).map((r) => ({
      id: r.id,
      name: r.name,
      label: r.label,
      description: r.description,
      permissions: r.name === 'admin' ? ALL_PERMISSION_KEYS : parsePermissions(r.permissions),
      userCount: r.user_count,
      immutable: r.name === 'admin',
    }));
    res.json({ roles: rows, permissions: ALL_PERMISSIONS });
  }),
);

const rolePermissionsSchema = z.object({
  permissions: z
    .array(z.string())
    .refine(
      (list) => list.every((p) => ALL_PERMISSION_KEYS.includes(p)),
      'One or more permissions are invalid.',
    )
    .refine(
      (list) => !list.includes('users.manage'),
      'User management is reserved for the administrator account.',
    ),
});

router.put(
  '/roles/:id/permissions',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const role = await db.get('SELECT * FROM roles WHERE id = $1', [id]);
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
    await db.run('UPDATE roles SET permissions = $1 WHERE id = $2', [
      JSON.stringify([...new Set(data.permissions)]),
      id,
    ]);
    await writeAudit(db, {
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
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize, offset } = parsePagination(req.query, { defaultSize: 25 });
    const search = String(req.query.search || '').trim();
    const where = [];
    const params = [];
    if (search) {
      const q = `%${search}%`;
      params.push(q, q);
      where.push(`(u.username ILIKE $${params.length - 1} OR u.full_name ILIKE $${params.length})`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (
      await db.get(
        `SELECT COUNT(*) AS c FROM users u JOIN roles r ON r.id = u.role_id ${clause}`,
        params,
      )
    ).c;
    const rows = (
      await db.all(
        `SELECT u.id, u.username, u.full_name, u.role_id, u.active, u.created_at,
                u.updated_at, u.last_login_at, r.name AS role_name, r.label AS role_label
         FROM users u JOIN roles r ON r.id = u.role_id
         ${clause} ORDER BY u.active DESC, u.full_name LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      )
    ).map((u) => ({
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
  password: z.string().min(12, 'Password must be at least 12 characters.').max(200),
  roleId: z.coerce.number().int().positive(),
  active: z.boolean().optional(),
});

router.post(
  '/users',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(createUserSchema, req.body);
    const role = await db.get('SELECT * FROM roles WHERE id = $1', [data.roleId]);
    if (!role) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Role not found.');
    if (role.name === 'admin') {
      throw new HttpError(422, 'ADMIN_USER_CREATION_DISABLED', 'Additional administrator accounts cannot be created.');
    }
    const duplicate = await db.get('SELECT id FROM users WHERE LOWER(username) = LOWER($1)', [
      data.username,
    ]);
    if (duplicate) {
      throw new HttpError(409, 'USERNAME_EXISTS', 'This username is already taken.');
    }
    const ts = nowIso();
    const result = await db.run(
      `INSERT INTO users (username, full_name, password_hash, role_id, active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        data.username,
        data.fullName,
        hashPassword(data.password),
        data.roleId,
        data.active === false ? 0 : 1,
        ts,
        ts,
      ],
    );
    const id = Number(result.lastInsertRowid);
    await writeAudit(db, {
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
    res.status(201).json(await userRow(db, id));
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
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await userRow(db, id);
    if (!old) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found.');
    const data = validate(updateUserSchema, req.body);
    const newRoleId = data.roleId ?? old.roleId;
    const newActive = data.active === undefined ? old.active : data.active;
    if (newRoleId !== old.roleId) {
      const role = await db.get('SELECT name FROM roles WHERE id = $1', [newRoleId]);
      if (!role) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Role not found.');
      if (role.name === 'admin' && old.role !== 'admin') {
        throw new HttpError(422, 'ADMIN_USER_CREATION_DISABLED', 'Additional administrator accounts cannot be created.');
      }
    }
    if (data.roleId) {
      const role = await db.get('SELECT * FROM roles WHERE id = $1', [data.roleId]);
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
      const role = await db.get('SELECT name FROM roles WHERE id = $1', [newRoleId]);
      if (role?.name !== 'admin' || !newActive) {
        if ((await activeAdminCount(db, id)) === 0) {
          throw new HttpError(
            422,
            'LAST_ADMIN',
            'At least one active administrator account must remain.',
          );
        }
      }
    }
    if (data.username) {
      const duplicate = await db.get(
        'SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id != $2',
        [data.username, id],
      );
      if (duplicate) {
        throw new HttpError(409, 'USERNAME_EXISTS', 'This username is already taken.');
      }
    }
    await db.run(
      `UPDATE users SET username = $1, full_name = $2, role_id = $3, active = $4, updated_at = $5
       WHERE id = $6`,
      [
        data.username ?? old.username,
        data.fullName ?? old.fullName,
        newRoleId,
        newActive ? 1 : 0,
        nowIso(),
        id,
      ],
    );
    if (!newActive) {
      await db.run('DELETE FROM sessions WHERE user_id = $1', [id]);
    }
    await writeAudit(db, {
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
    res.json(await userRow(db, id));
  }),
);

router.delete(
  '/users/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await userRow(db, id);
    if (!old) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found.');
    if (id === req.user.id) {
      throw new HttpError(422, 'SELF_LOCKOUT', 'You cannot deactivate your own account.');
    }
    if (old.role === 'admin' && (await activeAdminCount(db, id)) === 0) {
      throw new HttpError(422, 'LAST_ADMIN', 'At least one active administrator account must remain.');
    }
    await db.run('UPDATE users SET active = 0, updated_at = $1 WHERE id = $2', [nowIso(), id]);
    await db.run('DELETE FROM sessions WHERE user_id = $1', [id]);
    await writeAudit(db, {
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
  newPassword: z.string().min(12, 'Password must be at least 12 characters.').max(200),
});

router.post(
  '/users/:id/reset-password',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await userRow(db, id);
    if (!old) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found.');
    const data = validate(resetPasswordSchema, req.body);
    await db.run('UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3', [
      hashPassword(data.newPassword),
      nowIso(),
      id,
    ]);
    if (id !== req.user.id) {
      await db.run('DELETE FROM sessions WHERE user_id = $1', [id]);
    }
    await writeAudit(db, {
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
