const express = require('express');
const router = express.Router();
const { resolveOwnerId } = require('../services/ownerResolver');
const visibilityService = require('../services/machineVisibilityService');
const memberAuthService = require('../services/memberAuthService');

function parsePositiveInt(value, fallback = null) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

async function resolveAuthorizedContext(payload = {}, options = {}) {
  const token = String(payload.token || '').trim();
  if (!token) {
    const err = new Error('Token is required');
    err.statusCode = 401;
    throw err;
  }

  const ownerId = await resolveOwnerId({ token });
  const payloadOwnerId = parsePositiveInt(payload.ownerId ?? payload.owner_id);
  if (payloadOwnerId && payloadOwnerId !== ownerId) {
    const err = new Error('owner_mismatch');
    err.statusCode = 403;
    throw err;
  }

  const memberSessionToken = String(payload.memberSessionToken || payload.member_session_token || '').trim();
  const actingMember = memberSessionToken
    ? await memberAuthService.resolveMemberSession({ sessionToken: memberSessionToken, ownerId })
    : null;
  if (memberSessionToken && !actingMember) {
    const err = new Error('Invalid member session');
    err.statusCode = 401;
    throw err;
  }

  const requestedScopeMemberId = visibilityService.normalizeScopeMemberId(payload.scopeMemberId ?? payload.member_id);
  let scopeMemberId = requestedScopeMemberId;
  if (!scopeMemberId && actingMember) scopeMemberId = actingMember.memberId;

  if (actingMember && !actingMember.isAdmin) {
    if (options.requireAdmin) {
      const err = new Error('Недостаточно прав');
      err.statusCode = 403;
      throw err;
    }
    if (requestedScopeMemberId && requestedScopeMemberId !== actingMember.memberId) {
      const err = new Error('Недостаточно прав для доступа к чужому списку');
      err.statusCode = 403;
      throw err;
    }
  }

  return {
    token,
    ownerId,
    userId: parsePositiveInt(payload.userId ?? payload.user_id),
    scopeMemberId,
    actingMember,
    memberSessionToken
  };
}

function withHandler(fn) {
  return async (req, res) => {
    try {
      const result = await fn(req.body || {});
      res.json({ success: true, ...result });
    } catch (e) {
      console.error('machineVisibility route error:', e);
      res.status(e.statusCode || 500).json({ success: false, error: e.message || 'Internal error' });
    }
  };
}

router.post('/machine-visibility/context', withHandler(async payload => {
  const ctx = await resolveAuthorizedContext(payload, { requireAdmin: true });
  const members = await visibilityService.listMembers({ ownerId: ctx.ownerId });
  const ownerVisibility = await visibilityService.getVisibility({
    ownerId: ctx.ownerId,
    scopeMemberId: 0,
    fallbackToOwner: false
  });
  return {
    ownerId: ctx.ownerId,
    scopeMemberId: ctx.scopeMemberId,
    ownerVisibility,
    members
  };
}));

router.post('/machine-visibility/get', withHandler(async payload => {
  const ctx = await resolveAuthorizedContext(payload);
  const visibility = await visibilityService.getVisibility({
    ownerId: ctx.ownerId,
    scopeMemberId: ctx.scopeMemberId,
    fallbackToOwner: payload.fallbackToOwner !== false
  });
  return {
    ownerId: ctx.ownerId,
    ...visibility
  };
}));

router.post('/machine-visibility/refresh', withHandler(async payload => {
  const ctx = await resolveAuthorizedContext(payload, { requireAdmin: true });
  const visibility = await visibilityService.refreshVisibility({
    ownerId: ctx.ownerId,
    scopeMemberId: ctx.scopeMemberId,
    userId: ctx.userId,
    token: ctx.token
  });
  return {
    ownerId: ctx.ownerId,
    ...visibility
  };
}));

router.post('/machine-visibility/save', withHandler(async payload => {
  const ctx = await resolveAuthorizedContext(payload, { requireAdmin: true });
  const visibility = await visibilityService.saveVisibility({
    ownerId: ctx.ownerId,
    scopeMemberId: ctx.scopeMemberId,
    userId: ctx.userId,
    enabled: payload.enabled,
    items: payload.items
  });
  return {
    ownerId: ctx.ownerId,
    ...visibility
  };
}));

router.post('/machine-visibility/members', withHandler(async payload => {
  const ctx = await resolveAuthorizedContext(payload, { requireAdmin: true });
  const members = await visibilityService.listMembers({ ownerId: ctx.ownerId });
  return { ownerId: ctx.ownerId, members };
}));

router.post('/machine-visibility/member-create', withHandler(async payload => {
  const ctx = await resolveAuthorizedContext(payload, { requireAdmin: true });
  const member = await visibilityService.createMember({
    ownerId: ctx.ownerId,
    userId: ctx.userId,
    token: ctx.token,
    login: payload.login,
    password: payload.password,
    displayName: payload.displayName,
    isAdmin: payload.isAdmin
  });
  return { ownerId: ctx.ownerId, member };
}));

router.post('/machine-visibility/member-update', withHandler(async payload => {
  const ctx = await resolveAuthorizedContext(payload, { requireAdmin: true });
  const member = await visibilityService.updateMember({
    ownerId: ctx.ownerId,
    memberId: payload.memberId ?? payload.member_id,
    login: payload.login,
    displayName: payload.displayName,
    isAdmin: payload.isAdmin
  });
  return { ownerId: ctx.ownerId, member };
}));

router.post('/machine-visibility/member-password', withHandler(async payload => {
  const ctx = await resolveAuthorizedContext(payload, { requireAdmin: true });
  const member = await visibilityService.setMemberPassword({
    ownerId: ctx.ownerId,
    memberId: payload.memberId ?? payload.member_id,
    password: payload.password
  });
  return { ownerId: ctx.ownerId, member };
}));

router.post('/machine-visibility/member-delete', withHandler(async payload => {
  const ctx = await resolveAuthorizedContext(payload, { requireAdmin: true });
  const result = await visibilityService.deleteMember({
    ownerId: ctx.ownerId,
    memberId: payload.memberId ?? payload.member_id
  });
  return { ownerId: ctx.ownerId, ...result };
}));

module.exports = router;
