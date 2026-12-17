import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import { originCheck, sessionMiddleware } from './auth.js';
import { getDb } from './db.js';
import { HttpError } from './util.js';
import authRoutes from './routes/auth.js';
import metaRoutes from './routes/meta.js';
import classRoutes from './routes/classes.js';
import studentRoutes from './routes/students.js';
import paymentRoutes from './routes/payments.js';
import receiptRoutes from './routes/receipts.js';
import reportRoutes from './routes/reports.js';
import contributionRoutes from './routes/contributions.js';
import sessionRoutes from './routes/sessions.js';
import promotionRoutes from './routes/promotions.js';
import userRoutes from './routes/users.js';
import auditRoutes from './routes/audit.js';
import settingsRoutes from './routes/settings.js';
import dashboardRoutes from './routes/dashboard.js';
import searchRoutes from './routes/search.js';
import vanRoutes from './routes/vans.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Contribution and student records change during daily operations. Prevent browsers
  // and intermediary proxies from serving a cached API response.
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    // Google Identity Services opens a popup and uses postMessage to return
    // credentials. This policy keeps that flow working without isolating it.
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self' https://accounts.google.com; style-src 'self' 'unsafe-inline' https://accounts.google.com; img-src 'self' data: blob: https://*.googleusercontent.com; font-src 'self' data:; connect-src 'self' https://accounts.google.com https://oauth2.googleapis.com; frame-src 'self' https://accounts.google.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      );
    }
    const configuredOrigin = process.env.APP_ORIGIN;
    const reqOrigin = req.headers.origin;
    if (configuredOrigin && reqOrigin) {
      const allowed = configuredOrigin
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (allowed.includes(reqOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        if (req.method === 'OPTIONS') {
          return res.status(204).end();
        }
      }
    }
    next();
  });

  // Bulk student import accepts raw CSV/XLSX bytes (the JSON parser ignores it).
  app.use('/api/students/import', express.raw({ type: '*/*', limit: '10mb' }));
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(originCheck);
  app.use(sessionMiddleware(getDb()));

  if (process.env.LOG_REQUESTS === '1') {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on('finish', () => {
        console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`);
      });
      next();
    });
  }

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'rec-fee-management', time: new Date().toISOString() });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/meta', metaRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/search', searchRoutes);
  app.use('/api/classes', classRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/receipts', receiptRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/contributions', contributionRoutes);
  app.use('/api/fees', contributionRoutes);
  app.use('/api/sessions', sessionRoutes);
  app.use('/api/promotions', promotionRoutes);
  app.use('/api/audit', auditRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/vans', vanRoutes);
  app.use('/api', userRoutes);

  app.use('/api', (req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: `API route not found: ${req.method} ${req.originalUrl}` },
    });
  });

  const clientDist = path.resolve(__dirname, '../../client/dist');
  const indexHtml = path.join(clientDist, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(
      express.static(clientDist, {
        index: false,
        maxAge: '1y',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  } else {
    app.get('/', (req, res) => {
      res.json({
        service: 'REC Contribution Management API',
        message: 'API is running. Start the Vite dev server for the UI, or build the client for production.',
      });
    });
  }

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: { code: 'INVALID_JSON', message: 'The request body is not valid JSON.' },
      });
    }
    let status = err instanceof HttpError ? err.status : 500;
    let code = err instanceof HttpError ? err.code : 'INTERNAL_ERROR';
    let message =
      err instanceof HttpError ? err.message : 'An unexpected error occurred. Please try again.';
    let details = err instanceof HttpError ? err.details : undefined;

    if (String(err?.code || '').startsWith('23')) {
      status = 409;
      code = 'CONSTRAINT_VIOLATION';
      if (err.code === '23505') {
        message = 'A record with this unique value already exists.';
      } else if (err.code === '23503') {
        status = 422;
        message = 'This record is linked to other data and cannot be changed that way.';
      } else {
        message = 'The submitted data conflicts with an existing record.';
      }
    }

    if (status >= 500) {
      console.error('[error]', err);
    }
    if (Number.isFinite(err?.retryAfterSeconds)) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(err.retryAfterSeconds))));
    }
    res.status(status).json({
      error: {
        code,
        message,
        ...(details ? { details } : {}),
        ...(Number.isFinite(err?.retryAfterSeconds) ? { retryAfterSeconds: err.retryAfterSeconds } : {}),
      },
    });
  });

  return app;
}
