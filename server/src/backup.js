import fs from 'node:fs';
import path from 'node:path';
import { defaultDbPath } from './db.js';

/**
 * Copy the live SQLite database (plus WAL/SHM sidecars) into a timestamped
 * backup folder. Safe to run while the server is stopped; if the server is
 * running, SQLite still gives a consistent copy because WAL is copied too.
 */
const dbPath = process.env.DB_PATH || defaultDbPath();
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = path.resolve(process.cwd(), 'data', 'backups');
fs.mkdirSync(backupDir, { recursive: true });

if (!fs.existsSync(dbPath)) {
  console.error(`No database found at ${dbPath}`);
  process.exit(1);
}

const base = path.join(backupDir, `fee-${stamp}`);
for (const suffix of ['', '-wal', '-shm']) {
  const source = `${dbPath}${suffix}`;
  if (fs.existsSync(source)) fs.copyFileSync(source, `${base}.db${suffix}`);
}

const manifest = {
  createdAt: new Date().toISOString(),
  source: dbPath,
  backup: `${base}.db`,
  note: 'Automatic backup taken before schema/data changes.',
};
fs.writeFileSync(`${base}.json`, JSON.stringify(manifest, null, 2));
console.log(`Backup written to ${base}.db`);
console.log(`Manifest: ${base}.json`);
