const db = require('./db');

async function upsertUserOnLogin({ email, userId, ownerId, token, name, phone, reqMeta }) {
  if (!email) throw new Error('email is required');
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const now = new Date();
    // Try update by email first
    const upd = await client.query(
      `UPDATE app_users
         SET user_id = COALESCE($2, user_id),
             owner_id = COALESCE($3, owner_id),
             token = COALESCE($4, token),
             name = COALESCE($5, name),
             phone = COALESCE($6, phone),
             last_login_at = $7,
             updated_at = $7
       WHERE email = $1
       RETURNING *`,
      [email, userId || null, ownerId || null, token || null, name || null, phone || null, now]
    );
    if (upd.rowCount > 0) {
      await client.query('COMMIT');
      const row = upd.rows[0];
      return { success: true, user: row, needs_consent: row.save_check !== '1' };
    }
    // Insert new
    const ins = await client.query(
      `INSERT INTO app_users (email, user_id, owner_id, token, name, phone, last_login_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$7)
       ON CONFLICT (email) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         owner_id = EXCLUDED.owner_id,
         token = EXCLUDED.token,
         name = EXCLUDED.name,
         phone = EXCLUDED.phone,
         last_login_at = EXCLUDED.last_login_at,
         updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [email, userId || null, ownerId || null, token || null, name || null, phone || null, now]
    );
    await client.query('COMMIT');
    const row = ins.rows[0];
    return { success: true, user: row, needs_consent: true };
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch(_) {}
    throw e;
  } finally {
    client.release();
  }
}

async function recordConsent({ email, userId, consentIp, userAgent }) {
  if (!email && !userId) throw new Error('email or userId required');
  const now = new Date();
  const res = await db.query(
    `UPDATE app_users SET
        save_check = '1',
        consent_given = TRUE,
        consent_ts = $1,
        consent_ip = COALESCE($2, consent_ip),
        consent_user_agent = COALESCE($3, consent_user_agent),
        updated_at = $1
     WHERE email = $4 OR user_id = $5
     RETURNING *`,
    [now, consentIp || null, userAgent || null, email || null, userId || null]
  );
  return { success: res.rowCount > 0, user: res.rows[0] };
}

async function getUserByEmail(email) {
  const res = await db.query('SELECT * FROM app_users WHERE email=$1', [email]);
  return res.rows[0] || null;
}

async function findAppUser({ appUserId, userId, ownerId, email }) {
  if (appUserId) {
    const res = await db.query('SELECT * FROM app_users WHERE id = $1', [appUserId]);
    return res.rows[0] || null;
  }
  const params = [];
  const clauses = [];
  if (userId) {
    clauses.push('user_id = $' + (clauses.length + 1));
    params.push(userId);
  }
  if (email && !clauses.length) {
    clauses.push('email = $' + (clauses.length + 1));
    params.push(email);
  }
  if (ownerId && !clauses.length) {
    clauses.push('owner_id = $' + (clauses.length + 1));
    params.push(ownerId);
  }
  if (!clauses.length) return null;
  const res = await db.query(
    `SELECT * FROM app_users
     WHERE ${clauses[0]}
     ORDER BY updated_at DESC
     LIMIT 1`,
    params
  );
  return res.rows[0] || null;
}

async function getUserByTelegramId(telegramId) {
  if (!telegramId) return null;
  const res = await db.query('SELECT * FROM app_users WHERE telegram_id = $1', [telegramId]);
  return res.rows[0] || null;
}

async function hasConsent({ email, userId }) {
  if (!email) return false;
  const res = await db.query(
    `SELECT consent_given, save_check FROM app_users WHERE email = $1`,
    [email]
  );
  if (res.rowCount === 0) return false;
  const user = res.rows[0];
  return user.consent_given === true || user.save_check === '1';
}

module.exports = {
  upsertUserOnLogin,
  recordConsent,
  getUserByEmail,
  hasConsent,
  findAppUser,
  getUserByTelegramId
};
