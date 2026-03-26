const db = require('./db');
const machinesService = require('./machinesService');
const { _vendistaApiFetch } = require('./vendista');
const { hashPassword } = require('./memberSecurity');

function toInt(value, fallback = null) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeScopeMemberId(value) {
  const n = toInt(value, 0);
  return n > 0 ? n : 0;
}

async function ensureMemberBelongsToOwner(client, ownerId, scopeMemberId) {
  if (!scopeMemberId) return null;
  const res = await client.query(
    `SELECT member_id, owner_id, login, display_name, is_admin, status
       FROM owner_members
      WHERE owner_id = $1 AND member_id = $2
      LIMIT 1`,
    [ownerId, scopeMemberId]
  );
  if (!res.rowCount) {
    const err = new Error('Пользователь не найден');
    err.statusCode = 404;
    throw err;
  }
  return res.rows[0];
}

function normalizeMachineRow(machine) {
  return {
    machine_id: toInt(machine.id ?? machine.machine_id),
    terminal_id: toInt(machine.terminal_id),
    machine_name: String(machine.name || machine.text || '').trim(),
    machine_address: String(machine.address || '').trim()
  };
}

async function listMembers({ ownerId }) {
  const res = await db.query(
    `SELECT member_id, owner_id, login, display_name, status, is_admin, created_by_user_id, created_at, updated_at, last_login_at
       FROM owner_members
      WHERE owner_id = $1
      ORDER BY is_admin DESC, COALESCE(display_name, login), member_id`,
    [ownerId]
  );
  return res.rows;
}

async function createMember({ ownerId, userId, token, login, password, displayName, isAdmin }) {
  const normalizedLogin = String(login || '').trim().toLowerCase();
  if (!normalizedLogin) {
    const err = new Error('Логин обязателен');
    err.statusCode = 400;
    throw err;
  }
  if (!password || String(password).length < 4) {
    const err = new Error('Пароль должен быть не короче 4 символов');
    err.statusCode = 400;
    throw err;
  }

  const passwordHash = hashPassword(password);
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      `SELECT member_id
         FROM owner_members
        WHERE owner_id = $1 AND LOWER(login) = LOWER($2)
        LIMIT 1`,
      [ownerId, normalizedLogin]
    );
    if (existing.rowCount) {
      const err = new Error('Пользователь с таким логином уже существует');
      err.statusCode = 409;
      throw err;
    }

    const inserted = await client.query(
      `INSERT INTO owner_members (
         owner_id, login, password_hash, display_name, status, is_admin, owner_token_snapshot, created_by_user_id, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, 'active', $5, $6, $7, NOW(), NOW())
       RETURNING member_id, owner_id, login, display_name, status, is_admin, created_by_user_id, created_at, updated_at, last_login_at`,
      [ownerId, normalizedLogin, passwordHash, displayName || null, !!isAdmin, token || null, toInt(userId)]
    );

    await client.query('COMMIT');
    return inserted.rows[0];
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}

async function updateMember({ ownerId, memberId, login, displayName, isAdmin }) {
  const targetMemberId = toInt(memberId);
  if (!targetMemberId) {
    const err = new Error('member_id обязателен');
    err.statusCode = 400;
    throw err;
  }
  const normalizedLogin = String(login || '').trim().toLowerCase();
  if (!normalizedLogin) {
    const err = new Error('Логин обязателен');
    err.statusCode = 400;
    throw err;
  }

  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await ensureMemberBelongsToOwner(client, ownerId, targetMemberId);
    const duplicate = await client.query(
      `SELECT member_id
         FROM owner_members
        WHERE owner_id = $1
          AND LOWER(login) = LOWER($2)
          AND member_id <> $3
        LIMIT 1`,
      [ownerId, normalizedLogin, targetMemberId]
    );
    if (duplicate.rowCount) {
      const err = new Error('Пользователь с таким логином уже существует');
      err.statusCode = 409;
      throw err;
    }

    const result = await client.query(
      `UPDATE owner_members
          SET login = $3,
              display_name = $4,
              is_admin = $5,
              updated_at = NOW()
        WHERE owner_id = $1
          AND member_id = $2
      RETURNING member_id, owner_id, login, display_name, status, is_admin, created_by_user_id, created_at, updated_at, last_login_at`,
      [ownerId, targetMemberId, normalizedLogin, displayName || null, !!isAdmin]
    );
    await client.query('COMMIT');
    return result.rows[0];
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}

