const express = require('express');
const http = require('http');
const https = require('https');
const { URL } = require('url');
const runtimeConfig = require('../config/agentRuntime');
const { resolveTenantContextFromRequest } = require('../services/tenantContextService');
const { runAgentChat } = require('../services/ai/agentOrchestrator');
const agentProfileService = require('../services/agentProfileService');

const router = express.Router();

const allowOrigins = new Set([
  'https://vendroom.ru',
  'https://www.vendroom.ru'
]);

function setCors(res, origin) {
  if (origin && allowOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
}

function createProxyTarget(urlValue) {
  if (!urlValue) return null;
  try {
    return new URL(urlValue);
  } catch (_) {
    return null;
  }
}

function isBufferValue(value) {
  return Boolean(globalThis.Buffer && globalThis.Buffer.isBuffer && globalThis.Buffer.isBuffer(value));
}

function proxyToN8n(req, res, target, origin) {
  if (!target) {
    return res.status(502).json({ error: 'Fallback webhook URL is not configured' });
  }

  const transport = target.protocol === 'http:' ? http : https;
  const headers = { ...req.headers, host: target.host };
  const hasParsedJsonBody = req.body && typeof req.body === 'object' && !isBufferValue(req.body);
  let serializedBody = null;
  if (hasParsedJsonBody) {
    serializedBody = JSON.stringify(req.body);
    headers['content-type'] = 'application/json';
    headers['content-length'] = globalThis.Buffer.byteLength(serializedBody);
  }

  const proxyReq = transport.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      path: target.pathname + target.search,
      method: req.method,
      headers
    },
    (proxyRes) => {
      res.statusCode = proxyRes.statusCode || 200;
      for (const [key, value] of Object.entries(proxyRes.headers || {})) {
        if (typeof value !== 'undefined') res.setHeader(key, value);
      }
      setCors(res, origin);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (error) => {
    res.status(502).json({ error: 'Proxy error', detail: error.message });
  });

  if (serializedBody !== null) {
    proxyReq.end(serializedBody);
  } else {
    req.pipe(proxyReq);
  }
}

function normalizePayload(req) {
  if (req.body && typeof req.body === 'object' && !isBufferValue(req.body)) {
    return req.body;
  }
  return {};
}

function extractChatInput(payload = {}) {
  return String(payload.chatInput || payload.text || payload.prompt || '').trim();
}

function shouldUseLocalDataAgent(payload = {}) {
  const text = extractChatInput(payload).toLowerCase();
  if (!text) return false;

  // Явные короткие year-only / period follow-up формулировки должны идти в local orchestrator.
  if (/^\s*\d{4}\s*г?\.?\s*$/.test(text)) return true;
  if (/(?:^|\s)\d{4}\s*г?\.?\s*это\s+период/.test(text)) return true;

  // Явные дата/аналитика/БД-интенты: должны идти в local orchestrator (owner/token scoped tools).
  return /(реализац|продаж|выручк|прибыл|убыт|маржин|pnl|profit|sales|расход|expenses|инкасс|incass|склад|остатк|inventory|товар|номенклатур|автомат|адрес|адресам|по\s+всем\s+адресам|все\s+адреса|терминал.*(статус|онлайн|оффлайн)|статус.*автомат|аномал|ошибк|возврат|refund|налич|безнал|нал\s*и\s*безнал|оплат|покажи\s+оф+лайн|покажи\s+онлайн|оф+лайн\s+список|онлайн\s+список|сегодня|вчера|вчераш|позавч|за\s+вчера|за\s+сегодня|за\s+недел|за\s+месяц|за\s+\d{4}|за\s+весь\s+\d{2,4}\s*г?\.?|весь\s+год|весь\s+\d{4}\s*г?\.?|год\s*20\d{2}|20\d{2}\s*г\.?|феврал|январ|март|апрел|май|июн|июл|август|сентябр|октябр|ноябр|декабр|полный\s+список|по\s+всем\s+позициям|все\s+позиции|подробно|подробнее|какие\s+позиции|на\s+каких\s+адресах|дай\s+подроб)/i.test(text);
}

