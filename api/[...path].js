module.exports = async function handler(req, res) {
  const backend = process.env.BACKEND_URL;
  if (!backend) {
    res.status(503).json({ error: 'BACKEND_URL is not configured.' });
    return;
  }

  let target;
  try {
    const base = new URL(backend);
    if (!['https:', 'http:'].includes(base.protocol)) throw new Error('Invalid backend protocol.');
    target = new URL(req.url, base.origin);
    target.host = base.host;
    target.protocol = base.protocol;
  } catch {
    res.status(500).json({ error: 'BACKEND_URL must be a valid HTTP or HTTPS origin.' });
    return;
  }

  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (['host', 'connection', 'content-length', 'transfer-encoding', 'accept-encoding'].includes(name.toLowerCase())) continue;
    if (Array.isArray(value)) headers.set(name, value.join(', '));
    else if (value !== undefined) headers.set(name, value);
  }

  const options = { method: req.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(req.method)) {
    options.body = req;
    options.duplex = 'half';
  }

  try {
    const upstream = await fetch(target, options);
    res.status(upstream.status);
    upstream.headers.forEach((value, name) => {
      if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(name.toLowerCase())) {
        res.setHeader(name, value);
      }
    });
    const cookies = upstream.headers.getSetCookie?.();
    if (cookies?.length) res.setHeader('set-cookie', cookies);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error('Backend proxy request failed:', error);
    if (!res.headersSent) res.status(502).json({ error: 'The application backend is unavailable.' });
    else res.end();
  }
};
