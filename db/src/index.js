import pg from 'pg';
import { migrate } from './schema.js';

const { Pool, types } = pg;

// Parse PostgreSQL INT8 / BIGINT (e.g. COUNT(*), SUM()) and NUMERIC as JS numbers.
types.setTypeParser(20, (value) => (value === null ? null : Number(value)));
types.setTypeParser(1700, (value) => (value === null ? null : Number(value)));

let poolInstance = null;
let dbWrapper = null;
let migrationPromise = null;

function shouldUseSsl(config) {
  const explicit = String(
    process.env.PGSSLMODE || process.env.DB_SSL || '',
  ).trim().toLowerCase();
  if (['disable', 'false', '0', 'no'].includes(explicit)) return false;
  if (['require', 'true', '1', 'yes', 'verify-full', 'verify-ca'].includes(explicit)) {
    return { rejectUnauthorized: false };
  }
  const conn = String(config.connectionString || '');
  const host = String(config.host || '');
  if (
    conn.includes('sslmode=require') ||
    conn.includes('neon.tech') ||
    (host && host !== 'localhost' && host !== '127.0.0.1')
  ) {
    return { rejectUnauthorized: false };
  }
  return false;
}

// The original Neon database was removed; deployments that still carry its
// default database name in DATABASE_URL transparently connect to the active one.
const LEGACY_DATABASE_NAMES = new Map([['neondb', 'rec-fee-management']]);

function normalizeConnectionString(value) {
  const connectionString = String(value ?? '').trim();
  if (!connectionString) return connectionString;
  try {
    const url = new URL(connectionString);
    const current = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    const replacement = LEGACY_DATABASE_NAMES.get(current);
    if (replacement) {
      url.pathname = `/${replacement}`;
      return url.toString();
    }
  } catch {
    // Let the pg driver report malformed connection strings.
  }
  return connectionString;
}

function normalizeDatabaseName(value) {
  const database = String(value ?? '');
  return LEGACY_DATABASE_NAMES.get(database) ?? database;
}

export function resolvePgConfig(override = null) {
  if (typeof override === 'string') {
    const config = { connectionString: normalizeConnectionString(override) };
    const ssl = shouldUseSsl(config);
    if (ssl) config.ssl = ssl;
    return config;
  }
  if (override && typeof override === 'object') {
    const config = { ...override };
    if (config.connectionString) {
      config.connectionString = normalizeConnectionString(config.connectionString);
    }
    if (config.database) config.database = normalizeDatabaseName(config.database);
    const ssl = shouldUseSsl(config);
    if (ssl && config.ssl === undefined) config.ssl = ssl;
    return config;
  }

  const connectionString = process.env.DATABASE_URL || process.env.NEON_DATABASE_URL || '';
  if (connectionString.trim()) {
    const config = { connectionString: normalizeConnectionString(connectionString) };
    const ssl = shouldUseSsl(config);
    if (ssl) config.ssl = ssl;
    return config;
  }

  const host = process.env.PGHOST || process.env.DB_HOST || 'localhost';
  const port = Number(process.env.PGPORT || process.env.DB_PORT || 5432);
  const database = normalizeDatabaseName(process.env.PGDATABASE || process.env.DB_NAME || 'rec_fee');
  const user = process.env.PGUSER || process.env.DB_USER || 'postgres';
  const password = process.env.PGPASSWORD ?? process.env.DB_PASSWORD ?? '';

  const config = { host, port, database, user, password };
  const ssl = shouldUseSsl(config);
  if (ssl) config.ssl = ssl;
  return config;
}

function wrapRunner(runner, poolRef = null) {
  return {
    async query(sql, params = []) {
      return runner.query(sql, params);
    },
    async get(sql, params = []) {
      const res = await runner.query(sql, params);
      return res.rows[0] ?? undefined;
    },
    async all(sql, params = []) {
      const res = await runner.query(sql, params);
      return res.rows;
    },
    async run(sql, params = []) {
      const res = await runner.query(sql, params);
      return {
        rowCount: res.rowCount ?? 0,
        rows: res.rows,
        lastInsertRowid: res.rows?.[0]?.id ?? null,
      };
    },
    async exec(sql) {
      return runner.query(sql);
    },
    async transaction(fn) {
      if (!poolRef) {
        return fn(this);
      }
      const client = await poolRef.connect();
      const tx = wrapRunner(client, null);
      try {
        await client.query('BEGIN');
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      if (poolRef) {
        await poolRef.end();
      }
    },
  };
}

export async function openDatabase(configOverride = null) {
  const pgConfig = resolvePgConfig(configOverride);
  const pool = new Pool({
    ...pgConfig,
    max: Number(process.env.PG_POOL_MAX || (process.env.VERCEL ? 5 : 10)),
    idleTimeoutMillis: 60000,
    connectionTimeoutMillis: 10000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  });
  const db = wrapRunner(pool, pool);
  await migrate(db);
  return db;
}

export function getDb() {
  if (!dbWrapper) {
    const pgConfig = resolvePgConfig();
    poolInstance = new Pool({
      ...pgConfig,
      max: Number(process.env.PG_POOL_MAX || (process.env.VERCEL ? 5 : 10)),
      idleTimeoutMillis: 60000,
      connectionTimeoutMillis: 10000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });
    dbWrapper = wrapRunner(poolInstance, poolInstance);
  }
  return dbWrapper;
}

export async function ensureDbReady() {
  const db = getDb();
  if (!migrationPromise) {
    migrationPromise = migrate(db).catch((err) => {
      migrationPromise = null;
      throw err;
    });
  }
  await migrationPromise;
  return db;
}

export async function closeDb() {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
    dbWrapper = null;
    migrationPromise = null;
  }
}

export { migrate };
