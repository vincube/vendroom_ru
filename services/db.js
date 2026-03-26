const { Pool, types } = require('pg');

// Force date/time values to stay as strings instead of JS Date objects.
// This avoids timezone-dependent day shifts between nodes with different OS TZ.
types.setTypeParser(1114, (stringValue) => {
  return stringValue;
});
types.setTypeParser(1082, (stringValue) => {
  return stringValue;
});

let pool = null;

function getPool() {
  if (pool) return pool;
  const url = process.env.DATABASE_URL;
  if (!url) {
    return null;
  }
  pool = new Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX || 5) });
  return pool;
}

async function query(text, params) {
  const p = getPool();
  if (!p) throw new Error('DATABASE_URL is not set');
  return p.query(text, params);
}

module.exports = { getPool, query };

