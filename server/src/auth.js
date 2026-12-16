import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';
import { getSetting, HttpError, nowIso, safeJsonParse } from './util.js';

export const SESSION_COOKIE = 'rec_session';
const SESSION_DAYS = 7;

export function normalizeEmail(email) {
  if (!email) return null;
  const trimmed = String(email).trim().toLowerCase();
  return trimmed || null;
}

export function adminGmail() {
  return normalizeEmail(process.env.ADMIN_GMAIL);
}

export async function maxGoogleUsersLimit(db) {
  const saved = db ? await getSetting(db, 'max_google_users', null) : null;
  const parsed = Number(saved ?? process.env.MAX_GOOGLE_USERS);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 4;
}

export function isSuperAdminEmail(email) {
  const configured = adminGmail();
  const normalized = normalizeEmail(email);
  return Boolean(configured && normalized && configured === normalized);
}

export function isSuperAdmin(user) {
  if (!user || user.role !== 'admin') return false;
  const configured = adminGmail();
  if (configured) {
    return Boolean(user.email && normalizeEmail(user.email) === configured);
  }
  return true;
}

const googleClient = new OAuth2Client();
let customGoogleVerifier = null;

/** Test-only hook to verify Google ID tokens without network calls. */
export function setGoogleTokenVerifier(verifier) {
  customGoogleVerifier = typeof verifier === 'function' ? verifier : null;
}

export async function verifyGoogleIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    throw new HttpError(400, 'MISSING_GOOGLE_TOKEN', 'Google sign-in credential is required.');
  }
  if (customGoogleVerifier && process.env.NODE_ENV === 'test') {
    const payload = await customGoogleVerifier(idToken);
    if (!payload || !payload.email) {
      throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Invalid Google sign-in token.');
    }
    if (payload.email_verified === false) {
      throw new HttpError(403, 'EMAIL_NOT_VERIFIED', 'Google account email is not verified.');
    }
    return {
      sub: String(payload.sub || payload.email),
      email: normalizeEmail(payload.email),
      name: String(payload.name || payload.email).trim(),
    };
  }
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) {
    throw new HttpError(
      503,
      'GOOGLE_AUTH_NOT_CONFIGURED',
      'Google Sign-In is not configured on this server (missing GOOGLE_CLIENT_ID).',
    );
  }
  let ticket;
  try {
    ticket = await googleClient.verifyIdToken({ idToken, audience: clientId });
  } catch {
    throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Could not verify Google sign-in token.');
  }
  const payload = ticket.getPayload();
  if (!payload?.email) {
    throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Google token did not include an email address.');
  }
  if (!payload.email_verified) {
    throw new HttpError(403, 'EMAIL_NOT_VERIFIED', 'Your Google account email must be verified.');
  }
  return {
    sub: String(payload.sub),
    email: normalizeEmail(payload.email),
    name: String(payload.name || payload.email).trim(),
  };
}

export const ALL_PERMISSIONS = [
  { key: 'dashboard.view', label: 'View dashboard', group: 'Dashboard' },
  { key: 'students.view', label: 'View students & payment history', group: 'Students' },
  { key: 'students.manage', label: 'Add, edit, transfer & deactivate students', group: 'Students' },
  { key: 'classes.view', label: 'View classes', group: 'Classes' },
  { key: 'classes.manage', label: 'Add & edit classes', group: 'Classes' },
  { key: 'payments.create', label: 'Enter contribution payments', group: 'Payments' },
  { key: 'payments.correct', label: 'Correct payments', group: 'Payments' },
  { key: 'payments.reverse', label: 'Reverse payments', group: 'Payments' },
  { key: 'sessions.view', label: 'View academic sessions & history', group: 'Academics' },
  { key: 'sessions.manage', label: 'Create, activate & close academic sessions', group: 'Academics' },
  { key: 'promotions.manage', label: 'Preview, apply & revert student promotions', group: 'Academics' },
  { key: 'fees.view', label: 'View contribution structures', group: 'Contributions' },
  { key: 'fees.manage', label: 'Manage contribution structures & class days', group: 'Contributions' },
  { key: 'fees.generate', label: 'Generate monthly contribution obligations', group: 'Contributions' },
  { key: 'reports.view', label: 'View reports', group: 'Reports' },
  { key: 'reports.export', label: 'Export & print reports', group: 'Reports' },
  { key: 'receipts.view', label: 'View & print receipts', group: 'Receipts' },
  { key: 'users.manage', label: 'Manage users & role permissions', group: 'Administration' },
  { key: 'audit.view', label: 'View audit logs', group: 'Administration' },
  { key: 'settings.manage', label: 'Manage system settings', group: 'Administration' },
];

