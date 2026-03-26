const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const runtimeConfig = require('../../../config/agentRuntime');

function stripAnsi(input) {
  return String(input || '').replace(/\u001b\[[0-9;]*m/g, '');
}

function runProcess({ command, args, cwd, timeoutMs, env }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGTERM');
      reject(new Error(`CLI timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function normalizeOutput(stdout, stderr) {
  const cleanStdout = stripAnsi(stdout).trim();
  const cleanStderr = stripAnsi(stderr).trim();
  if (cleanStdout) return cleanStdout;
  if (cleanStderr) return cleanStderr;
  return '';
}

function summarizeErrorText(text) {
  const cleaned = stripAnsi(String(text || ''))
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Unknown CLI error';
  return cleaned.slice(0, 700);
}

function isGeminiPermissionError(text) {
  const source = String(text || '').toLowerCase();
  return (
    source.includes('permission_denied') ||
    source.includes('iam_permission_denied') ||
    source.includes('cloudaicompanion.companions.generatechat') ||
    (source.includes('error') && source.includes('403'))
  );
}

async function runGeminiCli({ prompt, model, cwd, timeoutMs, env }) {
  const args = ['-p', prompt, '--yolo'];
  if (model) args.push('--model', model);

  const result = await runProcess({
    command: 'gemini',
    args,
    cwd,
    timeoutMs,
    env
  });

  if (result.code !== 0) {
    const rawError = normalizeOutput(result.stdout, result.stderr);
    const err = new Error(`gemini exited with code ${result.code}: ${summarizeErrorText(rawError)}`);
    err.code = 'GEMINI_CLI_FAILED';
    err.rawError = rawError;
    throw err;
  }

  return {
    text: normalizeOutput(result.stdout, result.stderr),
    raw: result
  };
}

async function runCodexCli({ prompt, model, cwd, timeoutMs, env }) {
  const outputFile = path.join(os.tmpdir(), `vendroom-codex-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  const args = [
    'exec',
    '--skip-git-repo-check',
    '--sandbox', runtimeConfig.codexSandbox,
    '--output-last-message', outputFile
  ];

  if (model) {
    args.push('--model', model);
  }
  args.push(prompt);

  const result = await runProcess({
    command: 'codex',
    args,
    cwd,
    timeoutMs,
    env
  });

  let outputText = '';
  try {
    outputText = fs.readFileSync(outputFile, 'utf8').trim();
  } catch (_) {
    outputText = '';
  } finally {
    try { fs.unlinkSync(outputFile); } catch (_) {}
  }

  if (result.code !== 0) {
    const details = outputText || normalizeOutput(result.stdout, result.stderr);
    const err = new Error(`codex exited with code ${result.code}: ${summarizeErrorText(details)}`);
    err.code = 'CODEX_CLI_FAILED';
    err.rawError = details;
    throw err;
  }

  return {
    text: outputText || normalizeOutput(result.stdout, result.stderr),
    raw: result
  };
}

async function runCliProvider({ provider, prompt, workspacePath }) {
  const timeoutMs = runtimeConfig.cliTimeoutMs;
  const env = {
    ...process.env,
    CI: '1'
  };

  if (provider === 'codex_cli') {
    return runCodexCli({
      prompt,
      model: runtimeConfig.codexModel,
      cwd: workspacePath,
      timeoutMs,
      env
    });
  }

  // Prevent accidental Vertex/Cloud Code path in long-lived PM2 env.
  const geminiEnv = { ...env };
  delete geminiEnv.GOOGLE_CLOUD_PROJECT;
  delete geminiEnv.GOOGLE_GENAI_USE_VERTEXAI;
  delete geminiEnv.GOOGLE_APPLICATION_CREDENTIALS;
  delete geminiEnv.GOOGLE_CLOUD_LOCATION;
  geminiEnv.GOOGLE_GENAI_USE_VERTEXAI = 'false';

  try {
    return await runGeminiCli({
      prompt,
      model: runtimeConfig.geminiModel,
      cwd: workspacePath,
      timeoutMs,
      env: geminiEnv
    });
  } catch (error) {
    if (provider !== 'gemini_cli') throw error;
    const reason = error.rawError || error.message;
    if (!isGeminiPermissionError(reason)) {
      // For chat runtime resilience we still fallback to Codex on any Gemini CLI failure.
      // This prevents user-facing HTTP 500 during transient Google/Gemini outages.
      console.warn('[AGENT_GEMINI_FALLBACK]', summarizeErrorText(reason));
    }
    return runCodexCli({
      prompt,
      model: runtimeConfig.codexModel,
      cwd: workspacePath,
      timeoutMs,
      env
    });
  }
}

module.exports = {
  runCliProvider
};
