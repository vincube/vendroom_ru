const express = require('express');
const router = express.Router();
const incassationService = require('../services/incassationService');
const { apiProxy } = require('../services/apiProxy');
const { resolveOwnerId } = require('../services/ownerResolver');
const memberAuthService = require('../services/memberAuthService');
const { resolveMachineAccess } = require('../services/machineAccessService');

function parsePositiveInt(value, fallback = null) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

async function resolveAuthorizedContext(req, requireAdmin = false) {
    const payload = req.method === 'GET' ? (req.query || {}) : (req.body || {});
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

    const memberSessionToken = String(
        payload.memberSessionToken ||
        payload.member_session_token ||
        req.headers['x-member-session-token'] ||
        ''
    ).trim();
    const actingMember = memberSessionToken
        ? await memberAuthService.resolveMemberSession({ sessionToken: memberSessionToken, ownerId })
        : null;

    if (memberSessionToken && !actingMember) {
        const err = new Error('Invalid member session');
        err.statusCode = 401;
        throw err;
    }
    if (requireAdmin && actingMember && !actingMember.isAdmin) {
        const err = new Error('Недостаточно прав');
        err.statusCode = 403;
        throw err;
    }

    return {
        ownerId,
        userId: parsePositiveInt(payload.userId ?? payload.user_id),
        actingMember
    };
}

// Wrapper function to fit the apiProxy model
async function recordIncassationProxy(params) {
    return incassationService.recordIncassation(params);
}

async function getCashDataProxy(params) {
    const { machineId, ownerId } = params;
    return incassationService.getCashDataSinceLastIncassation({ machineId, ownerId });
}

// POST /api/incassation/record
router.post('/record', (req, res) => {
    // We need to add userId from a trusted source if available, but for now proxying passes it through
    apiProxy(req, res, recordIncassationProxy);
});

// GET /api/incassation/cash-status/:machineId
router.get('/cash-status/:machineId', async (req, res) => {
    try {
        const { machineId } = req.params;
        const { ownerId } = req.query; // ownerId will be passed as a query param
        const result = await incassationService.getCashDataSinceLastIncassation({ 
            machineId: parseInt(machineId, 10),
            ownerId: parseInt(ownerId, 10)
        });
        res.json({ success: true, data: result });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/journal', async (req, res) => {
    try {
        const ctx = await resolveAuthorizedContext(req, false);
        const access = await resolveMachineAccess({ ownerId: ctx.ownerId, query: req.query || {}, headers: req.headers });
        const result = await incassationService.getIncassationJournal({
            ownerId: ctx.ownerId,
            machineId: req.query.machineId,
            dateFrom: req.query.dateFrom,
            dateTo: req.query.dateTo,
            allowedMachineIds: access.enabled ? access.allowedMachineIds : null
        });
        res.json(result);
    } catch (error) {
        console.error('GET /api/incassation/journal', error);
        res.status(error.statusCode || 500).json({ success: false, error: error.message });
    }
});

router.post('/update-time', async (req, res) => {
    try {
        const ctx = await resolveAuthorizedContext(req, true);
        const result = await incassationService.updateIncassationEffectiveTime({
            ownerId: ctx.ownerId,
            incassationId: req.body.incassationId ?? req.body.id,
            effectiveTime: req.body.effectiveTime ?? req.body.effective_time,
            reason: req.body.reason,
            correctedByUserId: ctx.userId || ctx.actingMember?.ownerUserId || null,
            correctedByMemberId: ctx.actingMember?.memberId || null
        });
        res.json(result);
    } catch (error) {
        console.error('POST /api/incassation/update-time', error);
        res.status(error.statusCode || 500).json({ success: false, error: error.message });
    }
});

module.exports = router;
