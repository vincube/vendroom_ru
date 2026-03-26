const express = require('express');
const router = express.Router();
const db = require('../services/db');

const ADMIN_SECRET = process.env.ADMIN_SECRET || 'supersecret';

router.post('/reset-consent', async (req, res) => {
    const { secret } = req.body;
    if (secret !== ADMIN_SECRET) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    try {
        const result = await db.query(`UPDATE app_users SET save_check = '0', consent_given = FALSE`);
        res.json({ success: true, message: `Reset consent for ${result.rowCount} users.` });
    } catch (e) {
        console.error('POST /api/admin/reset-consent', e);
        res.status(500).json({ success: false, error: e.message });
    }
});

module.exports = router;
