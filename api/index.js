import serverHandler from '../server/api/index.js';

function safeDiagnostic(value) {
  return String(value || '')
    .replace(/(postgres(?:ql)?:\/\/)[^@\s]+@/gi, '$1[redacted]@')
    .replace(/(password\s*[=:]\s*)[^\s,;]+/gi, '$1[redacted]');
}

export default async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', 'https://vercel.invalid');
    const originalApiPath = url.searchParams.get('__api_path');
    if (originalApiPath !== null) {
      url.searchParams.delete('__api_path');
      const query = url.searchParams.toString();
      const route = `/api/${originalApiPath.replace(/^\/+/, '')}`;
      req.url = `${route}${query ? `?${query}` : ''}`;
    }

    return await serverHandler(req, res);
  } catch (error) {
    console.error('API handler failed:', {
      name: error?.name || 'Error',
      code: error?.code || null,
      message: safeDiagnostic(error?.message),
      stack: safeDiagnostic(error?.stack),
    });
    if (!res.headersSent) {
      const message = String(error?.message || '');
      const isAdminConfigError =
        message.startsWith('Set both ADMIN_USERNAME') ||
        message.startsWith('ADMIN_USERNAME must');
      const errorCode = String(error?.code || '');
      const databaseUnavailable =
        errorCode.startsWith('08') ||
        ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', '57P01', '57P03'].includes(errorCode);
      const status = isAdminConfigError || databaseUnavailable ? 503 : 500;
      res.status(status).json({
        error: {
          code: isAdminConfigError
            ? 'ADMIN_CREDENTIALS_CONFIGURATION'
            : databaseUnavailable
              ? 'DATABASE_UNAVAILABLE'
              : 'API_STARTUP_FAILED',
          message: isAdminConfigError
            ? message
            : databaseUnavailable
              ? 'The database is unavailable. Check the production database connection settings.'
              : 'The application API could not start.',
        },
      });
    } else {
      res.end();
    }
  }
};
