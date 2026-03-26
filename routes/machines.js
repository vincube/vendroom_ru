const express = require('express');
const router = express.Router();
const { apiProxy } = require('../services/apiProxy');
const ctrl = require('../controllers/machinesController');

router.post('/getMachineDetailsForView', (req, res) => apiProxy(req, res, ctrl.getMachineDetailsForView));
router.post('/deleteMachine', (req, res) => apiProxy(req, res, ctrl.deleteMachine));
router.post('/addMachine', (req, res) => apiProxy(req, res, ctrl.addMachine));
router.post('/updateMachine', (req, res) => apiProxy(req, res, ctrl.updateMachine));
router.post('/machineList', (req, res) => apiProxy(req, res, ctrl.getMachineList));
router.post('/productMatrix', (req, res) => apiProxy(req, res, ctrl.getProductMatrix));
router.post('/machineIngredients', (req, res) => apiProxy(req, res, ctrl.getMachineIngredients));

module.exports = router;