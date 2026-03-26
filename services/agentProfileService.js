const db = require('./db');

const TABLE = 'agent_owner_profiles';

const DEFAULT_PROFILE = Object.freeze({
  enabled: true,
  tool: 'gemini',
  model: 'auto',
  agentPresetId: '',
  cliProfileId: '',
  orchestratorMode: 'balanced',
  verifyOnComplex: true,
  strictGrounding: true,
  fallbackToCodex: false,
  fallbackCodexModel: 'gpt-5.2-codex'
});

let ensurePromise = null;

async function ensureTable() {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS ${TABLE} (
        owner_id BIGINT PRIMARY KEY,
        profile JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_by_app_user_id BIGINT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
  })().catch((err) => {
    ensurePromise = null;
    throw err;
  });
  return ensurePromise;
}

function normalizeMode(raw) {
  const mode = String(raw || '').trim().toLowerCase();
  if (mode === 'quick' || mode === 'deep') return mode;
  return 'balanced';
}

function asBool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const norm = String(value).trim().toLowerCase();
  if (norm === 'true' || norm === '1' || norm === 'yes' || norm === 'on') return true;
  if (norm === 'false' || norm === '0' || norm === 'no' || norm === 'off') return false;
  return fallback;
}

function normalizeProfile(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const toolRaw = String(src.tool || DEFAULT_PROFILE.tool).trim().toLowerCase();
  const tool = toolRaw === 'codex' ? 'codex' : 'gemini';

  return {
    enabled: asBool(src.enabled, DEFAULT_PROFILE.enabled),
    tool,
    model: String(src.model || DEFAULT_PROFILE.model).trim() || DEFAULT_PROFILE.model,
    agentPresetId: String(src.agentPresetId || src.agent_preset_id || '').trim(),
    cliProfileId: String(src.cliProfileId || src.cli_profile_id || '').trim(),
    orchestratorMode: normalizeMode(src.orchestratorMode || src.orchestrator_mode || DEFAULT_PROFILE.orchestratorMode),
    verifyOnComplex: asBool(src.verifyOnComplex ?? src.verify_on_complex, DEFAULT_PROFILE.verifyOnComplex),
    strictGrounding: asBool(src.strictGrounding ?? src.strict_grounding, DEFAULT_PROFILE.strictGrounding),
    fallbackToCodex: asBool(src.fallbackToCodex ?? src.fallback_to_codex, DEFAULT_PROFILE.fallbackToCodex),
    fallbackCodexModel:
      String(src.fallbackCodexModel || src.fallback_codex_model || DEFAULT_PROFILE.fallbackCodexModel).trim() ||
      DEFAULT_PROFILE.fallbackCodexModel
  };
}

function mergeProfile(rawProfile) {
  return normalizeProfile({ ...DEFAULT_PROFILE, ...(rawProfile || {}) });
}

async function getProfileByOwnerId(ownerId) {
  if (!Number.isInteger(ownerId) || ownerId <= 0) {
    throw new Error('Некорректный ownerId');
  }
  await ensureTable();
  const result = await db.query(`SELECT owner_id, profile, updated_by_app_user_id, updated_at FROM ${TABLE} WHERE owner_id = $1 LIMIT 1`, [ownerId]);
  if (!result.rowCount) {
    return {
      ownerId,
      profile: { ...DEFAULT_PROFILE },
      source: 'default',
      updatedByAppUserId: null,
      updatedAt: null
    };
  }
  const row = result.rows[0];
  return {
    ownerId: Number(row.owner_id),
    profile: mergeProfile(row.profile),
    source: 'db',
    updatedByAppUserId: row.updated_by_app_user_id ? Number(row.updated_by_app_user_id) : null,
    updatedAt: row.updated_at || null
  };
}

async function saveProfileByOwnerId({ ownerId, appUserId, profilePatch }) {
  if (!Number.isInteger(ownerId) || ownerId <= 0) {
    throw new Error('Некорректный ownerId');
  }
  await ensureTable();
  const current = await getProfileByOwnerId(ownerId);
  const nextProfile = normalizeProfile({ ...(current.profile || {}), ...(profilePatch || {}) });
  await db.query(
    `
      INSERT INTO ${TABLE} (owner_id, profile, updated_by_app_user_id)
      VALUES ($1, $2::jsonb, $3)
      ON CONFLICT (owner_id)
      DO UPDATE SET
        profile = EXCLUDED.profile,
        updated_by_app_user_id = EXCLUDED.updated_by_app_user_id,
        updated_at = now()
    `,
    [ownerId, JSON.stringify(nextProfile), appUserId || null]
  );
  return getProfileByOwnerId(ownerId);
}

module.exports = {
  DEFAULT_PROFILE,
  ensureTable,
  normalizeProfile,
  getProfileByOwnerId,
  saveProfileByOwnerId
};
