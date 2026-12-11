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

const RESPONSE_SKIP = new Set([...HOP_BY_HOP, 'content-encoding', 'content-length']);

function backendOrigin() {
  const raw = process.env.BACKEND_URL;
  if (!raw) throw new Error('BACKEND_URL is not configured.');
  const backend = new URL(raw.trim());
  if (!['http:', 'https:'].includes(backend.protocol)) {
    throw new Error('BACKEND_URL must use HTTP or HTTPS.');
  }
  if (backend.pathname !== '/' || backend.search || backend.hash) {
    throw new Error('BACKEND_URL must contain only the backend origin.');
  }
  return backend.origin;
}

export default async function handler(req, res) {
  let target;
  try {
    target = new URL(req.url || '/api', backendOrigin());
  } catch (error) {
    res.status(503).json({
      error: {
        code: 'BACKEND_NOT_CONFIGURED',
        message: error instanceof Error ? error.message : 'Invalid BACKEND_URL.',
      },
    });
    return;
  }

  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (FORWARD_SKIP.has(name.toLowerCase()) || value === undefined) continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }

  const publicHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (publicHost) headers.set('x-forwarded-host', Array.isArray(publicHost) ? publicHost[0] : publicHost);
  headers.set('x-forwarded-proto', 'https');

  const options = { method: req.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(req.method || 'GET')) {
    options.body = req;
    options.duplex = 'half';
  }

  try {
    const upstream = await fetch(target, options);
    res.status(upstream.status);
    upstream.headers.forEach((value, name) => {
      if (!RESPONSE_SKIP.has(name.toLowerCase())) res.setHeader(name, value);
    });
    const cookies = upstream.headers.getSetCookie?.();
    if (cookies?.length) res.setHeader('set-cookie', cookies);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error('API proxy request failed:', error?.name || 'Error');
    if (!res.headersSent) {
      res.status(502).json({
        error: { code: 'BACKEND_UNAVAILABLE', message: 'The application backend is unavailable.' },
      });
    } else {
      res.end();
    }
  }
}
