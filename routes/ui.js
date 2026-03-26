const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');

// Serve UI defaults from vendroom-ui-config.json at project root
router.get('/ui/defaults', (req, res) => {
  try {
    const filePath = path.resolve(__dirname, '..', 'vendroom-ui-config.json');
    const raw = fs.readFileSync(filePath, 'utf8');
    const json = JSON.parse(raw);
    res.json(json);
  } catch (e) {
    res.status(404).json({ error: 'defaults_not_found' });
  }
});

module.exports = router;

