async function apiProxy(req, res, handler) {
  try {
    const params = { ...req.query, ...req.body };
    const result = await handler(params);
    const safe = (typeof result === 'undefined') ? {} : result;
    try {
      const payload = JSON.stringify(safe);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.send(payload);
    } catch (serErr) {
      console.error(`Serialization error in ${handler.name}:`, serErr);
      res.status(500).json({ error: 'Invalid JSON response generated on server' });
    }
  } catch (error) {
    console.error(`Error in ${handler.name}:`, error);
    try {
      res.status(500).json({ error: error.message });
    } catch (_) {
      res.status(500).end('{"error":"Unhandled server error"}');
    }
  }
}
module.exports = { apiProxy };
