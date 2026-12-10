import fs from 'node:fs';
import { ALL_PERMISSION_KEYS, hashPassword } from './auth.js';
import { defaultDbPath, openDatabase } from './db.js';
import {
  nowIso,
  todayPKT,
} from './util.js';

/**
 * ============================================================================
 * Configuration Initializer
 * ----------------------------------------------------------------------------
 * Creates configuration only — roles, users, settings, classes, the current
 * academic session. Fees are left unconfigured until an administrator enters
 * them in Settings. No students and no payments,
 * so the application starts completely clean of demo/seed transaction data.
 *
 *   npm run db:seed         -> initialize if empty
 *   npm run db:reset        -> delete database and recreate configuration only
 *
 * Flags:
 *   --reset   delete the database file first
 * ============================================================================
 */

const reset = process.argv.includes('--reset');
const dbPath = process.env.DB_PATH || defaultDbPath();
if (reset) {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${dbPath}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}
const db = openDatabase(dbPath);

const existing = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
if (existing > 0) {
  console.log('Database already contains users. Use "npm run db:reset" for a clean reset.');
  db.close();
  process.exit(0);
}

const today = todayPKT();
const currentYear = Number(today.slice(0, 4));
const ts = nowIso();

// ---------------------------------------------------------------------------
// Roles & users
// ---------------------------------------------------------------------------
const accountantPermissions = [
  'dashboard.view',
  'students.view',
  'students.manage',
  'classes.view',
  'payments.create',
  'fees.view',
  'fees.generate',
  'sessions.view',
  'reports.view',
  'reports.export',
  'receipts.view',
];
const viewerPermissions = [
  'dashboard.view',
  'students.view',
  'classes.view',
  'fees.view',
  'sessions.view',
  'reports.view',
  'receipts.view',
];

const roles = [
  {
    name: 'admin',
    label: 'Administrator',
    description: 'Full system access, users, settings and audit logs.',
    permissions: ALL_PERMISSION_KEYS,
  },
  {
    name: 'accountant',
    label: 'Accountant / Finance Officer',
    description: 'Fee collection, students, receipts, sessions and reports.',
    permissions: accountantPermissions,
  },
  {
    name: 'viewer',
    label: 'Report Viewer',
    description: 'Read-only access to dashboards and reports.',
    permissions: viewerPermissions,
  },
];
const insertRole = db.prepare(
  `INSERT INTO roles (name, label, description, permissions, created_at) VALUES (?, ?, ?, ?, ?)`,
);
for (const role of roles) {
  insertRole.run(role.name, role.label, role.description, JSON.stringify(role.permissions), ts);
}
const roleIds = Object.fromEntries(
  db.prepare('SELECT id, name FROM roles').all().map((r) => [r.name, r.id]),
);

const insertUser = db.prepare(
  `INSERT INTO users (username, full_name, password_hash, role_id, active, created_at, updated_at)
   VALUES (?, ?, ?, ?, 1, ?, ?)`,
);
insertUser.run('admin', 'System Administrator', hashPassword('admin123'), roleIds.admin, ts, ts);
insertUser.run(
  'accountant',
  'Ayesha Khan',
  hashPassword('accountant123'),
  roleIds.accountant,
  ts,
  ts,
);
insertUser.run('viewer', 'Report Viewer', hashPassword('viewer123'), roleIds.viewer, ts, ts);
const admin = {
  id: db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id,
  fullName: 'System Administrator',
  username: 'admin',
};

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
const settings = {
  org_name: 'REC Islamabad (JK)',
  currency: 'PKR',
  receipt_prefix: 'RCP',
  transaction_prefix: 'TXN',
  address_line: 'Main Campus, Islamabad, Pakistan',
  contact_line: '+92 51 1234567',
  report_footer: 'This is a computer-generated document. Please retain receipts for your records.',
  default_tuition_fee_paisa: '0',
  default_transport_fee_paisa: '0',
  proration_policy: 'full_month',
  auto_generate_obligations: '0',
};
const insertSetting = db.prepare(
  `INSERT INTO system_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)`,
);
for (const [key, value] of Object.entries(settings)) {
  insertSetting.run(key, value, ts, admin.id);
}

// ---------------------------------------------------------------------------
// Classes (progression is configurable via next_class_id; last is final)
// ---------------------------------------------------------------------------
const classNames = Array.from({ length: 10 }, (_, i) => `Class ${i + 1}`);
const insertClass = db.prepare(
  `INSERT INTO classes (name, code, description, active, sort_order, next_class_id, is_final,
     created_at, updated_at)
   VALUES (?, ?, ?, 1, ?, NULL, 0, ?, ?)`,
);
classNames.forEach((name, index) => {
  insertClass.run(name, `C${index + 1}`, `${name} — academic section`, index + 1, ts, ts);
});
const classes = db.prepare('SELECT * FROM classes ORDER BY sort_order, id').all();
for (let i = 0; i < classes.length; i += 1) {
  const next = classes[i + 1] ?? null;
  db.prepare('UPDATE classes SET next_class_id = ?, is_final = ? WHERE id = ?').run(
    next ? next.id : null,
    next ? 0 : 1,
    classes[i].id,
  );
}

// ---------------------------------------------------------------------------
// Academic session — reuse the one created by the migration if present
// ---------------------------------------------------------------------------
function ensureCurrentSession() {
  const current = db.prepare('SELECT * FROM academic_sessions WHERE is_current = 1').get();
  const any = current ?? db.prepare('SELECT * FROM academic_sessions ORDER BY id LIMIT 1').get();
  if (any) {
    db.prepare(
      `UPDATE academic_sessions
       SET name = ?, start_date = ?, end_date = ?, status = 'active', is_current = 1, updated_at = ?
       WHERE id = ?`,
    ).run(`Session ${currentYear}`, `${currentYear}-01-01`, `${currentYear}-12-31`, ts, any.id);
    return db.prepare('SELECT * FROM academic_sessions WHERE id = ?').get(any.id);
  }
  const result = db
    .prepare(
      `INSERT INTO academic_sessions
        (name, start_date, end_date, status, is_current, notes, created_at, updated_at)
       VALUES (?, ?, ?, 'active', 1, 'Current academic session', ?, ?)`,
    )
    .run(`Session ${currentYear}`, `${currentYear}-01-01`, `${currentYear}-12-31`, ts, ts);
  return db.prepare('SELECT * FROM academic_sessions WHERE id = ?').get(result.lastInsertRowid);
}
const session = ensureCurrentSession();

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log('');
console.log('Configuration database created:', dbPath);
console.log(`  Classes:        ${classes.length}`);
console.log(`  Session:        ${session.name} (${session.start_date} → ${session.end_date})`);
console.log('  Students:       0');
console.log('');
console.log('Sign-in accounts:');
console.log('  Administrator  admin / admin123');
console.log('  Accountant     accountant / accountant123');
console.log('  Report viewer  viewer / viewer123');
console.log('');

db.close();
