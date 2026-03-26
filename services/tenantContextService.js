const db = require('./db');

function normalizeToken(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length ? trimmed : null;
}

function extractBearerToken(authorizationHeader) {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') return null;
  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  return match ? normalizeToken(match[1]) : null;
}

function extractTokenFromRequest(req) {
  const headerToken = normalizeToken(req.headers['x-api-token'])
    || normalizeToken(req.headers['x-auth-token'])
    || extractBearerToken(req.headers.authorization);

  if (headerToken) return headerToken;

  const bodyToken = req.body && typeof req.body === 'object'
    ? normalizeToken(req.body.token)
    : null;
  if (bodyToken) return bodyToken;

  const queryToken = req.query && typeof req.query === 'object'
    ? normalizeToken(req.query.token)
    : null;
  return queryToken;
}

function buildAuthError(statusCode, message, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

async function resolveTenantContextByToken(token) {
  const normalizedToken = normalizeToken(token);
  if (!normalizedToken) {
    throw buildAuthError(401, 'Token is required', 'TOKEN_REQUIRED');
  }

  const result = await db.query(
    `SELECT id, user_id, owner_id, email, name, token, updated_at
       FROM app_users
      WHERE token = $1
      ORDER BY updated_at DESC NULLS LAST
      LIMIT 1`,
    [normalizedToken]
  );

  const user = result.rows[0];
  if (!user) {
    throw buildAuthError(403, 'Invalid token', 'TOKEN_INVALID');
  }
  if (!user.owner_id) {
    throw buildAuthError(403, 'Owner is not linked to the token', 'OWNER_NOT_LINKED');
  }

  return {
    appUserId: Number(user.id),
    userId: user.user_id ? Number(user.user_id) : null,
    ownerId: Number(user.owner_id),
    email: user.email || null,
    name: user.name || null,
    token: normalizedToken,
    updatedAt: user.updated_at || null
  };
}

async function resolveTenantContextFromRequest(req) {
  const token = extractTokenFromRequest(req);
  return resolveTenantContextByToken(token);
}

function createTenantAuthMiddleware({ allowBodyOwnerId = false } = {}) {
  return async function tenantAuthMiddleware(req, res, next) {
    try {
      const tenant = await resolveTenantContextFromRequest(req);
      req.tenant = tenant;

      const bodyOwnerId = req.body && typeof req.body === 'object' ? Number(req.body.ownerId) : null;
      if (!allowBodyOwnerId && Number.isFinite(bodyOwnerId) && bodyOwnerId !== tenant.ownerId) {
        req.securityAudit = {
          type: 'owner_mismatch',
          tokenOwnerId: tenant.ownerId,
          bodyOwnerId,
          appUserId: tenant.appUserId
        };
      }

      return next();
    } catch (error) {
      const status = error.statusCode || 500;
      return res.status(status).json({
        error: error.message || 'Unauthorized',
        code: error.code || 'TENANT_AUTH_FAILED'
      });
    }
  };
}

module.exports = {
  normalizeToken,
  extractTokenFromRequest,
  resolveTenantContextByToken,
  resolveTenantContextFromRequest,
  createTenantAuthMiddleware
};
