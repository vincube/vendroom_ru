
const express = require('express');
const router = express.Router();
const backupService = require('../services/backupService');

// Middleware to get ownerId from the request body or query.
// In a real app, this would come from a trusted session or JWT.
const getOwnerId = (req, res, next) => {
    const ownerId = req.body.ownerId || req.query.ownerId;
    if (!ownerId) {
        return res.status(400).json({ error: 'ownerId is missing from the request.' });
    }
    req.ownerId = parseInt(ownerId, 10);
    if (isNaN(req.ownerId)) {
        return res.status(400).json({ error: 'Invalid ownerId.' });
    }
    next();
};

// POST /api/backup/export
router.post('/export', getOwnerId, async (req, res) => {
    try {
        const data = await backupService.exportData({ ownerId: req.ownerId });
        res.setHeader('Content-Disposition', `attachment; filename="vendista-backup-${req.ownerId}-${new Date().toISOString().split('T')[0]}.json`);
        res.setHeader('Content-Type', 'application/json');
        res.json(data);
    } catch (error) {
        console.error('POST /api/backup/export', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// POST /api/backup/import
router.post('/import', getOwnerId, async (req, res) => {
    try {
        const { data } = req.body;
        if (!data || typeof data !== 'object') {
            return res.status(400).json({ error: 'Invalid or missing data payload for import.' });
        }
        const result = await backupService.importData({ ownerId: req.ownerId, data });
        res.json(result);
    } catch (error) {
        console.error('POST /api/backup/import', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// POST /api/backup/reset
router.post('/reset', getOwnerId, async (req, res) => {
    try {
        const result = await backupService.resetData({ ownerId: req.ownerId });
        res.json(result);
    } catch (error) {
        console.error('POST /api/backup/reset', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

module.exports = router;
