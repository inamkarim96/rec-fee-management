import bcrypt from 'bcryptjs';
import { closeDb, ensureDbReady } from './index.js';

/**
 * ============================================================================
 * Configuration Initializer (PostgreSQL / Neon)
 * ----------------------------------------------------------------------------
 * Creates configuration only — roles, users, settings, classes, and the current
 * academic session. Fees are left unconfigured until an administrator enters
 * them in Settings. No students and no payments.
 *
 *   npm run db:seed         -> initialize if empty
 *   npm run db:reset        -> wipe all rows and recreate configuration only
 *
 * Flags:
 *   --reset   truncate all application tables before seeding
 * ============================================================================
 */

const ALL_PERMISSION_KEYS = [
  'dashboard.view',
  'students.view',
  'students.manage',
  'classes.view',
  'classes.manage',
  'payments.create',
  'payments.correct',
  'payments.reverse',
  'sessions.view',
  'sessions.manage',
  'promotions.manage',
  'fees.view',
  'fees.manage',
  'fees.generate',
  'reports.view',
  'reports.export',
  'receipts.view',
  'users.manage',
  'audit.view',
  'settings.manage',
];

function nowIso() {
  return new Date().toISOString();
}

function todayPKT() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const reset = process.argv.includes('--reset');
const db = await ensureDbReady();

if (reset) {
  await db.exec(`
    TRUNCATE TABLE
      receipts,
      payment_corrections,
      payment_reversals,
      payments,
      fee_generation_runs,
      fee_obligations,
      promotion_records,
      promotion_batches,
      student_enrollments,
      student_class_history,
      scheduled_class_dates,
      fee_structures,
      students,
      transport_vans,
      academic_sessions,
      classes,
      sessions,
      users,
      roles,
      audit_logs,
      system_settings,
      counters
    RESTART IDENTITY CASCADE;
  `);
}

const existing = (await db.get('SELECT COUNT(*) AS c FROM users')).c;
if (existing > 0) {
  console.log('Database already contains users. Use "npm run db:reset" for a clean reset.');
  await closeDb();
  process.exit(0);
}

const today = todayPKT();
const currentYear = Number(today.slice(0, 4));
const ts = nowIso();

const accountantPermissions = [
  'dashboard.view',
  'students.view',
  'students.manage',
  'classes.view',
  'payments.create',
  'fees.view',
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
const teamLeadPermissions = [
  'dashboard.view',
  'students.view',
  'students.manage',
  'classes.view',
  'classes.manage',
  'payments.create',
  'payments.correct',
  'payments.reverse',
  'sessions.view',
  'sessions.manage',
  'promotions.manage',
  'fees.view',
  'fees.manage',
  'fees.generate',
  'reports.view',
  'reports.export',
  'receipts.view',
  'audit.view',
];
const deputyTeamLeadPermissions = teamLeadPermissions.filter(
  (permission) => !['payments.reverse', 'audit.view'].includes(permission),
);
const financePermissions = [
  'dashboard.view',
  'students.view',
  'students.manage',
  'classes.view',
  'payments.create',
  'payments.correct',
  'sessions.view',
  'fees.view',
  'fees.manage',
  'fees.generate',
  'reports.view',
  'reports.export',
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
    name: 'team_lead',
    label: 'Team Lead',
    description:
      'Full operational access to students, contributions, payments, sessions, reports and audit history.',
    permissions: teamLeadPermissions,
  },
  {
    name: 'deputy_team_lead',
    label: 'Deputy Team Lead',
    description:
      'Operational access to students, contributions, payments, sessions and reports without reversal or audit access.',
    permissions: deputyTeamLeadPermissions,
  },
  {
    name: 'finance',
    label: 'Finance',
    description:
      'Contribution collection, correction, contribution structures, receipts and financial reports.',
    permissions: financePermissions,
  },
  {
    name: 'accountant',
    label: 'Accountant / Finance Officer',
    description: 'Fee collection, students, receipts, sessions and reports.',
    permissions: accountantPermissions,
  },
  {
    name: 'other',
    label: 'Other',
    description: 'Read-only access to students, contributions, sessions, receipts and reports.',
    permissions: viewerPermissions,
  },
  {
    name: 'viewer',
    label: 'Report Viewer',
    description: 'Read-only access to dashboards and reports.',
    permissions: viewerPermissions,
  },
];

for (const role of roles) {
  await db.run(
    'INSERT INTO roles (name, label, description, permissions, created_at) VALUES ($1, $2, $3, $4, $5)',
    [role.name, role.label, role.description, JSON.stringify(role.permissions), ts],
  );
}
const roleRows = await db.all('SELECT id, name FROM roles');
const roleIds = Object.fromEntries(roleRows.map((r) => [r.name, r.id]));

