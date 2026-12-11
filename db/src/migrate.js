import { closeDb, ensureDbReady } from './index.js';

await ensureDbReady();
console.log('Database migrated successfully.');
await closeDb();
