#!/usr/bin/env node
/**
 * One-time SQLite -> PostgreSQL (Neon) data import.
 *
 * The SQLite file is opened READ-ONLY. Nothing in it is modified.
 *
 * Safety:
 *  - Refuses to target the live `neondb` database unless `--allow-live` is passed.
 *  - Refuses to overwrite a non-empty target unless `--truncate` is passed.
 *  - Runs the whole import in a single transaction (all-or-nothing).
 *  - Verifies SQLite row counts against PostgreSQL after import.
 *
 * Usage:
 *   node scripts/import-sqlite-to-postgres.mjs --scratch --truncate
 *   node scripts/import-sqlite-to-postgres.mjs --url=<postgres-url> --truncate
 *
 * Options:
 *   --scratch          Use the `rec_Contribution_scratch` database on the configured Neon host.
 *   --url=<url>        Explicit target PostgreSQL connection string.
 *   --sqlite=<path>    Source SQLite file (default: db/data/Contribution.db).
 *   --truncate         Clear target tables first (required when target is non-empty).
 *   --allow-live       Permit targeting the `neondb` database. Use with extreme care.
 *   --dry-run          Report counts and compatibility only; never writes.
 *   --help             Show this help.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../db/src/index.js';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Tables in dependency order. Every table except `schema_migrations` is imported. */
const TABLES = [
  { name: 'roles', id: 'id' },
  { name: 'users', id: 'id' },
  { name: 'sessions' },
  { name: 'classes', id: 'id' },
  { name: 'academic_sessions', id: 'id' },
  { name: 'students', id: 'id' },
  { name: 'student_class_history', id: 'id' },
  { name: 'student_enrollments', id: 'id' },
  { name: 'Contribution_structures', id: 'id' },
  { name: 'scheduled_class_dates', id: 'id' },
  { name: 'Contribution_obligations', id: 'id' },
  { name: 'payments', id: 'id' },
  { name: 'payment_reversals', id: 'id' },
  { name: 'payment_corrections', id: 'id' },
  { name: 'receipts', id: 'id' },
  { name: 'promotion_batches', id: 'id' },
  { name: 'promotion_records', id: 'id' },
  { name: 'Contribution_generation_runs', id: 'id' },
  { name: 'audit_logs', id: 'id' },
  { name: 'system_settings' },
  { name: 'counters' },
];

