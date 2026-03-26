const express = require('express');
const router = express.Router();
const memberAuthService = require('../services/memberAuthService');

router.post('/member-auth/login', async (req, res) => {
  try {
    const { login, password } = req.body || {};
    const result = await memberAuthService.loginMember({ login, password });
    res.json({
      success: true,
      mode: 'member',
      token: result.token,
      owner_id: result.ownerId,
      user_id: result.ownerUserId,
      member_id: result.member.member_id,
      member_login: result.member.login,
      member_display_name: result.member.display_name,
      member_is_admin: result.member.is_admin,
      member_session_token: result.sessionToken
    });
  } catch (e) {
    console.error('POST /api/member-auth/login', e);
    res.status(e.statusCode || 500).json({ success: false, error: e.message || 'Login failed' });
  }
});

router.post('/member-auth/me', async (req, res) => {
  try {
    const sessionToken = req.body?.memberSessionToken || req.body?.member_session_token || req.headers['x-member-session-token'];
    const session = await memberAuthService.resolveMemberSession({ sessionToken });
    if (!session) return res.status(401).json({ success: false, error: 'Invalid member session' });
    res.json({
      success: true,
      owner_id: session.ownerId,
      user_id: session.ownerUserId,
      member_id: session.memberId,
      member_login: session.login,
      member_display_name: session.displayName,
      member_is_admin: session.isAdmin,
      expires_at: session.expiresAt
    });
  } catch (e) {
    console.error('POST /api/member-auth/me', e);
    res.status(e.statusCode || 500).json({ success: false, error: e.message || 'Session check failed' });
  }
});

router.post('/member-auth/logout', async (req, res) => {
  try {
    const sessionToken = req.body?.memberSessionToken || req.body?.member_session_token || req.headers['x-member-session-token'];
    await memberAuthService.logoutMember({ sessionToken });
    res.json({ success: true });
  } catch (e) {
    console.error('POST /api/member-auth/logout', e);
    res.status(500).json({ success: false, error: e.message || 'Logout failed' });
  }
});

module.exports = router;
