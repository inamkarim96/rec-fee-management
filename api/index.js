let serverHandler;

module.exports = async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', 'https://vercel.invalid');
    const originalApiPath = url.searchParams.get('__api_path');
    if (originalApiPath !== null) {
      url.searchParams.delete('__api_path');
      const query = url.searchParams.toString();
      req.url = `/api/${originalApiPath.replace(/^\/+/, '')}${query ? `?${query}` : ''}`;
    }

    serverHandler ??= import('../server/api/index.js').then((module) => module.default);
    return await (await serverHandler)(req, res);
  } catch (error) {
    console.error('API handler failed:', error?.name || 'Error');
    if (!res.headersSent) {
      res.status(500).json({
        error: { code: 'API_STARTUP_FAILED', message: 'The application API could not start.' },
      });
    } else {
      res.end();
    }
  }
};
