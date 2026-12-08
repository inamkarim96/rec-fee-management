import express from 'express';
import { z } from 'zod';
import {
  ALL_PERMISSIONS,
  checkLoginRateLimit,
  clearLoginRateLimit,
  clearSessionCookie,
  createSession,
  destroySession,
  findUserById,
  hashPassword,
  requireAuth,
  SESSION_COOKIE,
  setSessionCookie,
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
    const key = `${req.ip}:${username.toLowerCase()}`;
    checkLoginRateLimit(key);

    const row = db
      .prepare(
        `SELECT u.*, r.name AS role_name, r.label AS role_label, r.permissions
         FROM users u JOIN roles r ON r.id = u.role_id
         WHERE u.username = ? COLLATE NOCASE`,
      )
      .get(username);

    if (!row || !row.active || !verifyPassword(password, row.password_hash)) {
      writeAudit(db, {
        user: null,
        action: 'auth.login_failed',
        entityType: 'auth',
        entityId: username,
        newValues: { username, ip: req.ip },
      });
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.');
    }

    clearLoginRateLimit(key);
    const { token, expires } = createSession(db, row.id, req.headers['user-agent'] || '');
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), row.id);
    setSessionCookie(res, token, expires);
    const user = findUserById(db, row.id);
    writeAudit(db, {
      user,
      action: 'auth.login',
      entityType: 'auth',
      entityId: user.id,
      newValues: { username: user.username },
    });
    res.json({
      user,
      permissions: ALL_PERMISSIONS,
      orgName: getSetting(db, 'org_name', 'REC Islamabad (JK)'),
    });
  }),
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const db = getDb();
    destroySession(db, req.cookies?.[SESSION_COOKIE]);
    clearSessionCookie(res);
    res.json({ ok: true });
  }),
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json({
      user: req.user,
      permissions: ALL_PERMISSIONS,
      orgName: getSetting(db, 'org_name', 'REC Islamabad (JK)'),
      currency: getSetting(db, 'currency', 'PKR'),
    });
  }),
);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(200),
});

router.post(
  '/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { currentPassword, newPassword } = validate(changePasswordSchema, req.body);
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(currentPassword, row.password_hash)) {
      throw new HttpError(400, 'INVALID_PASSWORD', 'Current password is incorrect.');
    }
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      hashPassword(newPassword),
      nowIso(),
      req.user.id,
    );
    writeAudit(db, {
      user: req.user,
      action: 'auth.change_password',
      entityType: 'user',
      entityId: req.user.id,
    });
    res.json({ ok: true });
  }),
);

export default router;
