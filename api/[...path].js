/**
 * Same-origin API proxy for the Vercel deployment.
 *
 * The browser always calls `/api/*` on the Vercel site; this function forwards
 * the request to the persistent Express backend. The backend origin is read
 * from the `BACKEND_URL` environment variable at runtime — it is never baked
 * into the bundle or committed to the repository.
 *
 * Configure it in the Vercel project (Settings → Environment Variables) or via
 * `npm run deploy:vercel`. Only the origin is expected, for example:
 *
 *   BACKEND_URL=https://rec-fee-api.example.com
 */

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const FORWARD_SKIP = new Set([
  ...HOP_BY_HOP,
  'host',
  'content-length',
  'accept-encoding',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-for',
]);

const RESPONSE_SKIP = new Set([
  ...HOP_BY_HOP,
  'content-encoding',
  'content-length',
]);

function readBackend() {
  const raw = process.env.BACKEND_URL;
  if (!raw) return { error: 'BACKEND_URL is not configured on this Vercel project.' };
  let base;
  try {
    base = new URL(raw.trim());
  } catch {
    return { error: 'BACKEND_URL must be a valid http:// or https:// origin.' };
  }
  if (!['http:', 'https:'].includes(base.protocol)) {
    return { error: 'BACKEND_URL must be an http:// or https:// origin.' };
  }
  if (base.pathname !== '/' || base.search || base.hash) {
    return { error: 'BACKEND_URL must be an origin only — no path, query or hash.' };
  }
  // Treat the configured value as an origin only, so `/api` is always appended.
  return { base };
}

module.exports = async function handler(req, res) {
  const { base, error } = readBackend();
  if (error) {
    res.status(503).json({ error: { code: 'BACKEND_NOT_CONFIGURED', message: error } });
    return;
  }

  let target;
  try {
    // Keep the original path + query string, but send it to the backend origin.
    target = new URL(req.url || '/', base.origin);
  } catch {
    res.status(500).json({ error: { code: 'BAD_BACKEND_URL', message: 'Could not build the upstream URL.' } });
    return;
  }

  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    const lower = name.toLowerCase();
    if (FORWARD_SKIP.has(lower)) continue;
    if (Array.isArray(value)) headers.set(name, value.join(', '));
    else if (value !== undefined) headers.set(name, value);
  }

  // Preserve the public host/protocol so the backend can build secure cookies
  // and validate the browser origin.
  const forwardedHost = req.headers['x-forwarded-host'] || req.headers.host;
  const forwardedProto = req.headers['x-forwarded-proto'] || 'https';
  if (forwardedHost) headers.set('x-forwarded-host', forwardedHost);
  headers.set('x-forwarded-proto', forwardedProto);

  const options = { method: req.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(req.method)) {
    options.body = req;
    options.duplex = 'half';
  }

  try {
    const upstream = await fetch(target, options);

    res.status(upstream.status);
    upstream.headers.forEach((value, name) => {
      if (!RESPONSE_SKIP.has(name.toLowerCase())) res.setHeader(name, value);
    });

    // Multiple Set-Cookie headers must be forwarded individually so the
    // session cookie survives the proxy.
    const cookies = upstream.headers.getSetCookie?.();
    if (cookies?.length) res.setHeader('set-cookie', cookies);

    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (err) {
    // Never log the backend URL or request body — they may contain secrets.
    console.error('API proxy request failed:', err?.name || 'Error');
    if (!res.headersSent) {
      res.status(502).json({ error: { code: 'BACKEND_UNAVAILABLE', message: 'The application backend is unavailable.' } });
    } else {
      res.end();
    }
  }
};
