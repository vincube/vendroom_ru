const db = require('./db');

async function resolveOwnerId({ token }) {
  const trimmedToken = typeof token === 'string' ? token.trim() : '';

  if (!trimmedToken) {
    const err = new Error('Token is required');
    err.statusCode = 401;
    throw err;
  }

  const res = await db.query(
    `SELECT owner_id
       FROM app_users
      WHERE token = $1
        AND owner_id IS NOT NULL
      ORDER BY updated_at DESC
      LIMIT 1`,
    [trimmedToken]
  );

  if (!res.rowCount || !res.rows[0].owner_id) {
    const err = new Error('Invalid token');
    err.statusCode = 403;
    throw err;
  }

  return Number(res.rows[0].owner_id);
}

module.exports = { resolveOwnerId };