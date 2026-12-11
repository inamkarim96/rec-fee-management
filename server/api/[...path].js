// Catch-all Vercel Function for every /api/* request.
//
// Vercel's file-system routing sends `/api` to `api/index.js` and any deeper
// path (for example `/api/auth/login`) here. Re-exporting the same handler
// keeps the original URL intact, so the Express routes mounted under `/api`
// match. A vercel.json rewrite would replace the path and break them.
export { default } from './index.js';