async function setMemberPassword({ ownerId, memberId, password }) {
  const targetMemberId = toInt(memberId);
  if (!targetMemberId) {
    const err = new Error('member_id обязателен');
    err.statusCode = 400;
    throw err;
  }
  if (!password || String(password).length < 4) {
    const err = new Error('Пароль должен быть не короче 4 символов');
    err.statusCode = 400;
    throw err;
  }
  const passwordHash = hashPassword(password);
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await ensureMemberBelongsToOwner(client, ownerId, targetMemberId);
    const result = await client.query(
      `UPDATE owner_members
          SET password_hash = $3,
              updated_at = NOW()
        WHERE owner_id = $1
          AND member_id = $2
      RETURNING member_id, owner_id, login, display_name, status, is_admin, created_by_user_id, created_at, updated_at, last_login_at`,
      [ownerId, targetMemberId, passwordHash]
    );
    await client.query(
      `DELETE FROM owner_member_sessions
        WHERE owner_id = $1
          AND member_id = $2`,
      [ownerId, targetMemberId]
    );
    await client.query('COMMIT');
    return result.rows[0];
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}

async function deleteMember({ ownerId, memberId }) {
  const targetMemberId = toInt(memberId);
  if (!targetMemberId) {
    const err = new Error('member_id обязателен');
    err.statusCode = 400;
    throw err;
  }
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const member = await ensureMemberBelongsToOwner(client, ownerId, targetMemberId);
    await client.query(
      `DELETE FROM owner_member_sessions
        WHERE owner_id = $1
          AND member_id = $2`,
      [ownerId, targetMemberId]
    );
    await client.query(
      `DELETE FROM machine_visibility_items
        WHERE owner_id = $1
          AND scope_member_id = $2`,
      [ownerId, targetMemberId]
    );
    await client.query(
      `DELETE FROM machine_visibility_settings
        WHERE owner_id = $1
          AND scope_member_id = $2`,
      [ownerId, targetMemberId]
    );
    await client.query(
      `DELETE FROM owner_members
        WHERE owner_id = $1
          AND member_id = $2`,
      [ownerId, targetMemberId]
    );
    await client.query('COMMIT');
    return { deleted: true, member };
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}

async function fetchVendistaMachines({ ownerId, token }) {
  const result = await _vendistaApiFetch('/machines', 'get', token, null, { ItemsOnPage: 1000 });
  if (!result || !result.success || !Array.isArray(result.items)) {
    const err = new Error((result && result.error) || 'Не удалось загрузить список автоматов из Vendista');
    err.statusCode = 502;
    throw err;
  }
  await machinesService.syncMachines(result.items, ownerId);
  return result.items.map(normalizeMachineRow).filter(row => row.machine_id != null);
}

async function getVisibility({ ownerId, scopeMemberId = 0, fallbackToOwner = false }) {
  const normalizedScopeMemberId = normalizeScopeMemberId(scopeMemberId);
  const client = await db.getPool().connect();
  try {
    await ensureMemberBelongsToOwner(client, ownerId, normalizedScopeMemberId);
    let scopeToUse = normalizedScopeMemberId;
    let settingRes = await client.query(
      `SELECT enabled, updated_at, updated_by_user_id
         FROM machine_visibility_settings
        WHERE owner_id = $1 AND scope_member_id = $2
        LIMIT 1`,
      [ownerId, scopeToUse]
    );

    let itemsRes = await client.query(
      `SELECT machine_id, terminal_id, machine_name, machine_address, display, last_seen_at, updated_at
         FROM machine_visibility_items
        WHERE owner_id = $1 AND scope_member_id = $2
        ORDER BY display DESC, COALESCE(machine_name, ''), machine_id`,
      [ownerId, scopeToUse]
    );

    if (fallbackToOwner && normalizedScopeMemberId > 0 && !settingRes.rowCount && !itemsRes.rowCount) {
      scopeToUse = 0;
      settingRes = await client.query(
        `SELECT enabled, updated_at, updated_by_user_id
           FROM machine_visibility_settings
          WHERE owner_id = $1 AND scope_member_id = 0
          LIMIT 1`,
        [ownerId]
      );
      itemsRes = await client.query(
        `SELECT machine_id, terminal_id, machine_name, machine_address, display, last_seen_at, updated_at
           FROM machine_visibility_items
          WHERE owner_id = $1 AND scope_member_id = 0
          ORDER BY display DESC, COALESCE(machine_name, ''), machine_id`,
        [ownerId]
      );
    }

    return {
      scopeMemberId: normalizedScopeMemberId,
      effectiveScopeMemberId: scopeToUse,
      enabled: settingRes.rowCount ? !!settingRes.rows[0].enabled : false,
      updatedAt: settingRes.rows[0]?.updated_at || null,
      updatedByUserId: settingRes.rows[0]?.updated_by_user_id || null,
      items: itemsRes.rows
    };
  } finally {
    client.release();
  }
}

