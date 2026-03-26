const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function asBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function asInt(value, fallback) {
  const parsed = Number.parseInt(String(value || ''), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseOwnerList(value) {
  if (!value) return [];
  return String(value)
    .split(',')
    .map((item) => Number(String(item).trim()))
    .filter((item) => Number.isFinite(item) && item > 0);
}

const runtime = {
  enabled: asBool(process.env.BROWSER_TERMINAL_ENABLED, false),
  allowedOwners: parseOwnerList(process.env.BROWSER_TERMINAL_ALLOWED_OWNER_IDS || ''),
  defaultCwd: process.env.BROWSER_TERMINAL_DEFAULT_CWD || '/home/ubuntu',
  shellPath: process.env.BROWSER_TERMINAL_SHELL || process.env.SHELL || '/bin/bash',
  usePtyWrapper: asBool(process.env.BROWSER_TERMINAL_USE_SCRIPT_PTY, true),
  maxSessionsPerUser: asInt(process.env.BROWSER_TERMINAL_MAX_SESSIONS_PER_USER, 2),
  idleMs: asInt(process.env.BROWSER_TERMINAL_IDLE_MS, 15 * 60 * 1000),
  maxChunks: asInt(process.env.BROWSER_TERMINAL_MAX_CHUNKS, 3000),
  maxReadChars: asInt(process.env.BROWSER_TERMINAL_MAX_READ_CHARS, 120000),
  defaultCols: asInt(process.env.BROWSER_TERMINAL_DEFAULT_COLS, 120),
  defaultRows: asInt(process.env.BROWSER_TERMINAL_DEFAULT_ROWS, 32)
};

const sessions = new Map();
const GEMINI_HOME_DIR = '/home/ubuntu/.gemini';

function createError(statusCode, message, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function checkFeatureAccess(ownerId) {
  if (!runtime.enabled) {
    throw createError(403, 'Веб-терминал отключен на сервере', 'TERMINAL_DISABLED');
  }
  if (runtime.allowedOwners.length && !runtime.allowedOwners.includes(Number(ownerId))) {
    throw createError(403, 'Для вашего кабинета веб-терминал не разрешен', 'TERMINAL_OWNER_FORBIDDEN');
  }
}

function shellArgsByPath(shellPath) {
  const shell = path.basename(String(shellPath || '')).toLowerCase();
  // Avoid interactive TTY-only mode in browser pipes (prevents "no job control" noise).
  if (shell.includes('bash')) return ['--noprofile', '--norc'];
  if (shell.includes('zsh')) return ['-f'];
  return [];
}

function shellEscape(value) {
  return `'${String(value || '').replace(/'/g, `'\\''`)}'`;
}

function clampTerminalSize(value, fallback, min, max) {
  const parsed = Number.parseInt(String(value || ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function normalizeTerminalSize(size = {}) {
  return {
    cols: clampTerminalSize(size.cols, runtime.defaultCols, 40, 240),
    rows: clampTerminalSize(size.rows, runtime.defaultRows, 12, 80)
  };
}

function resolveTermName(termValue) {
  const term = String(termValue || '').trim().toLowerCase();
  if (!term || term === 'dumb' || term === 'unknown') {
    return 'xterm-256color';
  }
  return termValue;
}

function buildTerminalEnv(baseEnv, size) {
  const env = {
    ...baseEnv,
    TERM: resolveTermName(baseEnv.TERM),
    COLORTERM: baseEnv.COLORTERM || 'truecolor',
    COLUMNS: String(size.cols),
    LINES: String(size.rows),
    HOME: '/home/ubuntu',
    GEMINI_CONFIG_HOME: GEMINI_HOME_DIR,
    PS1: '\\u@\\h:\\w\\$ ',
    GOOGLE_GENAI_USE_VERTEXAI: 'false'
  };

  [
    'GOOGLE_CLOUD_PROJECT',
    'GOOGLE_CLOUD_PROJECT_ID',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'GOOGLE_CLOUD_LOCATION',
    'GOOGLE_API_KEY',
    'GEMINI_API_KEY',
    'VERTEX_API_KEY'
  ].forEach((key) => {
    delete env[key];
  });

  return env;
}

function resolveSpawnTarget(shellPath, shellArgs, size) {
  const scriptPath = '/usr/bin/script';
  const shellBootstrap = [
    `stty cols ${size.cols} rows ${size.rows} 2>/dev/null || true`,
    `export COLUMNS=${size.cols} LINES=${size.rows}`,
    `export PS1='\\u@\\h:\\w\\$ '`,
    `exec ${[shellEscape(shellPath), ...shellArgs.map(shellEscape)].join(' ')}`
  ].join('; ');
  const commandLine = shellBootstrap;

  if (!runtime.usePtyWrapper || !fs.existsSync(scriptPath)) {
    return {
      command: shellPath,
      args: shellArgs,
      env: {
        COLUMNS: String(size.cols),
        LINES: String(size.rows)
      }
    };
  }
  return {
    command: scriptPath,
    args: ['-qfc', commandLine, '/dev/null'],
    env: {
      COLUMNS: String(size.cols),
      LINES: String(size.rows)
    }
  };
}

function resolveCwd({ mode, requestedCwd }) {
  const candidate = mode === 'root' ? '/' : (requestedCwd || runtime.defaultCwd || '/home/ubuntu');
  const resolved = path.resolve(candidate);
  try {
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) return resolved;
  } catch (_) {}
  return '/home/ubuntu';
}

function trimBuffer(session) {
  if (session.chunks.length <= runtime.maxChunks) return;
  const cut = session.chunks.length - runtime.maxChunks;
  session.chunks.splice(0, cut);
}

function pushChunk(session, source, data) {
  const text = String(data || '');
  if (!text) return;
  session.lastActivityAt = Date.now();
  session.cursor += 1;
  session.chunks.push({ cursor: session.cursor, ts: Date.now(), source, text });
  trimBuffer(session);
}

function sessionPublicState(session) {
  return {
    sessionId: session.id,
    ownerId: session.ownerId,
    appUserId: session.appUserId,
    cwd: session.cwd,
    terminalSize: session.terminalSize,
    startedAt: session.startedAt,
    lastActivityAt: session.lastActivityAt,
    closedAt: session.closedAt || null,
    exitCode: session.exitCode,
    running: !session.closedAt
  };
}

function listSessionsByUser({ ownerId, appUserId }) {
  const targetOwner = Number(ownerId);
  const targetUser = Number(appUserId);
  return Array.from(sessions.values()).filter((session) => (
    session.ownerId === targetOwner && session.appUserId === targetUser && !session.closedAt
  ));
}

function createSession({ ownerId, appUserId, mode = 'workspace', cwd = null, cols, rows }) {
  checkFeatureAccess(ownerId);
  const active = listSessionsByUser({ ownerId, appUserId });
  if (active.length >= runtime.maxSessionsPerUser) {
    throw createError(
      429,
      `Превышен лимит активных сессий (${runtime.maxSessionsPerUser}). Закройте одну из сессий.`,
      'TERMINAL_TOO_MANY_SESSIONS'
    );
  }

  const startCwd = resolveCwd({ mode, requestedCwd: cwd });
  const shell = runtime.shellPath;
  const shellArgs = shellArgsByPath(shell);
  const size = normalizeTerminalSize({ cols, rows });
  const spawnTarget = resolveSpawnTarget(shell, shellArgs, size);
  const child = spawn(spawnTarget.command, spawnTarget.args, {
    cwd: startCwd,
    env: {
      ...buildTerminalEnv(process.env, size),
      ...(spawnTarget.env || {})
    },
    stdio: ['pipe', 'pipe', 'pipe']
  });

  const id = crypto.randomUUID();
  const session = {
    id,
    ownerId: Number(ownerId),
    appUserId: Number(appUserId),
    cwd: startCwd,
    terminalSize: size,
    startedAt: Date.now(),
    lastActivityAt: Date.now(),
    closedAt: null,
    exitCode: null,
    cursor: 0,
    chunks: [],
    child
  };

  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');

  child.stdout.on('data', (chunk) => pushChunk(session, 'stdout', chunk));
  child.stderr.on('data', (chunk) => pushChunk(session, 'stderr', chunk));

  child.on('error', (error) => {
    pushChunk(session, 'stderr', `\n[terminal error] ${error.message}\n`);
  });

  child.on('close', (code) => {
    session.exitCode = Number.isFinite(Number(code)) ? Number(code) : null;
    session.closedAt = Date.now();
    pushChunk(session, 'system', `\n[session closed, exit=${session.exitCode ?? 'n/a'}]\n`);
  });

  sessions.set(id, session);
  pushChunk(session, 'system', `[session ${id}] started in ${startCwd}\n`);

  return sessionPublicState(session);
}

function getSessionOrThrow(sessionId) {
  const session = sessions.get(String(sessionId || ''));
  if (!session) {
    throw createError(404, 'Сессия терминала не найдена', 'TERMINAL_SESSION_NOT_FOUND');
  }
  return session;
}

function ensureSessionAccess(session, { ownerId, appUserId }) {
  if (session.ownerId !== Number(ownerId) || session.appUserId !== Number(appUserId)) {
    throw createError(403, 'Доступ к сессии запрещен', 'TERMINAL_SESSION_FORBIDDEN');
  }
}

function readOutput({ sessionId, ownerId, appUserId, cursor = 0 }) {
  const session = getSessionOrThrow(sessionId);
  ensureSessionAccess(session, { ownerId, appUserId });

  const normalizedCursor = Number.isFinite(Number(cursor)) ? Number(cursor) : 0;
  const unread = session.chunks.filter((chunk) => Number(chunk.cursor) > normalizedCursor);
  const textRaw = unread.map((chunk) => chunk.text).join('');
  const maxChars = Math.max(1000, runtime.maxReadChars);
  const text = textRaw.length > maxChars
    ? `...[trimmed ${textRaw.length - maxChars} chars]\n${textRaw.slice(-maxChars)}`
    : textRaw;

  return {
    ...sessionPublicState(session),
    cursor: session.cursor,
    output: text,
    chunks: unread.length
  };
}

function writeInput({ sessionId, ownerId, appUserId, input }) {
  const session = getSessionOrThrow(sessionId);
  ensureSessionAccess(session, { ownerId, appUserId });
  if (session.closedAt) {
    throw createError(409, 'Сессия уже закрыта', 'TERMINAL_SESSION_CLOSED');
  }
  const payload = String(input || '');
  if (!payload) {
    return sessionPublicState(session);
  }
  session.lastActivityAt = Date.now();
  session.child.stdin.write(payload);
  return sessionPublicState(session);
}

function sendSignal({ sessionId, ownerId, appUserId, signal = 'SIGINT' }) {
  const session = getSessionOrThrow(sessionId);
  ensureSessionAccess(session, { ownerId, appUserId });
  if (session.closedAt) return sessionPublicState(session);

  const normalized = String(signal || 'SIGINT').toUpperCase();
  if (normalized === 'CTRL_C' || normalized === 'SIGINT') {
    try {
      session.child.stdin.write('\u0003');
    } catch (_) {
      session.child.kill('SIGINT');
    }
  } else if (normalized === 'SIGTERM') {
    session.child.kill('SIGTERM');
  } else if (normalized === 'SIGKILL') {
    session.child.kill('SIGKILL');
  } else {
    throw createError(400, 'Неподдерживаемый сигнал', 'TERMINAL_SIGNAL_INVALID');
  }
  session.lastActivityAt = Date.now();
  return sessionPublicState(session);
}

function stopSession({ sessionId, ownerId, appUserId }) {
  const session = getSessionOrThrow(sessionId);
  ensureSessionAccess(session, { ownerId, appUserId });
  if (!session.closedAt) {
    session.child.kill('SIGTERM');
    setTimeout(() => {
      if (!session.closedAt) {
        try { session.child.kill('SIGKILL'); } catch (_) {}
      }
    }, 800).unref();
  }
  return sessionPublicState(session);
}

function featureStatusForOwner(ownerId) {
  const owner = Number(ownerId);
  const allowed = runtime.enabled && (!runtime.allowedOwners.length || runtime.allowedOwners.includes(owner));
  return {
    enabled: allowed,
    globalEnabled: runtime.enabled,
    ownerAllowed: !runtime.allowedOwners.length || runtime.allowedOwners.includes(owner),
    maxSessionsPerUser: runtime.maxSessionsPerUser,
    idleMs: runtime.idleMs,
    defaultCwd: runtime.defaultCwd,
    shellPath: runtime.shellPath
  };
}

function cleanupIdleSessions() {
  const now = Date.now();
  for (const session of sessions.values()) {
    if (session.closedAt) {
      if (now - session.closedAt > 60 * 60 * 1000) {
        sessions.delete(session.id);
      }
      continue;
    }
    if (now - session.lastActivityAt > runtime.idleMs) {
      try {
        pushChunk(session, 'system', '\n[session closed by idle timeout]\n');
        session.child.kill('SIGTERM');
      } catch (_) {}
    }
  }
}

setInterval(cleanupIdleSessions, 60 * 1000).unref();

module.exports = {
  checkFeatureAccess,
  createSession,
  readOutput,
  writeInput,
  sendSignal,
  stopSession,
  featureStatusForOwner
};
