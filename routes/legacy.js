// routes/legacy.js
const express = require('express');
const router = express.Router();
const { apiProxy } = require('../services/apiProxy');
const managementCt = require('../controllers/managementController');

// Legacy endpoint used by timesheet.html
router.post('/updateData', (req, res) => apiProxy(req, res, managementCt.updateData));

module.exports = router;
