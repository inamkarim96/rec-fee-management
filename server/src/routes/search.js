import express from 'express';
import { requireAuth } from '../auth.js';
import { getDb } from '../db.js';
import { asyncHandler, HttpError } from '../util.js';
import { globalSearch } from '../services/reports.js';

const router = express.Router();

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      throw new HttpError(422, 'QUERY_TOO_SHORT', 'Enter at least two characters to search.');
    }
    if (q.length > 100) {
      throw new HttpError(422, 'QUERY_TOO_LONG', 'Search query is too long.');
    }
    res.json(await globalSearch(getDb(), q));
  }),
);

export default router;
