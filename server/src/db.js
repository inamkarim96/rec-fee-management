import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { migrate } from './schema.js';

let instance = null;

export function defaultDbPath() {
  const dataDir = path.resolve(process.cwd(), 'data');
  return path.join(dataDir, 'fee.db');
}

export function openDatabase(filePath) {
  if (filePath !== ':memory:') {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  const db = new Database(filePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 10000');
  db.pragma('synchronous = NORMAL');
  migrate(db);
  return db;
}

export function getDb() {
  if (!instance) {
    instance = openDatabase(process.env.DB_PATH || defaultDbPath());
  }
  return instance;
}

export function closeDb() {
  if (instance) {
    instance.close();
    instance = null;
  }
}