const IDENT = (value) => `"${String(value).replaceAll('"', '""')}"`;

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  const text = readFileSync(path, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function parseArgs(argv) {
  const options = {
    scratch: false,
    truncate: false,
    allowLive: false,
    dryRun: false,
    help: false,
    url: null,
    sqlite: resolve(ROOT, 'db/data/Contribution.db'),
  };
  for (const arg of argv) {
    if (arg === '--scratch') options.scratch = true;
    else if (arg === '--truncate') options.truncate = true;
    else if (arg === '--allow-live') options.allowLive = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--url=')) options.url = arg.slice('--url='.length);
    else if (arg.startsWith('--sqlite=')) options.sqlite = resolve(ROOT, arg.slice('--sqlite='.length));
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

function describeTarget(connectionString) {
  const url = new URL(connectionString);
  return {
    host: url.host,
    database: url.pathname.replace(/^\//, ''),
    user: decodeURIComponent(url.username),
  };
}

function printHelp() {
  console.log(`SQLite -> PostgreSQL importer

  node scripts/import-sqlite-to-postgres.mjs --scratch --truncate
  node scripts/import-sqlite-to-postgres.mjs --url=<postgres-url> --truncate

Options:
  --scratch         Target rec_Contribution_scratch on the configured Neon host.
  --url=<url>       Explicit target PostgreSQL connection string.
  --sqlite=<path>   Source SQLite file (default: db/data/Contribution.db).
  --truncate        Clear the target tables first.
  --allow-live      Permit targeting the live neondb database.
  --dry-run         Check counts/compatibility without writing.
  --help            Show this help.`);
}

function chunk(values, size) {
  const out = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

async function main() {
  loadEnvFile(resolve(ROOT, 'server/.env'));
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    printHelp();
    return;
  }

  if (!existsSync(options.sqlite)) {
    throw new Error(`SQLite source not found: ${options.sqlite}`);
  }

  let targetUrl = options.url || process.env.DATABASE_URL;
  if (!targetUrl) throw new Error('No target database. Set DATABASE_URL or pass --url=<url>.');

  if (options.scratch) {
    const url = new URL(targetUrl);
    url.pathname = '/rec_Contribution_scratch';
    targetUrl = url.toString();
  }

  const target = describeTarget(targetUrl);
  console.log(`Source: ${options.sqlite}`);
  console.log(`Target: ${target.database} @ ${target.host} (user ${target.user})`);

  if (target.database === 'neondb' && !options.allowLive) {
    throw new Error(
      'Refusing to modify the live neondb database without --allow-live. ' +
      'Use --scratch to verify the import on the isolated test database.',
    );
  }

  const sqlite = new Database(options.sqlite, { readonly: true, fileMustExist: true });
  const sourceCounts = new Map();
  for (const table of TABLES) {
    const exists = sqlite
      .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?")
      .get(table.name);
    if (!exists) {
      sourceCounts.set(table.name, null);
      continue;
    }
    sourceCounts.set(table.name, sqlite.prepare(`SELECT COUNT(*) AS n FROM ${IDENT(table.name)}`).get().n);
  }

  console.log('\nSQLite row counts:');
  for (const [name, count] of sourceCounts) {
    console.log(`  ${name.padEnd(24)} ${count === null ? '(missing table)' : count}`);
  }

  const db = await openDatabase(targetUrl);
  try {
    const targetColumns = new Map();
    for (const table of TABLES) {
      const rows = await db.all(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1
         ORDER BY ordinal_position`,
        [table.name],
      );
      targetColumns.set(table.name, new Set(rows.map((r) => r.column_name)));
    }

    const existing = {};
    let totalExisting = 0;
    for (const table of TABLES) {
      if (sourceCounts.get(table.name) === null) continue;
      const row = await db.get(`SELECT COUNT(*)::int AS n FROM ${IDENT(table.name)}`);
      existing[table.name] = row?.n ?? 0;
      totalExisting += row?.n ?? 0;
    }

    console.log('\nPostgreSQL row counts before import:');
    for (const [name, count] of Object.entries(existing)) {
      console.log(`  ${name.padEnd(24)} ${count}`);
    }

    if (options.dryRun) {
      console.log('\nDry run: no changes written.');
      return;
    }

    if (totalExisting > 0 && !options.truncate) {
      throw new Error(
        `Target already contains ${totalExisting} rows. Re-run with --truncate to replace them, ` +
        'or choose an empty database.',
      );
    }

    const sqliteColumns = new Map();
    for (const table of TABLES) {
      if (sourceCounts.get(table.name) === null) continue;
      const cols = sqlite
        .prepare(`SELECT name FROM pragma_table_info(?) ORDER BY cid`)
        .all(table.name)
        .map((r) => r.name);
      const supported = cols.filter((col) => targetColumns.get(table.name).has(col));
      const skipped = cols.filter((col) => !targetColumns.get(table.name).has(col));
      sqliteColumns.set(table.name, supported);
      if (skipped.length) {
        console.warn(`  ! ${table.name}: skipping columns not present in PostgreSQL: ${skipped.join(', ')}`);
      }
      if (!supported.length) throw new Error(`${table.name}: no compatible columns found.`);
    }

    console.log('\nImporting in one transaction…');
    await db.transaction(async (tx) => {
      if (options.truncate) {
        const list = TABLES.filter((t) => sourceCounts.get(t.name) !== null)
          .map((t) => IDENT(t.name))
          .join(', ');
        await tx.exec(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
      }

      for (const table of TABLES) {
        const sourceCount = sourceCounts.get(table.name);
        if (sourceCount === null) {
          console.log(`  - ${table.name}: missing in SQLite (skipped)`);
          continue;
        }
        const columns = sqliteColumns.get(table.name);
        const rows = sqlite
          .prepare(`SELECT ${columns.map(IDENT).join(', ')} FROM ${IDENT(table.name)}`)
          .all();
        if (rows.length) {
          const columnList = columns.map(IDENT).join(', ');
          // Keep each statement well below PostgreSQL's parameter limit.
          for (const batch of chunk(rows, 250)) {
            const placeholders = batch
              .map(
                (_, rowIndex) =>
                  `(${columns
                    .map((__, colIndex) => `$${rowIndex * columns.length + colIndex + 1}`)
                    .join(', ')})`,
              )
              .join(', ');
            const values = batch.flatMap((row) => columns.map((col) => row[col]));
            await tx.run(`INSERT INTO ${IDENT(table.name)} (${columnList}) VALUES ${placeholders}`, values);
          }
        }
        console.log(`  + ${table.name}: ${rows.length}`);
      }

      for (const table of TABLES) {
        if (!table.id || sourceCounts.get(table.name) === null) continue;
        await tx.run(
          `SELECT setval(
             pg_get_serial_sequence($1, $2),
             COALESCE(MAX(${IDENT(table.id)}), 1),
             MAX(${IDENT(table.id)}) IS NOT NULL
           ) FROM ${IDENT(table.name)}`,
          [table.name, table.id],
        );
      }
    });

    console.log('\nVerifying row counts:');
    let failed = false;
    for (const table of TABLES) {
      const expected = sourceCounts.get(table.name);
      if (expected === null) continue;
      const actual = (await db.get(`SELECT COUNT(*)::int AS n FROM ${IDENT(table.name)}`))?.n ?? 0;
      const ok = expected === actual;
      if (!ok) failed = true;
      console.log(`  ${ok ? 'OK ' : 'BAD'} ${table.name.padEnd(24)} sqlite=${expected} postgres=${actual}`);
    }
    if (failed) throw new Error('Row-count verification failed.');

    console.log('\nImport complete and verified.');
  } finally {
    await db.close();
    sqlite.close();
  }
}

main().catch((err) => {
  console.error(`\nImport failed: ${err.message}`);
  process.exitCode = 1;
});
