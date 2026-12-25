import express from 'express';
import { z } from 'zod';
import {
  ALL_PERMISSIONS,
  assertLoginAllowed,
  clearLoginFailures,
  clearSessionCookie,
  createSession,
  destroySession,
  findUserById,
  hashPassword,
  isSuperAdminEmail,
  loginLockKeys,
  normalizeEmail,
  recordLoginFailure,
  requireAuth,
  SESSION_COOKIE,
  setSessionCookie,
  throwLoginLocked,
  verifyGoogleIdToken,
  verifyPassword,
} from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import { asyncHandler, getSetting, HttpError, nowIso, validate } from '../util.js';

const router = express.Router();

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required.').max(100),
  password: z.string().min(1, 'Password is required.').max(200),
});

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { username, password } = validate(loginSchema, req.body);
    const keys = loginLockKeys({ username, ip: req.ip });
    await assertLoginAllowed(db, keys);

    const row = await db.get(
      `SELECT u.*, r.name AS role_name, r.label AS role_label, r.permissions
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE LOWER(u.username) = LOWER($1)`,
      [username],
    );

    if (!row || !row.active || !row.password_hash || !verifyPassword(password, row.password_hash)) {
      const lock = await recordLoginFailure(db, keys);
      await writeAudit(db, {
        user: null,
        action: 'auth.login_failed',
        entityType: 'auth',
        entityId: username,
        newValues: { username, ip: req.ip, locked: lock.locked, lockedUntil: lock.lockedUntil ?? null },
      });
      if (lock.locked) throwLoginLocked(lock);
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.');
    }

    await clearLoginFailures(db, keys);
    const { token, expires } = await createSession(db, row.id, req.headers['user-agent'] || '');
    await db.run('UPDATE users SET last_login_at = $1 WHERE id = $2', [nowIso(), row.id]);
    setSessionCookie(res, token, expires);
    const user = await findUserById(db, row.id);
    await writeAudit(db, {
      user,
      action: 'auth.login',
      entityType: 'auth',
      entityId: user.id,
      newValues: { username: user.username },
    });
    res.json({
      user,
      permissions: ALL_PERMISSIONS,
      orgName: await getSetting(db, 'org_name', 'REC Islamabad (JK)'),
    });
  }),
);

const googleLoginSchema = z.object({
  credential: z.string().trim().min(1, 'Google sign-in credential is required.'),
});