export const ALL_PERMISSION_KEYS = ALL_PERMISSIONS.map((p) => p.key);

export function hashPassword(password) {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password, hash) {
  return bcrypt.compareSync(password, hash);
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function parsePermissions(raw) {
  const list = safeJsonParse(raw, []);
  return Array.isArray(list) ? list.filter((p) => typeof p === 'string') : [];
}

function rowToUser(row) {
  if (!row) return null;
  const email = normalizeEmail(row.email);
  const role = row.role_name;
  const configuredAdmin = adminGmail();
  const isSuper =
    role === 'admin' && (configuredAdmin ? email === configuredAdmin : true);
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    email,
    authProvider: row.auth_provider || 'local',
    superAdminApproved: Boolean(row.super_admin_approved),
    isSuperAdmin: isSuper,
    roleId: row.role_id,
    role,
    roleLabel: row.role_label,
    permissions: role === 'admin' ? ALL_PERMISSION_KEYS : parsePermissions(row.permissions),
    active: Boolean(row.active),
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
  };
}

export async function findUserById(db, id) {
  return rowToUser(
    await db.get(
      `SELECT u.*, r.name AS role_name, r.label AS role_label, r.permissions
       FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
      [id],
    ),
  );
}

export async function createSession(db, userId, userAgent = '') {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db.run('DELETE FROM sessions WHERE expires_at <= $1', [nowIso()]);
  await db.run(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent) VALUES ($1, $2, $3, $4, $5)',
    [hashToken(token), userId, nowIso(), expires.toISOString(), userAgent.slice(0, 300)],
  );
  return { token, expires };
}

export async function destroySession(db, token) {
  if (!token) return;
  await db.run('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}

export async function userFromRequest(db, req) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  const row = await db.get(
    `SELECT u.*, r.name AS role_name, r.label AS role_label, r.permissions, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     JOIN roles r ON r.id = u.role_id
     WHERE s.token_hash = $1`,
    [hashToken(token)],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now() || !row.active) {
    await db.run('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
    return null;
  }
  return rowToUser(row);
}

export function sessionMiddleware(db) {
  return async (req, _res, next) => {
    try {
      req.user = await userFromRequest(db, req);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(req, _res, next) {
  if (!req.user) {
    return next(new HttpError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'));
  }
  next();
}

export function hasPermission(user, permission) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (permission === 'users.manage') return false;
  return user.permissions.includes(permission);
}

export function requirePermission(permission) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new HttpError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'));
    }
    if (!hasPermission(req.user, permission)) {
      return next(
        new HttpError(403, 'FORBIDDEN', 'You do not have permission to perform this action.'),
      );
    }
    next();
  };
}

export function requireAdmin(req, _res, next) {
  if (!req.user) {
    return next(new HttpError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'));
  }
  if (req.user.role !== 'admin') {
    return next(new HttpError(403, 'FORBIDDEN', 'Only an administrator can manage user accounts.'));
  }
  next();
}

/**
 * Basic CSRF hardening: in production, mutating requests with a browser Origin
 * must originate from the same host that served the app.
 */
export function originCheck(req, _res, next) {
  if (process.env.NODE_ENV !== 'production') return next();
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const configuredOrigin = process.env.APP_ORIGIN;
    if (configuredOrigin) {
      const allowed = configuredOrigin
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!allowed.includes(origin)) {
        return next(new HttpError(403, 'INVALID_ORIGIN', 'Request origin is not allowed.'));
      }
      return next();
    }
    const originHost = new URL(origin).host;
    if (originHost !== req.headers.host) {
      return next(new HttpError(403, 'INVALID_ORIGIN', 'Request origin is not allowed.'));
    }
  } catch {
    return next(new HttpError(403, 'INVALID_ORIGIN', 'Request origin is not allowed.'));
  }
  next();
}

export function setSessionCookie(res, token, expires) {
  const sameSite = process.env.COOKIE_SAME_SITE || 'lax';
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite,
    secure: process.env.COOKIE_SECURE === 'true' || sameSite === 'none',
    expires,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** In-memory login throttle (per username + IP). */
const loginAttempts = new Map();
export function checkLoginRateLimit(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return;
  }
  entry.count += 1;
  if (entry.count > 10) {
    throw new HttpError(
      429,
      'TOO_MANY_ATTEMPTS',
      'Too many sign-in attempts. Please wait 15 minutes and try again.',
    );
  }
}

export function clearLoginRateLimit(key) {
  loginAttempts.delete(key);
}
