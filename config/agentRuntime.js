function asBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function asInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const runtimeConfig = {
  mode: process.env.AGENT_RUNTIME_MODE || 'proxy_n8n',
  provider: process.env.AGENT_PROVIDER || 'gemini_cli',
  cliTimeoutMs: asInt(process.env.AGENT_CLI_TIMEOUT_MS, 45000),
  maxInputChars: asInt(process.env.AGENT_MAX_INPUT_CHARS, 12000),
  fallbackToN8n: asBoolean(process.env.AGENT_FALLBACK_N8N, true),
  allowMultipartProxy: asBoolean(process.env.AGENT_ALLOW_MULTIPART_PROXY, true),
  workspaceRoot: process.env.AGENT_WORKSPACE_ROOT || null,
  n8nWebhookUrl: process.env.AICHAT_WEBHOOK_URL || 'https://n8n.vendroom.ru/webhook/vendroom-aichat',
  bridge3015Url: process.env.AGENT_BRIDGE_3015_URL || 'http://127.0.0.1:3015/api/cabinet-agent/webhook',
  bridge3015TimeoutMs: asInt(process.env.AGENT_BRIDGE_3015_TIMEOUT_MS, 120000),
  bridge3015Secret: process.env.AGENT_BRIDGE_3015_SECRET || process.env.AGENT_BRIDGE_SECRET || '',
  bridge3015Tool: process.env.AGENT_BRIDGE_3015_TOOL || '',
  bridge3015Model: process.env.AGENT_BRIDGE_3015_MODEL || '',
  openMode: asBoolean(process.env.AGENT_OPEN_MODE, false),
  geminiModel: process.env.AGENT_GEMINI_MODEL || 'gemini-2.5-flash',
  codexModel: process.env.AGENT_CODEX_MODEL || 'gpt-5-codex',
  codexSandbox: process.env.AGENT_CODEX_SANDBOX || 'workspace-write'
};

module.exports = runtimeConfig;
