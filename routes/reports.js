const express = require('express');
const router = express.Router();
const salesService = require('../services/salesService');
const eventsService = require('../services/eventsService');
const refundsService = require('../services/refundsService');
const machinesService = require('../services/machinesService');
const reportsService = require('../services/reportsService');
const { resolveMachineAccess } = require('../services/machineAccessService');

function parseOwnerId(value) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) ? n : null;
}

router.post('/updateDataSales', async (req, res) => {
    const params = { ...(req.body || {}) };
    try {
        const ownerId = parseOwnerId(params.ownerId || params.owner_id);
        if (ownerId) {
            const access = await resolveMachineAccess({ ownerId, payload: params, headers: req.headers });
            if (access.enabled) params.allowedMachineIds = access.allowedMachineIds;
        }
        const result = await salesService.fetchDataFromApiSales(params);
        res.json(result);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

router.post('/getSalesListData', async (req, res) => {
    const params = { ...(req.body || {}) };
    try {
        const ownerId = parseOwnerId(params.ownerId || params.owner_id);
        if (ownerId) {
            const access = await resolveMachineAccess({ ownerId, payload: params, headers: req.headers });
            if (access.enabled) params.allowedMachineIds = access.allowedMachineIds;
        }
        const result = await salesService.getSalesListData(params);
        res.json(result);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// Alias for legacy front-end call
router.post('/fetchSalesList', async (req, res) => {
    try {
        const params = { ...(req.body || {}) };
        const ownerId = parseOwnerId(params.ownerId || params.owner_id);
        if (ownerId) {
            const access = await resolveMachineAccess({ ownerId, payload: params, headers: req.headers });
            if (access.enabled) params.allowedMachineIds = access.allowedMachineIds;
        }
        const result = await require('../services/salesService').getSalesListData(params);
        res.json(result);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

router.post('/updateDataEvents', async (req, res) => {
    const params = { ...(req.body || {}) };
    try {
        const ownerId = parseOwnerId(params.ownerId || params.owner_id);
        if (ownerId) {
            const access = await resolveMachineAccess({ ownerId, payload: params, headers: req.headers });
            if (access.enabled) params.allowedMachineIds = access.allowedMachineIds;
        }
        const result = await eventsService.fetchDataFromApiEvents(params);
        res.json(result);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

router.post('/updateDataRefunds', async (req, res) => {
    const params = { ...(req.body || {}) };
    try {
        const ownerId = parseOwnerId(params.ownerId || params.owner_id);
        if (ownerId) {
            const access = await resolveMachineAccess({ ownerId, payload: params, headers: req.headers });
            if (access.enabled) params.allowedTerminalIds = access.allowedTerminalIds;
        }
        const result = await refundsService.fetchDataFromApiRefunds(params);
        res.json(result);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

router.post('/getMachineData', async (req, res) => {
    const filters = { ...(req.body || {}) };
    try {
        const ownerId = parseOwnerId(filters.ownerId || filters.owner_id);
        if (ownerId) {
            const access = await resolveMachineAccess({ ownerId, payload: filters, headers: req.headers });
            if (access.enabled) filters.allowedMachineIds = access.allowedMachineIds;
        }
        const result = await machinesService.getMachineData(filters);
        res.json(result);
    } catch (e) {
        res.status(500).json({ success: false, error: e.toString() });
    }
});

router.post('/profitability', async (req, res) => {
    try {
        const { ownerId, productId, machineId, dateFrom, dateTo, groupBy, includeLosses } = req.body;
        const access = await resolveMachineAccess({ ownerId, payload: req.body || {}, headers: req.headers });
        const result = await reportsService.getProfitabilityReport({
            ownerId,
            productId,
            machineId,
            dateFrom,
            dateTo,
            groupBy,
            includeLosses: !!includeLosses,
            allowedMachineIds: access.enabled ? access.allowedMachineIds : null
        });
        res.json(result);
    } catch (error) {
        console.error('POST /api/reports/profitability', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/cancelTransaction', async (req, res) => {
    const { id, token } = req.body;
    try {
        const result = await refundsService.cancelTransaction({ id, token });
        res.json(result);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

module.exports = router;
