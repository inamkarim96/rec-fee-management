import express from 'express';
import { z } from 'zod';
import {
  ALL_PERMISSIONS,
  ALL_PERMISSION_KEYS,
  adminGmail,
  hashPassword,
  isSuperAdmin,
  isSuperAdminEmail,
  maxGoogleUsersLimit,
  normalizeEmail,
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

async function googleSlotsUsed(db) {
  const rows = await db.all(
    'SELECT DISTINCT LOWER(email) AS email FROM users WHERE email IS NOT NULL',
  );
  const emails = new Set(rows.map((r) => normalizeEmail(r.email)).filter(Boolean));
  const configuredAdmin = adminGmail();
  if (configuredAdmin) {
    emails.add(configuredAdmin);
  }
  return emails.size;
}

function serializeUserRow(row) {
  if (!row) return null;
  const email = normalizeEmail(row.email);
  const configuredAdmin = adminGmail();
  const isSuper =
    row.role_name === 'admin' && (configuredAdmin ? email === configuredAdmin : true);
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    email,
    authProvider: row.auth_provider || 'local',
    superAdminApproved: Boolean(row.super_admin_approved),
    isSuperAdmin: isSuper,
    roleId: row.role_id,
    role: row.role_name,
    roleLabel: row.role_label,
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
  };
}

async function userRow(db, id) {
  const row = await db.get(
    `SELECT u.id, u.username, u.full_name, u.email, u.auth_provider, u.super_admin_approved,
            u.role_id, u.active, u.created_at, u.updated_at, u.last_login_at,
            r.name AS role_name, r.label AS role_label
     FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
    [id],
  );
  return serializeUserRow(row);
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
    const nextPermissions = [...new Set(data.permissions)];
    // Delegated user managers can edit role permissions, but only the configured
    // Super Admin can grant or revoke user-management access itself.
    if (
      oldPermissions.includes('users.manage') !== nextPermissions.includes('users.manage') &&
      !isSuperAdmin(req.user)
    ) {
      throw new HttpError(
        403,
        'SUPER_ADMIN_REQUIRED',
        'Only the Super Admin can grant or remove the "Manage users & role permissions" permission.',
      );
    }
    await db.run('UPDATE roles SET permissions = $1 WHERE id = $2', [
      JSON.stringify(nextPermissions),
      id,
    ]);
    await writeAudit(db, {
      user: req.user,
      action: 'role.update_permissions',
      entityType: 'role',
      entityId: id,
      oldValues: { permissions: oldPermissions },
      newValues: { permissions: nextPermissions },
    });
    res.json({ ok: true, permissions: nextPermissions });
  }),
);

router.get(
  '/users',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize, offset } = parsePagination(req.query, { defaultSize: 25 });
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || 'active');
    const where = [];
    const params = [];
    if (status === 'active' || status === 'inactive') {
      params.push(status === 'active' ? 1 : 0);
      where.push(`u.active = $${params.length}`);
    }
    if (search) {
      const q = `%${search}%`;
      params.push(q, q, q);
      where.push(
        `(u.username ILIKE $${params.length - 2} OR u.full_name ILIKE $${params.length - 1} OR COALESCE(u.email, '') ILIKE $${params.length})`,
      );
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
        `SELECT u.id, u.username, u.full_name, u.email, u.auth_provider, u.super_admin_approved,
                u.role_id, u.active, u.created_at, u.updated_at, u.last_login_at,
                r.name AS role_name, r.label AS role_label
         FROM users u JOIN roles r ON r.id = u.role_id
         ${clause} ORDER BY u.active DESC, u.full_name LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      )
    ).map(serializeUserRow);
    const googleUsersCount = await googleSlotsUsed(db);
    const maxGoogleUsers = await maxGoogleUsersLimit(db);
    res.json({
      rows,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      googleUsersCount,
      maxGoogleUsers,
      adminGmailConfigured: Boolean(adminGmail()),
      canApproveExtraGmail: isSuperAdmin(req.user),
    });
  }),
);

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters.')
    .max(50),
  fullName: z.string().trim().min(2, 'Full name is required.').max(100),
  email: z.string().trim().email('Enter a valid Gmail / email address.').max(120).optional().nullable(),
  password: z
    .union([z.string().min(12, 'Password must be at least 12 characters.').max(200), z.literal('')])
    .optional()
    .nullable(),
  roleId: z.coerce.number().int().positive(),
  active: z.boolean().optional(),
  superAdminApproved: z.boolean().optional(),
});

