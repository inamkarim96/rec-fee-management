#!/usr/bin/env node
/**
 * Deploy the Vercel frontend + API proxy.
 *
 * Security model
 * --------------
 * - Secrets and hostnames are read from the environment (or prompted for) and
 *   pushed straight to the Vercel CLI. They are never written to a file and are
 *   never committed. `.env` is gitignored.
 * - The only production variable this app needs on Vercel is `BACKEND_URL`:
 *   the origin of the persistent Express backend (no `/api` suffix).
 *
 * Usage
 * -----
 *   BACKEND_URL=https://rec-contribution-api.example.com npm run deploy:vercel
 *   npm run deploy:vercel -- https://rec-contribution-api.example.com
 *
 * Requires the Vercel CLI (`npm i -g vercel`) and a prior `vercel login`.
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import process from 'node:process';

const IS_WINDOWS = process.platform === 'win32';
const CLI = process.env.VERCEL_CLI || 'vercel';

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

function exec(args, options = {}) {
  const result = spawnSync(CLI, args, {
    stdio: 'inherit',
    shell: IS_WINDOWS,
    ...options,
  });
  if (result.error) fail(result.error.message);
  return result.status ?? 1;
}

function capture(args) {
  const result = spawnSync(CLI, args, {
    encoding: 'utf8',
    shell: IS_WINDOWS,
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function parseOrigin(raw) {
  const value = String(raw ?? '').trim();
  if (!value) fail('BACKEND_URL is required (the backend origin, e.g. https://api.example.com).');

  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`BACKEND_URL is not a valid URL: ${value}`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    fail('BACKEND_URL must use http:// or https://.');
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    fail('BACKEND_URL must be an origin only — no path, query or hash. Example: https://api.example.com');
  }
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    console.warn('⚠  BACKEND_URL uses http://. Production cookies should use https:// (set COOKIE_SECURE=true on the backend).');
  }
  return url.origin;
}

async function resolveBackend() {
  let raw = process.argv[2] || process.env.BACKEND_URL;
  let fromEnvironment = Boolean(process.env.BACKEND_URL);
  if (!raw) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    raw = await rl.question('Backend origin (https://api.example.com, no /api): ');
    rl.close();
    fromEnvironment = false;
  }
  return { origin: parseOrigin(raw), fromEnvironment };
}

async function main() {
  const cliVersion = capture(['--version']);
  if (cliVersion.status !== 0) {
    fail(
      'Vercel CLI not found.\n   Install it with: npm i -g vercel\n   Then run: vercel login',
    );
  }

  const { origin, fromEnvironment } = await resolveBackend();
  console.log(`\nBackend origin: ${origin}`);
  console.log(
    fromEnvironment
      ? 'Source: process environment (never written to disk).'
      : 'Source: interactive prompt (never written to disk).',
  );

  if (!existsSync('.vercel/project.json')) {
    console.log('\nLinking this folder to a Vercel project…');
    if (exec(['link']) !== 0) fail('vercel link failed.');
  }

  console.log('\nStoring BACKEND_URL in the Vercel project (production environment)…');
  // Remove any existing value so `env add` never prompts to overwrite.
  capture(['env', 'rm', 'BACKEND_URL', 'production', '--yes']);
  const add = spawnSync(CLI, ['env', 'add', 'BACKEND_URL', 'production'], {
    input: `${origin}\n`,
    stdio: ['pipe', 'inherit', 'inherit'],
    shell: IS_WINDOWS,
  });
  if (add.error) fail(add.error.message);
  if (add.status !== 0) fail('Could not store BACKEND_URL in Vercel. Run `vercel env add BACKEND_URL production` manually.');

  console.log('\nDeploying to production…');
  if (exec(['--prod']) !== 0) fail('vercel --prod failed.');

  console.log('\n✔ Deployed.\n');
  console.log('Final steps on the backend host (not on Vercel):');
  console.log('  APP_ORIGIN=<the exact https URL printed above>');
  console.log('  COOKIE_SECURE=true');
  console.log('  DB_PATH=<path to the persistent SQLite file on the durable volume>');
  console.log('\nNever commit .env — it is already excluded by .gitignore and .vercelignore.');
}

main().catch((error) => fail(error?.message || String(error)));
