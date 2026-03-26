const express = require('express');
const router = express.Router();
const invSvc = require('../services/inventoryService');
const { resolveMachineAccess } = require('../services/machineAccessService');

// Route for the inventory log report page filters: Get Machines
router.get('/machines', async (req, res) => {
  try {
    const ownerId = parseInt(req.query.ownerId, 10);
    if (!ownerId) return res.status(400).json({ error: 'ownerId is required' });
    const items = await invSvc.getMachinesForFilter({ ownerId });
    res.json({ success: true, items });
  } catch (e) {
    console.error('GET /api/inventory/machines', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// Route for the inventory log report page filters: Get Products
router.get('/products', async (req, res) => {
  try {
    const ownerId = parseInt(req.query.ownerId, 10);
    if (!ownerId) return res.status(400).json({ error: 'ownerId is required' });
    const items = await invSvc.getProductsForFilter({ ownerId, searchTerm: req.query.q });
    res.json({ success: true, items });
  } catch (e) {
    console.error('GET /api/inventory/products', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// Route for the inventory log report data
router.get('/log', async (req, res) => {
  try {
    const ownerId = parseInt(req.query.ownerId, 10);
    if (!ownerId) return res.status(400).json({ error: 'ownerId is required' });
    const access = await resolveMachineAccess({ ownerId, query: req.query || {}, headers: req.headers });
    const result = await invSvc.getInventoryLog({
      ...req.query,
      ownerId,
      allowedMachineIds: access.enabled ? access.allowedMachineIds : null
    });
    res.json({ success: true, ...result });
  } catch (e) {
    console.error(`GET /api/inventory/log`, e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// --- Routes for the inventory management page (inventory.html) ---

router.get('/view/:machineId', async (req, res) => {
  try {
    const { machineId } = req.params;
    const { ownerId, token } = req.query;
    if (!ownerId || !machineId || !token) {
      return res.status(400).json({ error: 'ownerId, machineId, and token are required' });
    }
    const result = await invSvc.getInventoryView({ 
      ownerId: parseInt(ownerId, 10), 
      machineId: parseInt(machineId, 10), 
      token 
    });
    res.json(result);
  } catch (e) {
    console.error(`GET /api/inventory/view/:machineId`, e);
    res.status(500).json({ success: false, error: e.message });
  }
});

router.post('/adjust', async (req, res) => {
  try {
    const { ownerId, userId, machineId, productId, actualQuantity, reason, expenseDescription } = req.body;
    if (!ownerId || !userId || !machineId || !productId || actualQuantity === undefined) {
      return res.status(400).json({ error: 'Missing required parameters for adjustment.' });
    }
    const result = await invSvc.adjustInventory({ ownerId, userId, machineId, productId, actualQuantity, reason, expenseDescription });
    res.json({ success: true, ...result });
  } catch (e) {
    console.error('POST /api/inventory/adjust', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

router.post('/replenish', async (req, res) => {
  try {
    const { ownerId, userId, machineId, productId, addedQuantity } = req.body;
    if (!ownerId || !userId || !machineId || !productId || !addedQuantity) {
      return res.status(400).json({ error: 'Missing required parameters for replenishment.' });
    }
    const result = await invSvc.replenishInventory({ ownerId, userId, machineId, productId, addedQuantity });
    res.json({ success: true, ...result });
  } catch (e) {
    console.error('POST /api/inventory/replenish', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

router.post('/set-state', async (req, res) => {
  try {
    const { ownerId, userId, machineId, terminalId, inventoryState } = req.body;
    if (!ownerId || !userId || !machineId || !Array.isArray(inventoryState)) {
      return res.status(400).json({ error: 'Missing required parameters for set-state.' });
    }
    const result = await invSvc.setMachineInventoryState({ ownerId, userId, machineId, terminalId, inventoryState });
    res.json({ success: true, ...result });
  } catch (e) {
    console.error('POST /api/inventory/set-state', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

router.post('/init-all', async (req, res) => {
  try {
    const { ownerId, userId, token } = req.body;
    if (!ownerId || !userId || !token) {
      return res.status(400).json({ error: 'ownerId, userId, and token are required' });
    }
    const result = await invSvc.initializeAllMachinesInventory({ ownerId, userId, token });
    res.json({ success: true, ...result });
  } catch (e) {
    console.error('POST /api/inventory/init-all', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

router.get('/summary', async (req, res) => {
  try {
    const ownerId = parseInt(req.query.ownerId, 10);
    if (!ownerId) return res.status(400).json({ error: 'ownerId is required' });
    const access = await resolveMachineAccess({ ownerId, query: req.query || {}, headers: req.headers });

    const filters = {
        ownerId,
        machineId: req.query.machineId,
        productId: req.query.productId,
        allowedMachineIds: access.enabled ? access.allowedMachineIds : null
    };

    const result = await invSvc.getInventorySummary(filters);
    res.json(result);
  } catch (e) {
    console.error('GET /api/inventory/summary', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

router.get('/service-report', async (req, res) => {
  try {
    const ownerId = parseInt(req.query.ownerId, 10);
    if (!ownerId) return res.status(400).json({ error: 'ownerId is required' });
    const access = await resolveMachineAccess({ ownerId, query: req.query || {}, headers: req.headers });

    const result = await invSvc.getServiceReport({
      ownerId,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
      machineId: req.query.machineId,
      productId: req.query.productId,
      includeLoaded: req.query.includeLoaded,
      includeRemoved: req.query.includeRemoved,
      includeAdjustments: req.query.includeAdjustments,
      sessionGapMinutes: req.query.sessionGapMinutes,
      allowedMachineIds: access.enabled ? access.allowedMachineIds : null
    });

    res.json(result);
  } catch (e) {
    console.error('GET /api/inventory/service-report', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

router.get('/by-machine', async (req, res) => {
  try {
    const ownerId = parseInt(req.query.ownerId, 10);
    if (!ownerId) return res.status(400).json({ error: 'ownerId is required' });
    const access = await resolveMachineAccess({ ownerId, query: req.query || {}, headers: req.headers });

    const filters = {
        ownerId,
        quantityLte: req.query.quantityLte,
        machineId: req.query.machineId,
        allowedMachineIds: access.enabled ? access.allowedMachineIds : null
    };

    const items = await invSvc.getInventoryByMachine(filters);
    res.json({ success: true, items });
  } catch (e) {
    console.error('GET /api/inventory/by-machine', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// Overlay for timesheet: current stock and last correction baseline per machine
router.get('/overlay', async (req, res) => {
  try {
    const ownerId = parseInt(req.query.ownerId, 10);
    const machineId = parseInt(req.query.machineId, 10);
    if (!ownerId || !machineId) return res.status(400).json({ success:false, error: 'ownerId and machineId are required' });
    const result = await invSvc.getMachineInventoryOverlay({ ownerId, machineId });
    res.json(result);
  } catch (e) {
    console.error('GET /api/inventory/overlay', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

router.post('/log/delete', async (req, res) => {
    try {
        const { id, ownerId } = req.body;
        if (!id || !ownerId) {
            return res.status(400).json({ success: false, error: 'Missing required parameters: id, ownerId' });
        }
        const result = await invSvc.deleteLogEntry(id, ownerId);
        if (result.rowCount === 0) {
            return res.status(404).json({ success: false, error: 'Log entry not found or is a non-deletable type (e.g., SALE).' });
        }
        res.json({ success: true, deleted: result.rowCount });
    } catch (error) {
        console.error('Error in /inventory/log/delete route:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

module.exports = router;