router.post(
  '/google',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { credential } = validate(googleLoginSchema, req.body);
    const ipKeys = loginLockKeys({ ip: req.ip });
    await assertLoginAllowed(db, ipKeys);

    let profile;
    try {
      profile = await verifyGoogleIdToken(credential);
    } catch (err) {
      const ipLock = await recordLoginFailure(db, ipKeys);
      if (ipLock.locked) throwLoginLocked(ipLock);
      throw err;
    }
    const email = normalizeEmail(profile.email);
    const identityKeys = loginLockKeys({ email, ip: req.ip });
    await assertLoginAllowed(db, identityKeys);
    const ts = nowIso();
    let userId = null;

    if (isSuperAdminEmail(email)) {
      const adminRole = await db.get('SELECT * FROM roles WHERE name = $1', ['admin']);
      if (!adminRole) {
        throw new HttpError(500, 'ROLE_MISSING', 'Administrator role is not configured.');
      }
      const existing = await db.get('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email]);
      if (existing) {
        const provider = existing.password_hash ? 'both' : 'google';
        await db.run(
          `UPDATE users
           SET role_id = $1, active = 1, google_sub = $2, auth_provider = $3,
               super_admin_approved = 1, last_login_at = $4, updated_at = $4
           WHERE id = $5`,
          [adminRole.id, profile.sub, provider, ts, existing.id],
        );
        userId = existing.id;
      } else {
        const base =
          email
            .split('@')[0]
            .replace(/[^a-zA-Z0-9._-]/g, '')
            .slice(0, 32) || 'superadmin';
        let candidate = base;
        let suffix = 1;
        while (
          await db.get('SELECT id FROM users WHERE LOWER(username) = LOWER($1)', [candidate])
        ) {
          suffix += 1;
          candidate = `${base.slice(0, 26)}_${suffix}`;
        }
        const inserted = await db.run(
          `INSERT INTO users
            (username, full_name, email, auth_provider, google_sub, super_admin_approved,
             password_hash, role_id, active, created_at, updated_at, last_login_at)
           VALUES ($1, $2, $3, 'google', $4, 1, NULL, $5, 1, $6, $6, $6)
           RETURNING id`,
          [candidate, profile.name || 'Super Admin', email, profile.sub, adminRole.id, ts],
        );
        userId = Number(inserted.lastInsertRowid);
      }
    } else {
      const row = await db.get(
        `SELECT u.*, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id
         WHERE LOWER(u.email) = LOWER($1)`,
        [email],
      );
      if (!row) {
        const lock = await recordLoginFailure(db, identityKeys);
        await writeAudit(db, {
          user: null,
          action: 'auth.google_login_denied',
          entityType: 'auth',
          entityId: email,
          newValues: { email, ip: req.ip, reason: 'EMAIL_NOT_AUTHORIZED', locked: lock.locked, lockedUntil: lock.lockedUntil ?? null },
        });
        if (lock.locked) throwLoginLocked(lock);
        throw new HttpError(
          403,
          'GOOGLE_EMAIL_NOT_ALLOWED',
          'This Gmail account is not authorized to access this system. Contact the administrator.',
        );
      }
      if (!row.active) {
        const lock = await recordLoginFailure(db, identityKeys);
        await writeAudit(db, {
          user: null,
          action: 'auth.google_login_denied',
          entityType: 'auth',
          entityId: email,
          newValues: { email, ip: req.ip, reason: 'ACCOUNT_DISABLED', locked: lock.locked, lockedUntil: lock.lockedUntil ?? null },
        });
        if (lock.locked) throwLoginLocked(lock);
        throw new HttpError(
          403,
          'ACCOUNT_DISABLED',
          'This account has been deactivated. Contact the administrator.',
        );
      }
      const provider = row.password_hash ? 'both' : 'google';
      await db.run(
        `UPDATE users
         SET google_sub = COALESCE(google_sub, $1), auth_provider = $2,
             last_login_at = $3, updated_at = $3
         WHERE id = $4`,
        [profile.sub, provider, ts, row.id],
      );
      userId = row.id;
    }

    await clearLoginFailures(db, identityKeys);
    const { token, expires } = await createSession(db, userId, req.headers['user-agent'] || '');
    setSessionCookie(res, token, expires);
    const user = await findUserById(db, userId);
    await writeAudit(db, {
      user,
      action: 'auth.google_login',
      entityType: 'auth',
      entityId: user.id,
      newValues: { email: user.email, username: user.username, isSuperAdmin: user.isSuperAdmin },
    });
    res.json({
      user,
      permissions: ALL_PERMISSIONS,
      orgName: await getSetting(db, 'org_name', 'REC Islamabad (JK)'),
    });
  }),
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const db = getDb();
    await destroySession(db, req.cookies?.[SESSION_COOKIE]);
    clearSessionCookie(res);
    res.json({ ok: true });
  }),
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const [orgName, currency] = await Promise.all([
      getSetting(db, 'org_name', 'REC Islamabad (JK)'),
      getSetting(db, 'currency', 'PKR'),
    ]);
    res.json({
      user: req.user,
      permissions: ALL_PERMISSIONS,
      orgName,
      currency,
    });
  }),
);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(12, 'New password must be at least 12 characters.').max(200),
});

router.post(
  '/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { currentPassword, newPassword } = validate(changePasswordSchema, req.body);
    const row = await db.get('SELECT * FROM users WHERE id = $1', [req.user.id]);
    if (!row.password_hash) {
      throw new HttpError(
        400,
        'NO_LOCAL_PASSWORD',
        'Google Sign-In accounts do not have a local password to change.',
      );
    }
    if (!verifyPassword(currentPassword, row.password_hash)) {
      throw new HttpError(400, 'INVALID_PASSWORD', 'Current password is incorrect.');
    }
    await db.run('UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3', [
      hashPassword(newPassword),
      nowIso(),
      req.user.id,
    ]);
    await writeAudit(db, {
      user: req.user,
      action: 'auth.change_password',
      entityType: 'user',
      entityId: req.user.id,
    });
    res.json({ ok: true });
  }),
);

export default router;
