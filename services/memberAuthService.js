const crypto = require('crypto');
const db = require('./db');
const { verifyPassword } = require('./memberSecurity');

const SESSION_TTL_DAYS = 30;

function randomToken() {
  return crypto.randomBytes(32).toString('hex');
}

async function findLatestOwnerAuth(client, ownerId) {
  const res = await client.query(
    `SELECT user_id, owner_id, token, email, name
       FROM app_users
      WHERE owner_id = $1
        AND token IS NOT NULL
      ORDER BY updated_at DESC NULLS LAST, id DESC
      LIMIT 1`,
    [ownerId]
  );
  return res.rows[0] || null;
}

async function loginMember({ login, password }) {
  const normalizedLogin = String(login || '').trim().toLowerCase();
  if (!normalizedLogin || !password) {
    const err = new Error('Логин и пароль обязательны');
    err.statusCode = 400;
    throw err;
  }

  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const memberRes = await client.query(
      `SELECT member_id, owner_id, login, password_hash, display_name, status, is_admin
         FROM owner_members
        WHERE LOWER(login) = LOWER($1)
        LIMIT 1`,
      [normalizedLogin]
    );
    if (!memberRes.rowCount) {
      const err = new Error('Неверный логин или пароль');
      err.statusCode = 401;
      throw err;
    }

    const member = memberRes.rows[0];
    if (member.status !== 'active') {
      const err = new Error('Пользователь отключён');
      err.statusCode = 403;
      throw err;
    }
    if (!verifyPassword(password, member.password_hash)) {
      const err = new Error('Неверный логин или пароль');
      err.statusCode = 401;
      throw err;
    }

    const ownerAuth = await findLatestOwnerAuth(client, member.owner_id);
    if (!ownerAuth || !ownerAuth.token) {
      const err = new Error('Для owner не найден действующий токен Vendista');
      err.statusCode = 409;
      throw err;
    }

    const sessionToken = randomToken();
    await client.query(
      `INSERT INTO owner_member_sessions (session_token, owner_id, member_id, owner_user_id, created_at, last_seen_at, expires_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW(), NOW() + ($5 || ' days')::interval)`,
      [sessionToken, member.owner_id, member.member_id, ownerAuth.user_id || null, String(SESSION_TTL_DAYS)]
    );

    await client.query(
      `UPDATE owner_members
          SET last_login_at = NOW(), updated_at = NOW(), owner_token_snapshot = $2
        WHERE member_id = $1`,
      [member.member_id, ownerAuth.token]
    );

    await client.query('COMMIT');
    return {
      sessionToken,
      ownerId: member.owner_id,
      ownerUserId: ownerAuth.user_id || null,
      token: ownerAuth.token,
      member: {
        member_id: Number(member.member_id),
        login: member.login,
        display_name: member.display_name,
        is_admin: !!member.is_admin
      }
    };
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}

async function resolveMemberSession({ sessionToken, ownerId = null }) {
  const token = String(sessionToken || '').trim();
  if (!token) return null;
  const params = [token];
  let whereExtra = '';
  if (ownerId != null) {
    params.push(ownerId);
    whereExtra = ` AND s.owner_id = $${params.length}`;
  }
  const res = await db.query(
    `SELECT s.session_token, s.owner_id, s.member_id, s.owner_user_id, s.expires_at,
            m.login, m.display_name, m.is_admin, m.status
       FROM owner_member_sessions s
       JOIN owner_members m
         ON m.member_id = s.member_id
        AND m.owner_id = s.owner_id
      WHERE s.session_token = $1
        AND s.expires_at > NOW()
        ${whereExtra}
      ORDER BY s.id DESC
      LIMIT 1`,
    params
  );
  if (!res.rowCount) return null;
  const row = res.rows[0];
  if (row.status !== 'active') return null;
  try {
    await db.query(`UPDATE owner_member_sessions SET last_seen_at = NOW() WHERE session_token = $1`, [token]);
  } catch (_) {}
  return {
    sessionToken: row.session_token,
    ownerId: Number(row.owner_id),
    memberId: Number(row.member_id),
    ownerUserId: row.owner_user_id != null ? Number(row.owner_user_id) : null,
    login: row.login,
    displayName: row.display_name,
    isAdmin: !!row.is_admin,
    expiresAt: row.expires_at
  };
}

async function logoutMember({ sessionToken }) {
  const token = String(sessionToken || '').trim();
  if (!token) return { success: true };
  await db.query(`DELETE FROM owner_member_sessions WHERE session_token = $1`, [token]);
  return { success: true };
}

module.exports = {
  loginMember,
  resolveMemberSession,
  logoutMember
};
