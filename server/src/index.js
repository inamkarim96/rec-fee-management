import { createApp } from './app.js';
import { closeDb, ensureDbReady } from './db.js';

await ensureDbReady();
const app = createApp();
const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '0.0.0.0';

const server = app.listen(port, host, () => {
  console.log(`REC Contribution Management API listening on http://localhost:${port}`);
});

function shutdown(signal) {
  console.log(`\n${signal} received. Shutting down...`);
  server.close(async () => {
    await closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
