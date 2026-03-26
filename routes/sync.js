'use strict';

const express = require('express');
const router = express.Router();
const { syncSalesFromVendista } = require('../services/syncService');
const { getCurrentUser } = require('../services/userService');

// POST /api/sync/sales
// Body: { dateFrom: 'YYYY-MM-DD' | 'YYYY-MM-DDTHH:mm:ss', token: string, ownerId: number }
router.post('/sales', async (req, res) => {
  try {
    const body = req.body || {};
    const dateFrom = body.dateFrom || '2020-01-01';
    const token = body.token;
    const ownerIdRaw = body.ownerId;
    const ownerId = Number.parseInt(ownerIdRaw, 10);

    if (!token || !ownerId) {
      return res.status(400).json({ error: 'token_and_owner_required' });
    }

    // Lightweight server-side validation: ensure the token allows this owner
    try {
      const u = await getCurrentUser(token);
      if (u && Array.isArray(u.allowed_owners) && !u.allowed_owners.includes(ownerId)) {
        return res.status(401).json({ error: 'owner_mismatch' });
      }
    } catch (_) {
      // Non-fatal: do not block sync on validation lookup errors
    }

    const result = await syncSalesFromVendista(dateFrom, token, ownerId);
    return res.json(result);
  } catch (e) {
    console.error('sync /sales error:', e);
    return res.status(500).json({ error: e?.message || 'sync_error' });
  }
});

module.exports = router;