async function refreshVisibility({ ownerId, scopeMemberId = 0, userId, token }) {
  const normalizedScopeMemberId = normalizeScopeMemberId(scopeMemberId);
  const client = await db.getPool().connect();
  try {
    await ensureMemberBelongsToOwner(client, ownerId, normalizedScopeMemberId);
  } finally {
    client.release();
  }

  const machines = await fetchVendistaMachines({ ownerId, token });
  const dbClient = await db.getPool().connect();
  try {
    await dbClient.query('BEGIN');
    await dbClient.query(
      `INSERT INTO machine_visibility_settings (owner_id, scope_member_id, enabled, updated_by_user_id, updated_at)
       VALUES ($1, $2, FALSE, $3, NOW())
       ON CONFLICT (owner_id, scope_member_id)
       DO UPDATE SET updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = NOW()`,
      [ownerId, normalizedScopeMemberId, toInt(userId)]
    );

    let addedCount = 0;
    let updatedCount = 0;
    for (const machine of machines) {
      const result = await dbClient.query(
        `INSERT INTO machine_visibility_items (
           owner_id, scope_member_id, machine_id, terminal_id, machine_name, machine_address, display, last_seen_at, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, NOW(), NOW(), NOW())
         ON CONFLICT (owner_id, scope_member_id, machine_id)
         DO UPDATE SET
           terminal_id = EXCLUDED.terminal_id,
           machine_name = EXCLUDED.machine_name,
           machine_address = EXCLUDED.machine_address,
           last_seen_at = NOW(),
           updated_at = NOW()
         RETURNING (xmax = 0) AS inserted`,
        [ownerId, normalizedScopeMemberId, machine.machine_id, machine.terminal_id, machine.machine_name, machine.machine_address]
      );
      if (result.rows[0]?.inserted) addedCount += 1;
      else updatedCount += 1;
    }

    await dbClient.query('COMMIT');
    const visibility = await getVisibility({ ownerId, scopeMemberId: normalizedScopeMemberId, fallbackToOwner: false });
    return {
      addedCount,
      updatedCount,
      totalCount: visibility.items.length,
      ...visibility
    };
  } catch (e) {
    try { await dbClient.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    dbClient.release();
  }
}

async function saveVisibility({ ownerId, scopeMemberId = 0, userId, enabled, items }) {
  const normalizedScopeMemberId = normalizeScopeMemberId(scopeMemberId);
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await ensureMemberBelongsToOwner(client, ownerId, normalizedScopeMemberId);

    await client.query(
      `INSERT INTO machine_visibility_settings (owner_id, scope_member_id, enabled, updated_by_user_id, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (owner_id, scope_member_id)
       DO UPDATE SET enabled = EXCLUDED.enabled, updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = NOW()`,
      [ownerId, normalizedScopeMemberId, !!enabled, toInt(userId)]
    );

    if (Array.isArray(items)) {
      for (const item of items) {
        const machineId = toInt(item.machine_id ?? item.machineId);
        if (machineId == null) continue;
        await client.query(
          `INSERT INTO machine_visibility_items (
             owner_id, scope_member_id, machine_id, terminal_id, machine_name, machine_address, display, last_seen_at, created_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW(), NOW())
           ON CONFLICT (owner_id, scope_member_id, machine_id)
           DO UPDATE SET
             terminal_id = COALESCE(EXCLUDED.terminal_id, machine_visibility_items.terminal_id),
             machine_name = COALESCE(EXCLUDED.machine_name, machine_visibility_items.machine_name),
             machine_address = COALESCE(EXCLUDED.machine_address, machine_visibility_items.machine_address),
             display = EXCLUDED.display,
             updated_at = NOW()`,
          [
            ownerId,
            normalizedScopeMemberId,
            machineId,
            toInt(item.terminal_id ?? item.terminalId),
            item.machine_name ?? item.machineName ?? null,
            item.machine_address ?? item.machineAddress ?? null,
            item.display !== false
          ]
        );
      }
    }

    await client.query('COMMIT');
    return getVisibility({ ownerId, scopeMemberId: normalizedScopeMemberId, fallbackToOwner: false });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}

module.exports = {
  normalizeScopeMemberId,
  listMembers,
  createMember,
  updateMember,
  setMemberPassword,
  deleteMember,
  getVisibility,
  refreshVisibility,
  saveVisibility
};
