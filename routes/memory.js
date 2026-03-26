const express = require('express');
const router = express.Router();
const userRepo = require('../services/userRepo');
const memoryService = require('../services/agentMemoryService');

function ensureInternal(req, res, next) {
  const token = process.env.INTERNAL_API_TOKEN;
  if (!token) return res.status(500).json({ error: 'INTERNAL_API_TOKEN not configured' });
  if (req.headers['x-internal-token'] !== token) {
    return res.status(403).json({ error: 'forbidden' });
  }
  return next();
}

async function resolveUser(body = {}) {
  if (body.appUserId) {
    return userRepo.findAppUser({ appUserId: Number(body.appUserId) });
  }
  if (body.telegramId) {
    return userRepo.getUserByTelegramId(body.telegramId);
  }
  if (body.userId) {
    return userRepo.findAppUser({ userId: Number(body.userId) });
  }
  if (body.email) {
    return userRepo.getUserByEmail(body.email);
  }
  return null;
}

router.post('/log', ensureInternal, async (req, res) => {
  try {
    const user = await resolveUser(req.body);
    if (!user) return res.status(404).json({ error: 'user_not_found' });
    const payload = req.body || {};
    const { role, content, channel, metadata, externalId } = payload;
    if (!role || !content) return res.status(400).json({ error: 'role and content are required' });
    const result = await memoryService.logMessage({
      appUserId: user.id,
      ownerId: user.owner_id,
      channel: channel || 'telegram',
      role,
      content,
      metadata: metadata || {},
      externalId: externalId || null
    });
    res.json({ success: true, summaryNeeded: result.summaryNeeded, messagesSinceSummary: result.messagesSinceSummary });
  } catch (err) {
    res.status(500).json({ error: err.message || 'log_failed' });
  }
});

router.post('/summary', ensureInternal, async (req, res) => {
  try {
    const user = await resolveUser(req.body);
    if (!user) return res.status(404).json({ error: 'user_not_found' });
    const summaryText = req.body.summary;
    if (!summaryText) return res.status(400).json({ error: 'summary required' });
    const entry = await memoryService.saveSummary({
      appUserId: user.id,
      ownerId: user.owner_id,
      summary: summaryText,
      highlights: req.body.highlights || {},
      lastWindowStart: req.body.lastWindowStart || null
    });
    res.json({ success: true, summary: entry });
  } catch (err) {
    res.status(500).json({ error: err.message || 'summary_failed' });
  }
});

router.post('/context', ensureInternal, async (req, res) => {
  try {
    const user = await resolveUser(req.body);
    if (!user) return res.status(404).json({ error: 'user_not_found' });
    const context = await memoryService.getContext({ appUserId: user.id, limit: req.body.limit || 30 });
    res.json({ success: true, context });
  } catch (err) {
    res.status(500).json({ error: err.message || 'context_failed' });
  }
});

module.exports = router;
