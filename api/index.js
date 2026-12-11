import serverHandler from '../server/api/index.js';

export default async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', 'https://vercel.invalid');
    const originalApiPath = url.searchParams.get('__api_path');
    if (originalApiPath !== null) {
      url.searchParams.delete('__api_path');
      const query = url.searchParams.toString();
      const route = originalApiPath === '__root__'
        ? '/'
        : `/api/${originalApiPath.replace(/^\/+/, '')}`;
      req.url = `${route}${query ? `?${query}` : ''}`;
    }

    return await serverHandler(req, res);
  } catch (error) {
    console.error('API handler failed:', error?.name || 'Error');
    if (!res.headersSent) {
      const message = String(error?.message || '');
      const isAdminConfigError =
        message.startsWith('Set both ADMIN_USERNAME') ||
        message.startsWith('ADMIN_USERNAME must');
      res.status(isAdminConfigError ? 503 : 500).json({
        error: {
          code: isAdminConfigError ? 'ADMIN_CREDENTIALS_CONFIGURATION' : 'API_STARTUP_FAILED',
          message: isAdminConfigError ? message : 'The application API could not start.',
        },
      });
    } else {
      res.end();
    }
  }
};
