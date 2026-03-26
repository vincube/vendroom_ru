const { fetchApiData, API_BASE_URL } = require('./api');
const db = require('./db');
const { filterItemsByAllowedMachineIds, isAllowedId } = require('./machineFilterUtils');

async function syncMachines(items, ownerId) {
  if (!Array.isArray(items) || !items.length) return;
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const upsertQuery = `
      INSERT INTO machines (id, owner_id, name, address, terminal_id, product_matrix_id, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
      ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          address = EXCLUDED.address,
          terminal_id = EXCLUDED.terminal_id,
          product_matrix_id = EXCLUDED.product_matrix_id,
          owner_id = EXCLUDED.owner_id,
          updated_at = NOW();
    `;

    for (const machine of items) {
      const values = [
        machine.id,
        ownerId,
        machine.name || '',
        machine.address || '',
        machine.terminal_id || null,
        machine.product_matrix_id || null
      ];
      await client.query(upsertQuery, values);
    }
    await client.query('COMMIT');
  } catch (dbError) {
    await client.query('ROLLBACK');
    console.error('Database sync error in syncMachines:', dbError);
    // Не пробрасываем ошибку дальше, чтобы не ломать ответ API
  } finally {
    client.release();
  }
}

function hasNoSalesIn48h_(item) {
  if (!item || !item.last_sale) return true;
  const hoursSinceLastSale = (new Date() - new Date(item.last_sale)) / (1000 * 60 * 60);
  return hoursSinceLastSale > 48;
}

function formatTimeAgo_(isoDate) {
  if (!isoDate) return 'Нет данных';
  const saleDate = new Date(isoDate);
  const now = new Date();
  let diff = Math.floor((now - saleDate) / 1000);
  if (diff < 60) return 'Только что';
  const d = Math.floor(diff / (24 * 60 * 60)); diff -= d * 24 * 60 * 60;
  const h = Math.floor(diff / (60 * 60)); diff -= h * 60 * 60;
  const m = Math.floor(diff / 60);
  const parts = [];
  if (d > 0) parts.push(`${d} д.`);
  if (h > 0) parts.push(`${h} ч.`);
  if (m > 0) parts.push(`${m} мин.`);
  return parts.length ? parts.join(' ') + ' назад' : 'давно';
}

function processAndFilterItems_(items, filters) {
  if (!Array.isArray(items)) return [];
  const text = String(filters.FilterText || '').trim().toLowerCase();
  const idFilter = filters.MachineId != null ? String(filters.MachineId) : null;
  const start = filters.DateFrom ? new Date(filters.DateFrom + 'T00:00:00') : null;
  const end = filters.DateTo ? new Date(filters.DateTo + 'T23:59:59') : null;

  const filtered = items.filter((item) => {
    const isFailed = item.state_mask === 1;
    const isWarning = !isFailed && hasNoSalesIn48h_(item);
    const isWorking = !isFailed && !isWarning;

    // status switches
    let pass = (filters.showFailed && isFailed) || (filters.showWarning && isWarning) || (filters.showWorking && isWorking);
    if (!pass) return false;

    // id filter (support common keys)
    if (idFilter) {
      const itemId = item.id != null ? String(item.id) : (item.machine_id != null ? String(item.machine_id) : null);
      if (!itemId || itemId !== idFilter) return false;
    }

    // text filter in name/address
    if (text) {
      const name = String(item.name || '').toLowerCase();
      const addr = String(item.address || '').toLowerCase();
      if (!name.includes(text) && !addr.includes(text)) return false;
    }

    // date range by last sale
    if (start || end) {
      if (!item.last_sale) return false;
      const t = new Date(item.last_sale);
      if (Number.isNaN(t.getTime())) return false;
      if (start && t < start) return false;
      if (end && t > end) return false;
    }

    return true;
  });

  const processed = filtered.map((item) => {
    const isFailed = item.state_mask === 1;
    const isWarning = !isFailed && hasNoSalesIn48h_(item);
    let rowClass = '';
    if (isFailed) rowClass = 'table-danger';
    else if (isWarning) rowClass = 'table-warning';

    return {
      name: item.name || 'Неизвестный автомат',
      address: item.address || 'Адрес не указан',
      statusText: isFailed ? 'Нет питания' : 'В работе',
      dailySalesSum: ((item.daily_sales_sum || 0) / 100).toFixed(2),
      dailySalesCount: item.daily_sales_count || 0,
      lastSaleAgo: formatTimeAgo_(item.last_sale),
      state_mask: item.state_mask,
      last_sale: item.last_sale,
      rowClass,
    };
  });

  processed.sort((a, b) => {
    if (a.state_mask === 1 && b.state_mask !== 1) return -1;
    if (a.state_mask !== 1 && b.state_mask === 1) return 1;
    const dateA = a.last_sale ? new Date(a.last_sale) : new Date(0);
    const dateB = b.last_sale ? new Date(b.last_sale) : new Date(0);
    return dateA - dateB;
  });

  return processed;
}

async function getMachineData(filters) {
  if (filters.allowedMachineIds && filters.MachineId && !isAllowedId(filters.MachineId, filters.allowedMachineIds)) {
    return { success: true, items: [], total: 0 };
  }
  const url = `${API_BASE_URL}/machines?token=${encodeURIComponent(filters.token)}&Stat=true&ItemsOnPage=1000&ShowWorking=true&ShowWarning=true&ShowDisconnected=true`;
  const jsonData = await fetchApiData(url, 'Vendista API (machines)');
  let items = (jsonData && jsonData.items) ? jsonData.items : [];
  if (filters.allowedMachineIds) {
    items = filterItemsByAllowedMachineIds(items, filters.allowedMachineIds, 'id', 'machine_id', 'machineId');
  }
  const processedItems = processAndFilterItems_(items, filters || {});
  return { success: true, items: processedItems, total: processedItems.length };
}

module.exports = {
  getMachineData,
  syncMachines,
};
