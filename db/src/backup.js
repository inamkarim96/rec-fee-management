import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDb, ensureDbReady } from './index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backupDir = path.resolve(__dirname, '..', 'data', 'backups');
fs.mkdirSync(backupDir, { recursive: true });

const TABLES = [
  'roles',
  'users',
  'classes',
  'academic_sessions',
  'students',
  'student_class_history',
  'student_enrollments',
  'Contribution_structures',
  'scheduled_class_dates',
  'Contribution_obligations',
  'Contribution_generation_runs',
  'payments',
  'payment_reversals',
  'payment_corrections',
  'receipts',
  'promotion_batches',
  'promotion_records',
  'audit_logs',
  'system_settings',
  'counters',
];

const db = await ensureDbReady();
const snapshot = {};
for (const table of TABLES) {
  snapshot[table] = await db.all(`SELECT * FROM ${table}`);
}
await closeDb();

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outFile = path.join(backupDir, `pg-backup-${stamp}.json`);
fs.writeFileSync(outFile, JSON.stringify({ createdAt: new Date().toISOString(), tables: snapshot }, null, 2));
console.log(`PostgreSQL JSON backup written to ${outFile}`);
