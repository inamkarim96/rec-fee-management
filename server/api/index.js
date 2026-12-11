import { createApp } from '../src/app.js';
import { ensureDbReady } from '../src/db.js';

const app = createApp();

/**
 * Vercel serverless entry point for standalone backend deployment.
 * Ensures PostgreSQL / Neon schema migrations have run before handling requests.
 */
export default async function handler(req, res) {
  await ensureDbReady();
  return app(req, res);
}
