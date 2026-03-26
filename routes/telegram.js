const express = require('express');
const router = express.Router();
const telegramLinkService = require('../services/telegramLinkService');

function ensureInternal(req, res, next) {
  const internalToken = process.env.INTERNAL_API_TOKEN;
  if (!internalToken) return res.status(500).json({ error: 'INTERNAL_API_TOKEN not configured' });
  const provided = req.headers['x-internal-token'];
  if (!provided || provided !== internalToken) {
    return res.status(403).json({ error: 'forbidden' });
  }
  return next();
}

function pickUserIdentity(body = {}) {
  return {
    userId: body.userId ? parseInt(body.userId, 10) : null,
    ownerId: body.ownerId ? parseInt(body.ownerId, 10) : null,
    email: body.email || null
  };
}

async function resolveWebUser(req) {
  const identity = pickUserIdentity(req.body);
  const appUser = await telegramLinkService.findAppUser(identity);
  if (!appUser) throw new Error('user_not_found');
  const providedToken = (req.body && req.body.token) || null;
  if (providedToken && appUser.token && appUser.token !== providedToken) {
    throw new Error('token_mismatch');
  }
  return appUser;
}

router.post('/link/status', async (req, res) => {
  try {
    const appUser = await resolveWebUser(req);
    const status = await telegramLinkService.getLinkStatus(appUser.id);
    res.json({ success: true, status });
  } catch (err) {
    const status = err.message === 'user_not_found' ? 404 : err.message === 'token_mismatch' ? 403 : 500;
    res.status(status).json({ error: err.message || 'link_status_failed' });
  }
});

router.post('/link/request', async (req, res) => {
  try {
    const appUser = await resolveWebUser(req);
    const request = await telegramLinkService.createLinkRequest({ appUserId: appUser.id, ownerId: appUser.owner_id });
    res.json({
      success: true,
      linkCode: request.link_code,
      expiresAt: request.expires_at
    });
  } catch (err) {
    const status = err.message === 'user_not_found' ? 404 : err.message === 'token_mismatch' ? 403 : 500;
    res.status(status).json({ error: err.message || 'link_request_failed' });
  }
});

router.post('/link/unlink', async (req, res) => {
  try {
    const appUser = await resolveWebUser(req);
    await telegramLinkService.unlinkTelegram(appUser.id);
    res.json({ success: true });
  } catch (err) {
    const status = err.message === 'user_not_found' ? 404 : err.message === 'token_mismatch' ? 403 : 500;
    res.status(status).json({ error: err.message || 'unlink_failed' });
  }
});

router.post('/link/confirm', ensureInternal, async (req, res) => {
  try {
    const { linkCode, telegramId, telegramUsername, telegramFirstName } = req.body || {};
    if (!linkCode) return res.status(400).json({ error: 'linkCode required' });
    await telegramLinkService.confirmLink({
      code: linkCode,
      telegramId,
      telegramUsername,
      telegramFirstName
    });
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: err.message || 'link_confirm_failed' });
  }
});

router.post('/resolve', ensureInternal, async (req, res) => {
  try {
    const { telegramId } = req.body || {};
    if (!telegramId) return res.status(400).json({ error: 'telegramId required' });
    const user = await telegramLinkService.resolveByTelegramId(telegramId);
    if (!user) return res.status(404).json({ error: 'not_linked' });
    res.json({
      success: true,
      user: {
        id: user.id,
        userId: user.user_id,
        ownerId: user.owner_id,
        token: user.token,
        email: user.email,
        name: user.name
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'resolve_failed' });
  }
});

module.exports = router;
