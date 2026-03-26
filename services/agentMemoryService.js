const db = require('./db');

async function logMessage({ appUserId, ownerId, channel = 'web', role, content, metadata, externalId }) {
  if (!appUserId) throw new Error('appUserId is required for memory logging');
  const result = await db.query(
    `INSERT INTO agent_conversation_messages (app_user_id, owner_id, channel, role, content, metadata, external_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [appUserId, ownerId || null, channel, role, content, metadata || {}, externalId || null]
  );

  const countRes = await db.query(
    `SELECT COUNT(*) AS cnt
     FROM agent_conversation_messages
     WHERE app_user_id = $1
       AND created_at > COALESCE(
         (SELECT COALESCE(last_window_start, updated_at) FROM agent_memory_summaries WHERE app_user_id = $1),
         '1970-01-01'::timestamptz
       )`,
    [appUserId]
  );
  const messagesSinceSummary = Number(countRes.rows[0]?.cnt || 0);
  return {
    entry: result.rows[0],
    summaryNeeded: messagesSinceSummary >= 30,
    messagesSinceSummary
  };
}

async function saveSummary({ appUserId, ownerId, summary, highlights, lastWindowStart }) {
  if (!appUserId) throw new Error('appUserId is required');
  const res = await db.query(
    `INSERT INTO agent_memory_summaries (app_user_id, owner_id, summary, highlights, last_window_start)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (app_user_id) DO UPDATE SET
       summary = EXCLUDED.summary,
       highlights = EXCLUDED.highlights,
       owner_id = EXCLUDED.owner_id,
       last_window_start = EXCLUDED.last_window_start,
       updated_at = NOW()
     RETURNING *`,
    [appUserId, ownerId || null, summary, highlights || {}, lastWindowStart || null]
  );
  return res.rows[0];
}

async function getContext({ appUserId, limit = 30 }) {
  if (!appUserId) throw new Error('appUserId is required');
  const summaryRes = await db.query(
    `SELECT summary, highlights, updated_at
     FROM agent_memory_summaries
     WHERE app_user_id = $1`,
    [appUserId]
  );
  const messagesRes = await db.query(
    `SELECT role, content, channel, metadata, created_at
     FROM agent_conversation_messages
     WHERE app_user_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [appUserId, limit]
  );
  return {
    summary: summaryRes.rows[0]?.summary || null,
    highlights: summaryRes.rows[0]?.highlights || {},
    updatedAt: summaryRes.rows[0]?.updated_at || null,
    messages: messagesRes.rows.reverse()
  };
}

module.exports = {
  logMessage,
  saveSummary,
  getContext
};
