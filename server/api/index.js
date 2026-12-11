import { createApp } from '../src/app.js';
import { ensureDbReady } from '../src/db.js';
import { ALL_PERMISSION_KEYS, hashPassword } from '../src/auth.js';

const app = createApp();

async function ensureAdminCredentials(db) {
  const username = String(process.env.ADMIN_USERNAME || '').trim();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!username && !password) return;
  if (!username || !password) {
    throw new Error('Set both ADMIN_USERNAME and ADMIN_PASSWORD in the server environment.');
  }
  if (username.length > 100 || password.length < 12 || password.length > 200) {
    throw new Error('ADMIN_USERNAME must be at most 100 characters and ADMIN_PASSWORD 12–200 characters.');
  }

  await db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [75420831]);
    const markerKey = 'admin_env_credentials_initialized';
    const marker = await tx.get('SELECT value FROM system_settings WHERE key = $1', [markerKey]);
    if (marker?.value === '1') return;

    const timestamp = new Date().toISOString();
    await tx.run(
      `INSERT INTO roles (name, label, description, permissions, created_at)
       VALUES ('admin', 'Administrator', 'Full system access, users, settings and audit logs.', $1, $2)
       ON CONFLICT (name) DO NOTHING`,
      [JSON.stringify(ALL_PERMISSION_KEYS), timestamp],
    );
    const role = await tx.get("SELECT id FROM roles WHERE name = 'admin'");
    let admin = await tx.get('SELECT id FROM users WHERE role_id = $1 ORDER BY id LIMIT 1', [role.id]);
    if (admin) {
      await tx.run(
        'UPDATE users SET username = $1, password_hash = $2, active = 1, updated_at = $3 WHERE id = $4',
        [username, hashPassword(password), timestamp, admin.id],
      );
    } else {
      const result = await tx.run(
        `INSERT INTO users (username, full_name, password_hash, role_id, active, created_at, updated_at)
         VALUES ($1, 'Administrator', $2, $3, 1, $4, $4) RETURNING id`,
        [username, hashPassword(password), role.id, timestamp],
      );
      admin = { id: result.rows[0].id };
    }
    await tx.run(
      `INSERT INTO system_settings (key, value, updated_at, updated_by)
       VALUES ($1, '1', $2, $3)
       ON CONFLICT (key) DO UPDATE SET value = '1', updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`,
      [markerKey, timestamp, admin.id],
    );
  });
}

/**
 * Vercel serverless entry point for standalone backend deployment.
 * Ensures PostgreSQL / Neon schema migrations have run before handling requests.
 */
export default async function handler(req, res) {
  const db = await ensureDbReady();
  await ensureAdminCredentials(db);
  return app(req, res);
}
