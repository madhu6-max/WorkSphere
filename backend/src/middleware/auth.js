const {
  createSupabaseUserClient,
  getSupabaseAdminClient,
  getSupabaseAnonClient,
} = require('../config/supabase');

function extractBearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Validates Supabase access tokens against Supabase Auth.
 * Never trusts user IDs or role claims supplied by browser payloads.
 */
async function requireAuth(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Missing bearer access token.' });
    const anonClient = getSupabaseAnonClient();
    if (!anonClient) {
      return res.status(503).json({
        success: false,
        code: 'AUTH_BACKEND_NOT_CONFIGURED',
        message: 'Supabase authentication environment is not configured on the server.',
      });
    }

    const { data, error } = await anonClient.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'Invalid or expired authentication token.',
      });
    }

    if (data.user.banned_until) {
      const bannedUntilMs = new Date(data.user.banned_until).getTime();
      if (Number.isFinite(bannedUntilMs) && bannedUntilMs > Date.now()) {
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_SUSPENDED',
          message: 'This account is currently suspended.',
        });
      }
    }

    req.user = data.user;
    req.accessToken = token;
    return next();
  } catch {
    return res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Authentication verification failed.',
    });
  }
}

/**
 * Verifies the authenticated Supabase user holds the ADMIN role in public.user_roles.
 * Queries the database directly rather than trusting client-supplied claims.
 */
async function requireAdmin(req, res, next) {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Authentication required.',
      });
    }

    const client =
      getSupabaseAdminClient() || createSupabaseUserClient(req.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        code: 'AUTH_BACKEND_NOT_CONFIGURED',
        message: 'Database client unavailable for role check.',
      });
    }

    const { data, error } = await client
      .from('user_roles')
      .select('role')
      .eq('user_id', req.user.id)
      .eq('role', 'ADMIN')
      .maybeSingle();

    if (error) {
      return res.status(500).json({
        success: false,
        code: 'ROLE_CHECK_FAILED',
        message: 'Unable to verify administrative privileges.',
      });
    }

    if (!data) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'ADMIN role is required for this endpoint.',
      });
    }

    req.isAdmin = true;
    return next();
  } catch {
    return res.status(500).json({
      success: false,
      code: 'ROLE_CHECK_FAILED',
      message: 'Unable to verify administrative privileges.',
    });
  }
}

module.exports = {
  requireAuth,
  requireAdmin,
};
