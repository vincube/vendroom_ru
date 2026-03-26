const express = require('express');
const router = express.Router();
const {
  queryResource,
  normalizeFilters,
  parsePagination,
  parseOrder,
  normalizeResourceName,
  isResourceSupported
} = require('../services/dataExplorerService');
const { resolveOwnerId } = require('../services/ownerResolver');

function flattenObject(obj, keys) {
  return keys.map(key => {
    const value = obj[key];
    if (value === null || value === undefined) return '';
    if (typeof value === 'number') return value.toString();
    if (Array.isArray(value)) return value.join('|');
    return String(value).replace(/"/g, '""');
  });
}

router.get('/:resource/csv', async (req, res) => {
  const resource = normalizeResourceName(req.params.resource);
  if (!resource || !isResourceSupported(resource)) {
    return res.status(404).json({ error: 'unknown resource' });
  }
  try {
    const ownerId = await resolveOwnerId({ ownerId: req.query.ownerId, token: req.query.token });
    const filters = normalizeFilters(req.query);
    const pagination = parsePagination(req.query);
    pagination.perPage = parseInt(req.query.perPage, 10) || 1000;
    pagination.page = 1;
    const order = parseOrder(req.query);
    const data = await queryResource({ resource, ownerId, filters, pagination, order });
    const items = Array.isArray(data.items) ? data.items : [];
    if (!items.length) {
      res.set('Content-Type', 'text/csv');
      res.set('Content-Disposition', `attachment; filename="${resource}.csv"`);
      return res.send(''); 
    }
    const headers = Object.keys(items[0]);
    const lines = [];
    lines.push(headers.map(h => `"${h.replace(/"/g, '""')}"`).join(','));
    items.forEach(item => {
      const row = flattenObject(item, headers);
      lines.push(row.map(cell => `"${cell}"`).join(','));
    });
    res.set('Content-Type', 'text/csv');
    res.set('Content-Disposition', `attachment; filename="${resource}.csv"`);
    res.send(lines.join('\n'));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
