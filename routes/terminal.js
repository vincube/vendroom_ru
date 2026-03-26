const express = require('express');
const router = express.Router();

const { createTenantAuthMiddleware } = require('../services/tenantContextService');
const terminalService = require('../services/browserTerminalService');

const tenantAuth = createTenantAuthMiddleware();

router.use(tenantAuth);

function handleError(res, error, fallbackMessage) {
  return res.status(error.statusCode || 500).json({
    error: error.message || fallbackMessage,
    code: error.code || 'TERMINAL_ERROR'
  });
}

router.get('/status', async (req, res) => {
  try {
    const ownerId = Number(req.tenant.ownerId);
    const status = terminalService.featureStatusForOwner(ownerId);
    return res.json(status);
  } catch (error) {
    return handleError(res, error, 'Не удалось получить статус терминала');
  }
});

router.post('/start', async (req, res) => {
  try {
    const ownerId = Number(req.tenant.ownerId);
    const appUserId = Number(req.tenant.appUserId);
    const mode = String(req.body?.mode || 'workspace').toLowerCase();
    const cwd = req.body?.cwd ? String(req.body.cwd) : null;
    const cols = req.body?.cols;
    const rows = req.body?.rows;
    const session = terminalService.createSession({ ownerId, appUserId, mode, cwd, cols, rows });
    return res.json(session);
  } catch (error) {
    return handleError(res, error, 'Не удалось запустить терминал');
  }
});

router.get('/read/:sessionId', async (req, res) => {
  try {
    const ownerId = Number(req.tenant.ownerId);
    const appUserId = Number(req.tenant.appUserId);
    const cursor = Number(req.query?.cursor || 0);
    const payload = terminalService.readOutput({
      sessionId: req.params.sessionId,
      ownerId,
      appUserId,
      cursor
    });
    return res.json(payload);
  } catch (error) {
    return handleError(res, error, 'Не удалось прочитать вывод терминала');
  }
});

router.post('/input/:sessionId', async (req, res) => {
  try {
    const ownerId = Number(req.tenant.ownerId);
    const appUserId = Number(req.tenant.appUserId);
    const input = String(req.body?.input || '');
    const state = terminalService.writeInput({
      sessionId: req.params.sessionId,
      ownerId,
      appUserId,
      input
    });
    return res.json(state);
  } catch (error) {
    return handleError(res, error, 'Не удалось отправить команду');
  }
});

router.post('/signal/:sessionId', async (req, res) => {
  try {
    const ownerId = Number(req.tenant.ownerId);
    const appUserId = Number(req.tenant.appUserId);
    const signal = String(req.body?.signal || 'SIGINT');
    const state = terminalService.sendSignal({
      sessionId: req.params.sessionId,
      ownerId,
      appUserId,
      signal
    });
    return res.json(state);
  } catch (error) {
    return handleError(res, error, 'Не удалось отправить сигнал');
  }
});

router.post('/stop/:sessionId', async (req, res) => {
  try {
    const ownerId = Number(req.tenant.ownerId);
    const appUserId = Number(req.tenant.appUserId);
    const state = terminalService.stopSession({
      sessionId: req.params.sessionId,
      ownerId,
      appUserId
    });
    return res.json(state);
  } catch (error) {
    return handleError(res, error, 'Не удалось остановить терминал');
  }
});

module.exports = router;