router.post(
  '/users',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(createUserSchema, req.body);
    const email = normalizeEmail(data.email);
    const hasPassword = Boolean(data.password && data.password.length > 0);
    if (!hasPassword && !email) {
      throw new HttpError(
        422,
        'PASSWORD_OR_GMAIL_REQUIRED',
        'Provide either an initial password or a Gmail address for Google Sign-In.',
      );
    }
    const role = await db.get('SELECT * FROM roles WHERE id = $1', [data.roleId]);
    if (!role) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Role not found.');
    if (role.name === 'admin' && !isSuperAdmin(req.user)) {
      throw new HttpError(
        403,
        'SUPER_ADMIN_REQUIRED',
        'Only the Super Admin can assign the Administrator role.',
      );
    }
    const duplicate = await db.get('SELECT id FROM users WHERE LOWER(username) = LOWER($1)', [
      data.username,
    ]);
    if (duplicate) {
      throw new HttpError(409, 'USERNAME_EXISTS', 'This username is already taken.');
    }
    let extraApproved = false;
    if (email) {
      if (isSuperAdminEmail(email)) {
        throw new HttpError(
          422,
          'RESERVED_SUPER_ADMIN_EMAIL',
          'This Gmail is reserved for the Super Admin account configured in ADMIN_GMAIL.',
        );
      }
      const dupEmail = await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email]);
      if (dupEmail) {
        throw new HttpError(409, 'EMAIL_EXISTS', 'This Gmail account is already assigned to another user.');
      }
      const limit = await maxGoogleUsersLimit(db);
      const used = await googleSlotsUsed(db);
      if (used >= limit) {
        if (!isSuperAdmin(req.user)) {
          throw new HttpError(
            422,
            'MAX_GOOGLE_USERS_REACHED',
            `Maximum ${limit} Gmail accounts reached. Adding an extra Gmail account is blocked until Super Admin approval.`,
          );
        }
        if (!data.superAdminApproved) {
          throw new HttpError(
            422,
            'SUPER_ADMIN_APPROVAL_REQUIRED',
            `Maximum ${limit} Gmail accounts reached. Super Admin approval is required before adding another Gmail account.`,
          );
        }
        extraApproved = true;
      }
    }
    const authProvider = email ? (hasPassword ? 'both' : 'google') : 'local';
    const ts = nowIso();
    const result = await db.run(
      `INSERT INTO users
        (username, full_name, email, auth_provider, super_admin_approved, password_hash, role_id, active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [
        data.username,
        data.fullName,
        email,
        authProvider,
        extraApproved ? 1 : 0,
        hasPassword ? hashPassword(data.password) : null,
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
        email,
        authProvider,
        superAdminApproved: extraApproved,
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
    .optional(),
  fullName: z.string().trim().min(2).max(100).optional(),
  email: z
    .union([z.string().trim().email('Enter a valid email address.').max(120), z.literal('')])
    .optional()
    .nullable(),
  roleId: z.coerce.number().int().positive().optional(),
  active: z.boolean().optional(),
  superAdminApproved: z.boolean().optional(),
});

router.put(
  '/users/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await userRow(db, id);
    if (!old) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found.');
    const rawOld = await db.get('SELECT password_hash, auth_provider, super_admin_approved FROM users WHERE id = $1', [id]);
    const data = validate(updateUserSchema, req.body);
    const newRoleId = data.roleId ?? old.roleId;
    const newActive = data.active === undefined ? old.active : data.active;
    const nextEmail = data.email === undefined ? old.email : normalizeEmail(data.email);

    if (old.role === 'admin' && id !== req.user.id && !isSuperAdmin(req.user)) {
      throw new HttpError(
        403,
        'SUPER_ADMIN_REQUIRED',
        'Only the Super Admin can modify an Administrator account.',
      );
    }

    if (isSuperAdminEmail(old.email)) {
      if (!newActive || newRoleId !== old.roleId || nextEmail !== old.email) {
        throw new HttpError(
          422,
          'SUPER_ADMIN_PROTECTED',
          'The configured Super Admin Gmail account cannot be deactivated, downgraded, or reassigned.',
        );
      }
    }

    if (newRoleId !== old.roleId) {
      const role = await db.get('SELECT name FROM roles WHERE id = $1', [newRoleId]);
      if (!role) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Role not found.');
      if (role.name === 'admin' && !isSuperAdmin(req.user)) {
        throw new HttpError(
          403,
          'SUPER_ADMIN_REQUIRED',
          'Only the Super Admin can assign the Administrator role.',
        );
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

    let extraApproved = Boolean(rawOld?.super_admin_approved);
    if (nextEmail && nextEmail !== old.email) {
      if (isSuperAdminEmail(nextEmail)) {
        throw new HttpError(
          422,
          'RESERVED_SUPER_ADMIN_EMAIL',
          'This Gmail is reserved for the Super Admin account configured in ADMIN_GMAIL.',
        );
      }
      const dupEmail = await db.get(
        'SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id != $2',
        [nextEmail, id],
      );
      if (dupEmail) {
        throw new HttpError(409, 'EMAIL_EXISTS', 'This Gmail account is already assigned to another user.');
      }
      if (!old.email) {
        const limit = await maxGoogleUsersLimit(db);
        const used = await googleSlotsUsed(db);
        if (used >= limit) {
          if (!isSuperAdmin(req.user)) {
            throw new HttpError(
              422,
              'MAX_GOOGLE_USERS_REACHED',
              `Maximum ${limit} Gmail accounts reached. Adding an extra Gmail account is blocked until Super Admin approval.`,
            );
          }
          if (!data.superAdminApproved) {
            throw new HttpError(
              422,
              'SUPER_ADMIN_APPROVAL_REQUIRED',
              `Maximum ${limit} Gmail accounts reached. Super Admin approval is required before linking another Gmail account.`,
            );
          }
          extraApproved = true;
        }
      }
    }
    if (!nextEmail) {
      if (!rawOld?.password_hash) {
        throw new HttpError(
          422,
          'PASSWORD_REQUIRED_TO_UNLINK',
          'Set a password before removing the Gmail address from a Google-only account.',
        );
      }
      extraApproved = false;
    }
    const nextProvider = nextEmail ? (rawOld?.password_hash ? 'both' : 'google') : 'local';

    await db.run(
      `UPDATE users
       SET username = $1, full_name = $2, email = $3, auth_provider = $4,
           super_admin_approved = $5, role_id = $6, active = $7, updated_at = $8
       WHERE id = $9`,
      [
        data.username ?? old.username,
        data.fullName ?? old.fullName,
        nextEmail,
        nextProvider,
        extraApproved ? 1 : 0,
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
      oldValues: {
        username: old.username,
        fullName: old.fullName,
        email: old.email,
        roleId: old.roleId,
        active: old.active,
      },
      newValues: {
        username: data.username ?? old.username,
        fullName: data.fullName ?? old.fullName,
        email: nextEmail,
        roleId: newRoleId,
        active: newActive,
        superAdminApproved: extraApproved,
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
    if (old.role === 'admin' && !isSuperAdmin(req.user)) {
      throw new HttpError(
        403,
        'SUPER_ADMIN_REQUIRED',
        'Only the Super Admin can deactivate an Administrator account.',
      );
    }
    if (isSuperAdminEmail(old.email)) {
      throw new HttpError(
        422,
        'SUPER_ADMIN_PROTECTED',
        'The configured Super Admin Gmail account cannot be deactivated.',
      );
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
    if (old.role === 'admin' && id !== req.user.id && !isSuperAdmin(req.user)) {
      throw new HttpError(
        403,
        'SUPER_ADMIN_REQUIRED',
        'Only the Super Admin can reset an Administrator password.',
      );
    }
    const data = validate(resetPasswordSchema, req.body);
    const nextProvider = old.email ? 'both' : 'local';
    await db.run(
      'UPDATE users SET password_hash = $1, auth_provider = $2, updated_at = $3 WHERE id = $4',
      [hashPassword(data.newPassword), nextProvider, nowIso(), id],
    );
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

function serializeLockout(row) {
  const lockedUntil = row.locked_until || null;
  return {
    id: row.id,
    keyType: row.key_type,
    keyValue: row.key_value,
    failedCount: row.failed_count,
    firstFailedAt: row.first_failed_at,
    lastFailedAt: row.last_failed_at,
    lockedUntil,
    lockedAt: row.locked_at,
    lockCount: row.lock_count,
    locked: Boolean(lockedUntil && new Date(lockedUntil).getTime() > Date.now()),
  };
}

router.get(
  '/users/login-lockouts',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const status = String(req.query.status || 'locked').toLowerCase();
    const now = nowIso();
    const rows = status === 'all'
      ? await db.all(
          'SELECT * FROM login_lockouts ORDER BY COALESCE(locked_until, last_failed_at) DESC, id DESC LIMIT 200',
        )
      : await db.all(
          `SELECT * FROM login_lockouts
           WHERE locked_until IS NOT NULL AND locked_until > $1
           ORDER BY locked_until DESC, id DESC LIMIT 200`,
          [now],
        );
    res.json({ rows: rows.map(serializeLockout) });
  }),
);

router.post(
  '/users/login-lockouts/:id/unlock',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const row = await db.get('SELECT * FROM login_lockouts WHERE id = $1', [id]);
    if (!row) throw new HttpError(404, 'LOCKOUT_NOT_FOUND', 'Login lockout record not found.');
    await db.run('DELETE FROM login_lockouts WHERE id = $1', [id]);
    await writeAudit(db, {
      user: req.user,
      action: 'auth.lockout_unlocked',
      entityType: 'auth',
      entityId: id,
      oldValues: serializeLockout(row),
      reason: 'Unlocked by administrator',
    });
    res.json({ ok: true });
  }),
);

export default router;