async function postJsonWithTimeout(url, payload, { timeoutMs = 120000, headers = {} } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 120000));
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...headers
      },
      body: JSON.stringify(payload || {}),
      signal: controller.signal
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      data = { raw: text };
    }
    return { status: response.status, ok: response.ok, data };
  } catch (error) {
    if (error && error.name === 'AbortError') {
      const timeoutErr = new Error('Bridge timeout');
      timeoutErr.statusCode = 504;
      throw timeoutErr;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function callBridge3015({ tenant, payload }) {
  const profileState = await agentProfileService.getProfileByOwnerId(Number(tenant.ownerId));
  const profile = profileState?.profile || {};
  if (profile.enabled === false) {
    return {
      output: 'Агент временно отключен в настройках личного кабинета.',
      meta: {
        bridgeProfile: {
          enabled: false,
          profileSource: profileState?.source || 'default'
        }
      }
    };
  }
  const bridgePayload = {
    chatInput: payload.chatInput || payload.text || payload.prompt || '',
    ownerId: tenant.ownerId,
    userId: tenant.appUserId,
    sessionId: payload.sessionId || payload.chatSessionId || payload.chat_id,
    context: payload.context || '',
    tool: payload.tool || profile.tool || runtimeConfig.bridge3015Tool || undefined,
    model: payload.model || profile.model || runtimeConfig.bridge3015Model || undefined,
    agent_preset_id: payload.agent_preset_id || payload.agentPresetId || profile.agentPresetId || undefined,
    cli_profile_id: payload.cli_profile_id || payload.cliProfileId || profile.cliProfileId || undefined,
    orchestrator_mode:
      payload.orchestrator_mode || payload.orchestratorMode || profile.orchestratorMode || undefined,
    verify_on_complex:
      Object.prototype.hasOwnProperty.call(payload, 'verify_on_complex')
        ? Boolean(payload.verify_on_complex)
        : Boolean(profile.verifyOnComplex),
    strict_grounding:
      Object.prototype.hasOwnProperty.call(payload, 'strict_grounding')
        ? Boolean(payload.strict_grounding)
        : Boolean(profile.strictGrounding),
    allow_tool_fallback:
      Object.prototype.hasOwnProperty.call(payload, 'allow_tool_fallback')
        ? Boolean(payload.allow_tool_fallback)
        : Boolean(profile.fallbackToCodex),
    fallback_tool: 'codex',
    fallback_model:
      payload.fallback_model || payload.fallbackModel || profile.fallbackCodexModel || undefined
  };

  const headers = {};
  if (runtimeConfig.bridge3015Secret) {
    headers['x-vendroom-bridge-secret'] = runtimeConfig.bridge3015Secret;
  }

  const result = await postJsonWithTimeout(runtimeConfig.bridge3015Url, bridgePayload, {
    timeoutMs: runtimeConfig.bridge3015TimeoutMs,
    headers
  });

  if (!result.ok) {
    const message = result?.data?.error || `Bridge HTTP ${result.status}`;
    const error = new Error(message);
    error.statusCode = result.status || 502;
    error.bridgeResponse = result.data;
    throw error;
  }
  const merged = result.data && typeof result.data === 'object' ? { ...result.data } : { output: '' };
  const meta = merged.meta && typeof merged.meta === 'object' ? { ...merged.meta } : {};
  meta.bridgeProfile = {
    enabled: profile.enabled !== false,
    tool: bridgePayload.tool || null,
    model: bridgePayload.model || null,
    orchestratorMode: bridgePayload.orchestrator_mode || null,
    strictGrounding: bridgePayload.strict_grounding === true,
    verifyOnComplex: bridgePayload.verify_on_complex !== false,
    fallbackToCodex: bridgePayload.allow_tool_fallback === true,
    profileSource: profileState?.source || 'default'
  };
  merged.meta = meta;
  return merged;
}

router.options('/webhook', (req, res) => {
  const origin = req.headers.origin;
  setCors(res, origin);
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || 'content-type');
  res.setHeader('Access-Control-Allow-Methods', req.headers['access-control-request-method'] || 'POST');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  return res.sendStatus(204);
});

router.post('/webhook', async (req, res) => {
  const origin = req.headers.origin;
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  const n8nTarget = createProxyTarget(runtimeConfig.n8nWebhookUrl);

  try {
    if (runtimeConfig.mode === 'proxy_n8n') {
      return proxyToN8n(req, res, n8nTarget, origin);
    }

    if (contentType.includes('multipart/form-data')) {
      if (runtimeConfig.allowMultipartProxy && runtimeConfig.fallbackToN8n) {
        return proxyToN8n(req, res, n8nTarget, origin);
      }
      setCors(res, origin);
      return res.status(415).json({
        error: 'Multipart is not enabled in local runtime. Use JSON payload or enable fallback proxy.'
      });
    }

    const payload = normalizePayload(req);
    const tenant = await resolveTenantContextFromRequest(req);

    if (Number.isFinite(Number(payload.ownerId)) && Number(payload.ownerId) !== tenant.ownerId) {
      console.warn('[SECURITY_AUDIT]', JSON.stringify({
        event: 'owner_mismatch',
        path: req.originalUrl,
        appUserId: tenant.appUserId,
        tokenOwnerId: tenant.ownerId,
        bodyOwnerId: Number(payload.ownerId),
        ip: req.ip
      }));
    }

    let result;
    if (runtimeConfig.mode === 'bridge_3015') {
      if (shouldUseLocalDataAgent(payload)) {
        result = await runAgentChat({ tenant, payload });
        const meta = result.meta && typeof result.meta === 'object' ? { ...result.meta } : {};
        meta.runtimePath = 'local_data_orchestrator';
        result.meta = meta;
      } else {
        try {
          result = await callBridge3015({ tenant, payload });
        } catch (bridgeError) {
          // Safety fallback: if bridge is unstable, don't surface 400/5xx to user.
          // Re-run request in local owner-scoped orchestrator.
          if ((bridgeError.statusCode || 500) >= 400) {
            result = await runAgentChat({ tenant, payload });
            const meta = result.meta && typeof result.meta === 'object' ? { ...result.meta } : {};
            meta.runtimePath = 'local_bridge_fallback';
            meta.bridgeError = bridgeError.message || 'bridge_failed';
            result.meta = meta;
          } else {
            throw bridgeError;
          }
        }
      }
    } else {
      result = await runAgentChat({ tenant, payload });
    }
    setCors(res, origin);
    return res.json({
      output: result.output,
      meta: result.meta
    });
  } catch (error) {
    const status = error.statusCode || 500;
    const bridgeError = runtimeConfig.mode === 'bridge_3015' && Boolean(error.bridgeResponse);
    if (runtimeConfig.fallbackToN8n && n8nTarget && (status >= 500 || bridgeError)) {
      return proxyToN8n(req, res, n8nTarget, origin);
    }
    setCors(res, origin);
    return res.status(status).json({
      error: error.message || 'Aichat runtime failed'
    });
  }
});

module.exports = router;
