const express = require('express');
const router = express.Router();
const { apiProxy } = require('../services/apiProxy');
const ctrl = require('../controllers/terminalsController');

router.post('/getTerminals', (req, res) => apiProxy(req, res, ctrl.getTerminals));
router.post('/getMachineModels', (req, res) => apiProxy(req, res, ctrl.getMachineModels));
router.post('/getAvailableTIDs', (req, res) => apiProxy(req, res, ctrl.getAvailableTIDs));

router.post('/getTerminalById', (req, res) => apiProxy(req, res, ctrl.getTerminalById));
router.post('/updateTerminal', (req, res) => apiProxy(req, res, ctrl.updateTerminal));
router.post('/updateTID', (req, res) => apiProxy(req, res, ctrl.updateTID));
router.post('/updateMachineIngredients', (req, res) => apiProxy(req, res, ctrl.updateMachineIngredients));
router.post('/sendCommand', (req, res) => apiProxy(req, res, ctrl.sendCommand));
router.post('/updateData', (req, res) => apiProxy(req, res, ctrl.getPacketLogData));

module.exports = router;