const hashPassword = (password) => bcrypt.hashSync(password, 10);
const production = process.env.NODE_ENV === 'production';
const adminUsername = String(process.env.ADMIN_USERNAME || (production ? '' : 'admin')).trim();
const adminPassword = process.env.ADMIN_PASSWORD || (production ? '' : 'admin123');
if (!adminUsername || !adminPassword) {
  throw new Error('Set ADMIN_USERNAME and ADMIN_PASSWORD before initializing a production database.');
}
await db.run(
  `INSERT INTO users (username, full_name, password_hash, role_id, active, created_at, updated_at)
   VALUES ($1, $2, $3, $4, 1, $5, $6)`,
  [adminUsername, 'System Administrator', hashPassword(adminPassword), roleIds.admin, ts, ts],
);
if (!production) {
  await db.run(
    `INSERT INTO users (username, full_name, password_hash, role_id, active, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 1, $5, $6)`,
    ['accountant', 'Ayesha Khan', hashPassword('accountant123'), roleIds.accountant, ts, ts],
  );
  await db.run(
    `INSERT INTO users (username, full_name, password_hash, role_id, active, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 1, $5, $6)`,
    ['viewer', 'Report Viewer', hashPassword('viewer123'), roleIds.viewer, ts, ts],
  );
}
const admin = await db.get('SELECT id FROM users WHERE username = $1', [adminUsername]);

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
  payment_methods: JSON.stringify([
    { value: 'cash', label: 'Cash', active: true },
    { value: 'bank', label: 'Bank Transfer', active: true },
    { value: 'easypaisa', label: 'EasyPaisa', active: false },
    { value: 'online', label: 'Online', active: true },
    { value: 'other', label: 'Other', active: true },
  ]),
  default_payment_method: 'cash',
};
for (const [key, value] of Object.entries(settings)) {
  await db.run(
    'INSERT INTO system_settings (key, value, updated_at, updated_by) VALUES ($1, $2, $3, $4)',
    [key, value, ts, admin.id],
  );
}

for (let i = 1; i <= 6; i += 1) {
  await db.run(
    `INSERT INTO transport_vans (code, name, monthly_fee_paisa, active, sort_order, created_at, updated_at)
     VALUES ($1, $2, 0, 1, $3, $4, $5)
     ON CONFLICT DO NOTHING`,
    [`VAN-0${i}`, `Van ${i}`, i, ts, ts],
  );
}

const classNames = Array.from({ length: 10 }, (_, i) => `Class ${i + 1}`);
for (let index = 0; index < classNames.length; index += 1) {
  const name = classNames[index];
  await db.run(
    `INSERT INTO classes (name, code, description, active, sort_order, next_class_id, is_final,
       created_at, updated_at)
     VALUES ($1, $2, $3, 1, $4, NULL, 0, $5, $6)`,
    [name, `C${index + 1}`, `${name} — academic section`, index + 1, ts, ts],
  );
}
const classes = await db.all('SELECT * FROM classes ORDER BY sort_order, id');
for (let i = 0; i < classes.length; i += 1) {
  const next = classes[i + 1] ?? null;
  await db.run('UPDATE classes SET next_class_id = $1, is_final = $2 WHERE id = $3', [
    next ? next.id : null,
    next ? 0 : 1,
    classes[i].id,
  ]);
}

let session = await db.get('SELECT * FROM academic_sessions WHERE is_current = 1');
if (!session) {
  const any = await db.get('SELECT * FROM academic_sessions ORDER BY id LIMIT 1');
  if (any) {
    await db.run(
      `UPDATE academic_sessions
       SET name = $1, start_date = $2, end_date = $3, status = 'active', is_current = 1, updated_at = $4
       WHERE id = $5`,
      [`Session ${currentYear}`, `${currentYear}-01-01`, `${currentYear}-12-31`, ts, any.id],
    );
    session = await db.get('SELECT * FROM academic_sessions WHERE id = $1', [any.id]);
  } else {
    const inserted = await db.get(
      `INSERT INTO academic_sessions
        (name, start_date, end_date, status, is_current, notes, created_at, updated_at)
       VALUES ($1, $2, $3, 'active', 1, 'Current academic session', $4, $5)
       RETURNING *`,
      [`Session ${currentYear}`, `${currentYear}-01-01`, `${currentYear}-12-31`, ts, ts],
    );
    session = inserted;
  }
}

console.log('');
console.log('Configuration database initialized (PostgreSQL):');
console.log(`  Classes:        ${classes.length}`);
console.log(`  Session:        ${session.name} (${session.start_date} → ${session.end_date})`);
console.log('  Students:       0');
console.log('');
console.log('Sign-in accounts:');
console.log(`  Administrator  ${adminUsername} (password provided through ADMIN_PASSWORD)`);
if (!production) {
  console.log('  Accountant     accountant / accountant123 (local development only)');
  console.log('  Report viewer  viewer / viewer123 (local development only)');
}
console.log('');

await closeDb();
