const express = require('express');
const router = express.Router();
const { apiProxy } = require('../services/apiProxy');
const ctrl = require('../controllers/managementController');

// Existing
router.post('/updateData', (req, res) => apiProxy(req, res, ctrl.updateData));

// New endpoints used by public/management.js
router.post('/machineIngredients', (req, res) => apiProxy(req, res, ctrl.machineIngredients));
router.post('/terminalSettings', (req, res) => apiProxy(req, res, ctrl.terminalSettings));
router.post('/updateTerminalSettings', (req, res) => apiProxy(req, res, ctrl.updateTerminalSettings));
router.post('/packetLog', (req, res) => apiProxy(req, res, ctrl.packetLog));
router.post('/sendCommand', (req, res) => apiProxy(req, res, ctrl.sendCommand));
router.post('/commandHistory', (req, res) => apiProxy(req, res, ctrl.getCommandHistory));

// Routes for the new bulk operations
router.post('/terminals/bulk-zapros', (req, res) => apiProxy(req, res, ctrl.sendBulkZaprosCommand));
router.post('/terminals/sync-states', (req, res) => apiProxy(req, res, ctrl.syncStatesToDb));

// Route to get all machine states from our local DB
router.get('/terminals/states-from-db', (req, res) => apiProxy(req, res, ctrl.getStatesFromDb));

module.exports = router;
