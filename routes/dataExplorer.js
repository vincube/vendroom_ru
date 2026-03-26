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

async function handleResourceRequest(req, res) {
  const normalizedResource = normalizeResourceName(req.params.resource);
  if (!normalizedResource || !isResourceSupported(normalizedResource)) {
    return res.status(404).json({ error: 'Неизвестный ресурс данных' });
  }
  const source = req.method === 'GET' ? req.query : (req.body || {});
  try {
    const ownerId = await resolveOwnerId({ ownerId: source.ownerId, token: source.token });
    const filters = normalizeFilters(source);
    const pagination = parsePagination(source);
    const order = parseOrder(source);
    const result = await queryResource({
      resource: normalizedResource,
      ownerId,
      filters,
      pagination,
      order
    });
    return res.json(result);
  } catch (error) {
    console.error(`API /api/data/${normalizedResource} failed`, error);
    const status = error.statusCode || 500;
    return res.status(status).json({ error: error.message || 'Не удалось получить данные' });
  }
}

router.get('/:resource', handleResourceRequest);
router.post('/:resource', handleResourceRequest);

module.exports = router;

