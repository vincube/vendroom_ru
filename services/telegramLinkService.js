const crypto = require('crypto');
const db = require('./db');
const userRepo = require('./userRepo');

function generateLinkCode() {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

async function findAppUser({ userId, ownerId, email }) {
  return userRepo.findAppUser({ userId, ownerId, email });
}

async function createLinkRequest({ appUserId, ownerId }) {
  if (!appUserId) throw new Error('appUserId is required');
  const code = generateLinkCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await db.query('DELETE FROM telegram_link_requests WHERE app_user_id = $1 AND confirmed_at IS NULL', [appUserId]);
  const res = await db.query(
    `INSERT INTO telegram_link_requests (app_user_id, owner_id, link_code, expires_at)
     VALUES ($1, $2, $3, $4)
     RETURNING id, link_code, expires_at, created_at`,
    [appUserId, ownerId || null, code, expiresAt]
  );
  return res.rows[0];
}

async function getLinkStatus(appUserId) {
  const user = await db.query('SELECT telegram_id, telegram_linked_at FROM app_users WHERE id = $1', [appUserId]);
  const pending = await db.query(
    `SELECT link_code, expires_at, created_at
     FROM telegram_link_requests
     WHERE app_user_id = $1 AND confirmed_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [appUserId]
  );
  return {
    telegramId: user.rows[0]?.telegram_id || null,
    telegramLinkedAt: user.rows[0]?.telegram_linked_at || null,
    pendingCode: pending.rows[0]?.link_code || null,
    pendingExpiresAt: pending.rows[0]?.expires_at || null
  };
}

async function unlinkTelegram(appUserId) {
  await db.query(
    `UPDATE app_users
     SET telegram_id = NULL,
         telegram_linked_at = NULL,
         updated_at = NOW()
     WHERE id = $1`,
    [appUserId]
  );
}

async function confirmLink({ code, telegramId, telegramUsername, telegramFirstName }) {
  const now = new Date();
  const reqRes = await db.query(
    `SELECT *
     FROM telegram_link_requests
     WHERE UPPER(link_code) = UPPER($1)
     ORDER BY created_at DESC
     LIMIT 1`,
    [code]
  );
  if (reqRes.rowCount === 0) {
    throw new Error('link_code_not_found');
  }
  const request = reqRes.rows[0];
  if (request.confirmed_at) throw new Error('link_code_already_used');
  if (request.expires_at && now > request.expires_at) throw new Error('link_code_expired');

  if (!telegramId) throw new Error('telegram_id_required');

  await db.query('BEGIN');
  try {
    await db.query('UPDATE app_users SET telegram_id = NULL WHERE telegram_id = $1', [telegramId]);
    const updated = await db.query(
      `UPDATE app_users
       SET telegram_id = $1,
           telegram_linked_at = $2,
           updated_at = $2
       WHERE id = $3
       RETURNING *`,
      [telegramId, now, request.app_user_id]
    );

    await db.query(
      `UPDATE telegram_link_requests
       SET confirmed_at = $1,
           telegram_id = $2,
           telegram_username = $3,
           telegram_first_name = $4
       WHERE id = $5`,
      [now, telegramId, telegramUsername || null, telegramFirstName || null, request.id]
    );
    await db.query('COMMIT');
    return updated.rows[0];
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  }
}

async function resolveByTelegramId(telegramId) {
  if (!telegramId) return null;
  const res = await db.query('SELECT * FROM app_users WHERE telegram_id = $1', [telegramId]);
  return res.rows[0] || null;
}

module.exports = {
  findAppUser,
  createLinkRequest,
  getLinkStatus,
  unlinkTelegram,
  confirmLink,
  resolveByTelegramId
};
