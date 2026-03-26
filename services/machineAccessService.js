const memberAuthService = require('./memberAuthService');
const visibilityService = require('./machineVisibilityService');
const {
  toInt,
  isAllowedId,
  filterItemsByAllowedMachineIds,
  filterItemsByAllowedTerminalIds
} = require('./machineFilterUtils');

function extractMemberSessionToken({ payload = {}, query = {}, headers = {} } = {}) {
  return String(
    payload.memberSessionToken ||
    payload.member_session_token ||
    query.memberSessionToken ||
    query.member_session_token ||
    headers['x-member-session-token'] ||
    ''
  ).trim();
}

function normalizeIdList(values) {
  return Array.from(new Set((Array.isArray(values) ? values : [])
    .map(toInt)
    .filter(value => value != null)));
}

async function resolveMachineAccess({ ownerId, payload = {}, query = {}, headers = {} } = {}) {
  const normalizedOwnerId = toInt(ownerId);
  if (!normalizedOwnerId) {
    return {
      enabled: false,
      memberSession: null,
      visibility: null,
      allowedMachineIds: null,
      allowedTerminalIds: null
    };
  }

  const memberSessionToken = extractMemberSessionToken({ payload, query, headers });
  let memberSession = null;
  let visibility = null;

  if (memberSessionToken) {
    memberSession = await memberAuthService.resolveMemberSession({
      sessionToken: memberSessionToken,
      ownerId: normalizedOwnerId
    });
    if (!memberSession) {
      const err = new Error('Сессия пользователя истекла');
      err.statusCode = 401;
      throw err;
    }

    visibility = await visibilityService.getVisibility({
      ownerId: normalizedOwnerId,
      scopeMemberId: memberSession.memberId,
      fallbackToOwner: true
    });
  } else {
    visibility = await visibilityService.getVisibility({
      ownerId: normalizedOwnerId,
      scopeMemberId: 0,
      fallbackToOwner: false
    });
  }

  if (!visibility || !visibility.enabled) {
    return {
      enabled: false,
      memberSession,
      visibility,
      allowedMachineIds: null,
      allowedTerminalIds: null
    };
  }

  const visibleItems = (visibility.items || []).filter(item => item.display !== false);
  return {
    enabled: true,
    memberSession,
    visibility,
    allowedMachineIds: normalizeIdList(visibleItems.map(item => item.machine_id)),
    allowedTerminalIds: normalizeIdList(visibleItems.map(item => item.terminal_id))
  };
}

module.exports = {
  extractMemberSessionToken,
  resolveMachineAccess,
  isAllowedId,
  filterItemsByAllowedMachineIds,
  filterItemsByAllowedTerminalIds
};
