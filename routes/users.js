const express = require('express');
const router = express.Router();
const { getCurrentUser } = require('../services/userService');
const userRepo = require('../services/userRepo');

// A proxy endpoint to get the current user's details from the Vendista API
router.get('/me', async (req, res) => {
  try {
    const token = req.query.token;
    if (!token) {
      return res.status(401).json({ error: 'Token is required' });
    }
    const user = await getCurrentUser(token);
    res.json(user);
  } catch (e) {
    console.error('GET /api/users/me', e);
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;

// Track login: upsert user row and return consent flag
router.post('/track-login', async (req, res) => {
  try {
    const { email, user_id, owner_id, token, name, phone } = req.body || {};
    if (!email || !token) return res.status(400).json({ success:false, error: 'email and token are required' });
    const result = await userRepo.upsertUserOnLogin({ email, userId: parseInt(user_id,10)||null, ownerId: parseInt(owner_id,10)||null, token, name, phone, reqMeta: { ip: req.ip, ua: req.headers['user-agent'] } });
    res.json({ success:true, needs_consent: result.needs_consent, user: result.user });
  } catch (e) {
    console.error('POST /api/users/track-login', e);
    res.status(500).json({ success:false, error: e.message });
  }
});

// Record personal data consent
router.post('/consent', async (req, res) => {
  try {
    const { email, user_id } = req.body || {};
    if (!email && !user_id) return res.status(400).json({ success:false, error: 'email or user_id required' });
    const r = await userRepo.recordConsent({ email, userId: user_id ? parseInt(user_id,10) : null, consentIp: req.ip, userAgent: req.headers['user-agent'] });
    if (!r.success) return res.status(404).json({ success:false, error:'user not found' });
    res.json({ success:true, user: r.user });
  } catch (e) {
    console.error('POST /api/users/consent', e);
    res.status(500).json({ success:false, error: e.message });
  }
});

// Check consent status for the current user
router.post('/check-consent', async (req, res) => {
  try {
    const { token } = req.body || {};
    if (!token) return res.status(401).json({ error: 'Token is required' });

    // Get user identity from token
    const user = await getCurrentUser(token);
    if (!user || !user.email) {
      return res.status(401).json({ error: 'Invalid token or user not found' });
    }

    const consentGiven = await userRepo.hasConsent({ email: user.email, userId: user.id });
    res.json({ success: true, consentGiven });

  } catch (e) {
    console.error('POST /api/users/check-consent', e);
    res.status(500).json({ success: false, error: e.message });
  }
});
