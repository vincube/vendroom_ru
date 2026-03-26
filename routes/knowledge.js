const express = require('express');
const router = express.Router();
const db = require('../services/db');

const BASE_SELECT = `
    SELECT id, title, content, tags, source
    FROM vendroom_knowledge
  `;

router.get('/', async (req, res) => {
  const queryText = (req.query.q || req.query.query || '').trim();
  const limitParam = Number.parseInt(req.query.limit, 10);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 10) : 3;

  try {
    let baseQuery;
    let params;

    if (queryText) {
      const searchWords = queryText.split(' ').filter(w => w);
      const conditions = searchWords.map((word, i) => `(title ILIKE $${i + 1} OR content ILIKE $${i + 1})`).join(' OR ');
      
      baseQuery = `
        ${BASE_SELECT}
        WHERE ${conditions}
        ORDER BY updated_at DESC
        LIMIT $${searchWords.length + 1}
      `;
      params = [...searchWords.map(w => `%${w}%`), limit];
    } else {
      baseQuery = `
        ${BASE_SELECT}
        ORDER BY updated_at DESC
        LIMIT $1
      `;
      params = [limit];
    }

    const rows = (await db.query(baseQuery, params)).rows;
    res.json({ results: rows });
  } catch (error) {
    console.error('Knowledge lookup error', error);
    res.status(500).json({ error: 'Не удалось получить знания' });
  }
});

module.exports = router;
