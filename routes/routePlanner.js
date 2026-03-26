const express = require('express');
const router = express.Router();
const { resolveOwnerId } = require('../services/ownerResolver');
const memberAuthService = require('../services/memberAuthService');
const { resolveMachineAccess } = require('../services/machineAccessService');
const routePlannerService = require('../services/routePlannerService');

function parsePositiveInt(value, fallback = null) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseBool(value, fallback = false) {
    if (value == null || value === '') return fallback;
    if (typeof value === 'boolean') return value;
    const normalized = String(value).trim().toLowerCase();
    if (['1', 'true', 'yes', 'y', 'on'].includes(normalized)) return true;
    if (['0', 'false', 'no', 'n', 'off'].includes(normalized)) return false;
    return fallback;
}

function extractToken(req, payload = {}) {
    const explicit = String(payload.token || req.query?.token || '').trim();
    if (explicit) return explicit;
    const auth = String(req.headers.authorization || '').trim();
    if (auth) {
        const m = /^Bearer\s+(.+)$/i.exec(auth);
        if (m && m[1]) return m[1].trim();
        return auth;
    }
    return String(req.headers['x-auth-token'] || '').trim();
}

async function resolveAuthorizedContext(req, requireAdmin = false) {
    const payload = req.method === 'GET' ? (req.query || {}) : (req.body || {});
    const token = extractToken(req, payload);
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
        token,
        actingMember,
        userId: parsePositiveInt(payload.userId ?? payload.user_id)
    };
}

router.get('/route-planner/points', async (req, res) => {
    try {
        const ctx = await resolveAuthorizedContext(req, false);
        const access = await resolveMachineAccess({ ownerId: ctx.ownerId, query: req.query || {}, headers: req.headers });
        const result = await routePlannerService.getPlannerPoints({
            ownerId: ctx.ownerId,
            token: ctx.token,
            syncFromVendista: parseBool(req.query.syncFromVendista, true),
            dateFrom: req.query.dateFrom,
            dateTo: req.query.dateTo,
            machineId: req.query.machineId,
            search: req.query.search,
            hideServiced: parseBool(req.query.hideServiced, false),
            dimServiced: parseBool(req.query.dimServiced, true),
            includeIncassationAsService: parseBool(req.query.includeIncassationAsService, false),
            onlyWithCash: parseBool(req.query.onlyWithCash, false),
            cashMin: req.query.cashMin,
            onlyErrors: parseBool(req.query.onlyErrors, false),
            onlyLowStock: parseBool(req.query.onlyLowStock, false),
            lowStockThreshold: req.query.lowStockThreshold,
            allowedMachineIds: access.enabled ? access.allowedMachineIds : null
        });
        res.json(result);
    } catch (error) {
        console.error('GET /api/route-planner/points', error);
        res.status(error.statusCode || 500).json({ success: false, error: error.message });
    }
});

router.post('/route-planner/refresh', async (req, res) => {
    try {
        const ctx = await resolveAuthorizedContext(req, false);
        const result = await routePlannerService.syncRoutePointsFromVendista({
            ownerId: ctx.ownerId,
            token: ctx.token
        });
        res.json({ success: true, ...result });
    } catch (error) {
        console.error('POST /api/route-planner/refresh', error);
        res.status(error.statusCode || 500).json({ success: false, error: error.message });
    }
});

router.post('/route-planner/point/address', async (req, res) => {
    try {
        const ctx = await resolveAuthorizedContext(req, true);
        const result = await routePlannerService.updatePointRouteAddress({
            ownerId: ctx.ownerId,
            machineId: req.body.machineId,
            routeAddress: req.body.routeAddress
        });
        res.json(result);
    } catch (error) {
        console.error('POST /api/route-planner/point/address', error);
        res.status(error.statusCode || 500).json({ success: false, error: error.message });
    }
});

router.post('/route-planner/point/geocode', async (req, res) => {
    try {
        const ctx = await resolveAuthorizedContext(req, false);
        const result = await routePlannerService.savePointGeocode({
            ownerId: ctx.ownerId,
            machineId: req.body.machineId,
            latitude: req.body.latitude,
            longitude: req.body.longitude,
            status: req.body.status,
            message: req.body.message,
            geocodedAddress: req.body.geocodedAddress
        });
        res.json(result);
    } catch (error) {
        console.error('POST /api/route-planner/point/geocode', error);
        res.status(error.statusCode || 500).json({ success: false, error: error.message });
    }
});

router.get('/route-planner/plans', async (req, res) => {
    try {
        const ctx = await resolveAuthorizedContext(req, false);
        const result = await routePlannerService.listRoutePlans({ ownerId: ctx.ownerId });
        res.json(result);
    } catch (error) {
        console.error('GET /api/route-planner/plans', error);
        res.status(error.statusCode || 500).json({ success: false, error: error.message });
    }
});

router.get('/route-planner/plans/:id', async (req, res) => {
    try {
        const ctx = await resolveAuthorizedContext(req, false);
        const result = await routePlannerService.getRoutePlan({
            ownerId: ctx.ownerId,
            planId: req.params.id
        });
        res.json(result);
    } catch (error) {
        console.error('GET /api/route-planner/plans/:id', error);
        res.status(error.statusCode || 500).json({ success: false, error: error.message });
    }
});

router.post('/route-planner/plans/save', async (req, res) => {
    try {
        const ctx = await resolveAuthorizedContext(req, false);
        const result = await routePlannerService.saveRoutePlan({
            ownerId: ctx.ownerId,
            planId: req.body.planId,
            title: req.body.title,
            routeDate: req.body.routeDate,
            startAddress: req.body.startAddress,
            startLatitude: req.body.startLatitude,
            startLongitude: req.body.startLongitude,
            notes: req.body.notes,
            routeMode: req.body.routeMode,
            createdByUserId: ctx.userId || ctx.actingMember?.ownerUserId || null,
            createdByMemberId: ctx.actingMember?.memberId || null,
            points: req.body.points
        });
        res.json(result);
    } catch (error) {
        console.error('POST /api/route-planner/plans/save', error);
        res.status(error.statusCode || 500).json({ success: false, error: error.message });
    }
});

router.post('/route-planner/plans/delete', async (req, res) => {
    try {
        const ctx = await resolveAuthorizedContext(req, false);
        const result = await routePlannerService.deleteRoutePlan({
            ownerId: ctx.ownerId,
            planId: req.body.planId
        });
        res.json(result);
    } catch (error) {
        console.error('POST /api/route-planner/plans/delete', error);
        res.status(error.statusCode || 500).json({ success: false, error: error.message });
    }
});

module.exports = router;
