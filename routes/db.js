const express = require('express');
const router = express.Router();
const { query, getPool } = require('../services/db');
const { resolveOwnerId } = require('../services/ownerResolver');
const { resolveMachineAccess } = require('../services/machineAccessService');

function parseIntOrNull(v) {
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? null : n;
}

function parsePositiveLimit(v, fallback = 15, max = 5000) {
  const n = parseIntOrNull(v);
  if (!n || n < 1) return fallback;
  return Math.min(n, max);
}

function parseTokenFromHeaders(headers = {}) {
  const auth = String(headers.authorization || '').trim();
  if (auth) {
    const m = /^Bearer\s+(.+)$/i.exec(auth);
    if (m && m[1]) return m[1].trim();
    return auth;
  }
  const xToken = String(headers['x-auth-token'] || '').trim();
  return xToken || '';
}

async function resolveAuthorizedOwner(req, source = {}) {
  const token =
    (typeof source.token === 'string' && source.token.trim()) ||
    (typeof req.query?.token === 'string' && req.query.token.trim()) ||
    parseTokenFromHeaders(req.headers);

  const ownerId = await resolveOwnerId({ token });
  const ownerFromPayload = parseIntOrNull(source.ownerId ?? source.owner_id ?? req.query?.ownerId);

  if (ownerFromPayload && ownerFromPayload !== ownerId) {
    const err = new Error('owner_mismatch');
    err.statusCode = 403;
    throw err;
  }

  return { ownerId, token };
}

function parseSellTypes(raw) {
  if (!raw) return null;
  const arr = Array.isArray(raw) ? raw : [raw];
  const expanded = [];
  for (const rawValue of arr) {
    const v = String(rawValue || '').trim().toLowerCase();
    if (!v || v === 'all') continue;
    if (v === 'errors_time') {
      expanded.push(97, 98, 99);
      continue;
    }
    if (v === 'errors_sensor') {
      expanded.push(87, 88, 89);
      continue;
    }
    const n = parseInt(v, 10);
    if (!Number.isNaN(n)) expanded.push(n);
  }
  return expanded.length ? expanded : null;
}

function buildSalesWhere({ ownerId, dateFrom, dateTo, machineId, divisionId, isReturn, sellTypes, filterText, allowedMachineIds }) {
  const where = [];
  const vals = [];

  vals.push(ownerId);
  where.push(`owner_id = $${vals.length}`);

  if (dateFrom) {
    vals.push(dateFrom);
    where.push(`sale_time >= $${vals.length}::date`);
  }
  if (dateTo) {
    vals.push(dateTo);
    where.push(`sale_time < ($${vals.length}::date + interval '1 day')`);
  }
  const normalizedAllowedMachineIds = Array.isArray(allowedMachineIds)
    ? allowedMachineIds.map(parseIntOrNull).filter((v) => v != null)
    : null;

  if (machineId != null) {
    if (normalizedAllowedMachineIds && !normalizedAllowedMachineIds.includes(machineId)) {
      where.push('1 = 0');
    } else {
      vals.push(machineId);
      where.push(`machine_id = $${vals.length}`);
    }
  } else if (normalizedAllowedMachineIds) {
    if (!normalizedAllowedMachineIds.length) {
      where.push('1 = 0');
    } else {
      vals.push(normalizedAllowedMachineIds);
      where.push(`machine_id = ANY($${vals.length})`);
    }
  }
  if (divisionId != null) {
    vals.push(divisionId);
    where.push(`division_id = $${vals.length}`);
  }
  if (isReturn) where.push('is_return = true');
  if (sellTypes && sellTypes.length) {
    vals.push(sellTypes);
    where.push(`sell_type = ANY($${vals.length})`);
  }
  if (filterText) {
    vals.push(`%${String(filterText).toLowerCase()}%`);
    where.push(`(lower(item_name) like $${vals.length} or lower(machine_address) like $${vals.length})`);
  }

  return {
    vals,
    whereSql: where.length ? `WHERE ${where.join(' AND ')}` : ''
  };
}

function toRub(v) {
  return (Number(v) || 0) / 100.0;
}

router.post('/salesList', async (req, res) => {
  try {
    if (!getPool()) return res.status(503).json({ error: 'db_unconfigured' });

    const p = req.body || {};
    const { ownerId } = await resolveAuthorizedOwner(req, p);
    const access = await resolveMachineAccess({ ownerId, payload: p, headers: req.headers });

    const dateFrom = p.DateFrom ? String(p.DateFrom) : null;
    const dateTo = p.DateTo ? String(p.DateTo) : null;
    const machineId = parseIntOrNull(p.MachineId);
    const divisionId = parseIntOrNull(p.DivisionId);
    const isReturn = p.IsReturn === true;
    const filterText = (p.FilterText || '').trim();
    const sellTypes = parseSellTypes(p.SellTypes);
    const grouping = !!p.Grouping;
    const groupByDate = !!p.GroupByDate;
    const includeAnalytics = p.IncludeAnalytics !== false && p.includeAnalytics !== false;

    const itemsOnPage = parseIntOrNull(p.ItemsOnPage) || 100;
    const pageNumber = parseIntOrNull(p.PageNumber) || 1;
    const offset = (pageNumber - 1) * itemsOnPage;

    const { vals, whereSql } = buildSalesWhere({
      ownerId,
      dateFrom,
      dateTo,
      machineId,
      divisionId,
      isReturn,
      sellTypes,
      filterText,
      allowedMachineIds: access.enabled ? access.allowedMachineIds : null
    });
    const graphSalesTypes = [1, 2];
    const { vals: graphVals, whereSql: graphWhereSql } = buildSalesWhere({
      ownerId,
      dateFrom,
      dateTo,
      machineId,
      divisionId,
      isReturn,
      sellTypes: graphSalesTypes,
      filterText,
      allowedMachineIds: access.enabled ? access.allowedMachineIds : null
    });

    let analytics = null;
    if (includeAnalytics) {
      const analyticsSql = `
        SELECT
          SUM(CASE WHEN is_return = false THEN item_price_cents ELSE 0 END) as total_sum,
          COUNT(CASE WHEN is_return = false THEN 1 ELSE NULL END) as total_count,
          SUM(CASE WHEN is_return = false AND sell_type = 1 THEN item_price_cents ELSE 0 END) as cash_sum,
          COUNT(CASE WHEN is_return = false AND sell_type = 1 THEN 1 ELSE NULL END) as cash_count,
          SUM(CASE WHEN is_return = false AND sell_type = 2 THEN item_price_cents ELSE 0 END) as cashless_sum,
          COUNT(CASE WHEN is_return = false AND sell_type = 2 THEN 1 ELSE NULL END) as cashless_count,
          SUM(CASE WHEN is_return = false AND sell_type = 3 THEN item_price_cents ELSE 0 END) as credit_sum,
          COUNT(CASE WHEN is_return = false AND sell_type = 3 THEN 1 ELSE NULL END) as credit_count,
          SUM(CASE WHEN is_return = false AND sell_type = 4 THEN item_price_cents ELSE 0 END) as bonus_sum,
          COUNT(CASE WHEN is_return = false AND sell_type = 4 THEN 1 ELSE NULL END) as bonus_count,
          SUM(CASE WHEN is_return = true THEN item_price_cents ELSE 0 END) as return_sum,
          COUNT(CASE WHEN is_return = true THEN 1 ELSE NULL END) as return_count,

          COUNT(CASE WHEN sell_type = 99 THEN 1 ELSE NULL END) as error_99_count,
          COUNT(CASE WHEN sell_type = 98 THEN 1 ELSE NULL END) as error_98_count,
          COUNT(CASE WHEN sell_type = 97 THEN 1 ELSE NULL END) as error_97_count,
          COUNT(CASE WHEN sell_type = 89 THEN 1 ELSE NULL END) as error_89_count,
          COUNT(CASE WHEN sell_type = 88 THEN 1 ELSE NULL END) as error_88_count,
          COUNT(CASE WHEN sell_type = 87 THEN 1 ELSE NULL END) as error_87_count,
          SUM(CASE WHEN sell_type = 90 THEN item_price_cents ELSE 0 END) as error_90_sum,
          COUNT(CASE WHEN sell_type = 90 THEN 1 ELSE NULL END) as error_90_count,
          SUM(CASE WHEN sell_type = 91 THEN item_price_cents ELSE 0 END) as error_91_sum,
          COUNT(CASE WHEN sell_type = 91 THEN 1 ELSE NULL END) as error_91_count
        FROM sales ${whereSql}
      `;

      const topProductsSql = `
        SELECT item_name, COUNT(*) as count, SUM(item_price_cents) as sum
        FROM sales ${whereSql ? `${whereSql} AND` : 'WHERE'} is_return = false AND item_name IS NOT NULL AND sell_type IN (1, 2, 4)
        GROUP BY item_name
        ORDER BY sum DESC
        LIMIT 20
      `;

      const [analyticsResult, topProductsResult] = await Promise.all([
        query(analyticsSql, vals),
        query(topProductsSql, vals)
      ]);

      const a = analyticsResult.rows[0] || {};
      analytics = {
        totals: {
          total_sum: toRub(a.total_sum),
          total_count: parseInt(a.total_count, 10) || 0,
          cash_sum: toRub(a.cash_sum),
          cash_count: parseInt(a.cash_count, 10) || 0,
          cashless_sum: toRub(a.cashless_sum),
          cashless_count: parseInt(a.cashless_count, 10) || 0,
          credit_sum: toRub(a.credit_sum),
          credit_count: parseInt(a.credit_count, 10) || 0,
          bonus_sum: toRub(a.bonus_sum),
          bonus_count: parseInt(a.bonus_count, 10) || 0,
          return_sum: toRub(a.return_sum),
          return_count: parseInt(a.return_count, 10) || 0,
          error_99_count: parseInt(a.error_99_count, 10) || 0,
          error_98_count: parseInt(a.error_98_count, 10) || 0,
          error_97_count: parseInt(a.error_97_count, 10) || 0,
          error_89_count: parseInt(a.error_89_count, 10) || 0,
          error_88_count: parseInt(a.error_88_count, 10) || 0,
          error_87_count: parseInt(a.error_87_count, 10) || 0,
          error_90_sum: toRub(a.error_90_sum),
          error_90_count: parseInt(a.error_90_count, 10) || 0,
          error_91_sum: toRub(a.error_91_sum),
          error_91_count: parseInt(a.error_91_count, 10) || 0
        },
        topProducts: (topProductsResult.rows || []).map(r => ({
          name: r.item_name,
          count: parseInt(r.count, 10) || 0,
          sum: toRub(r.sum)
        }))
      };
    }

    if (groupByDate) {
      const sql = `
        SELECT
          to_char(date_trunc('day', sale_time), 'DD.MM.YYYY') as sale_date,
          SUM(CASE WHEN is_return = false THEN item_price_cents ELSE 0 END)/100.0 as realization_sum
        FROM sales
        ${whereSql}
        GROUP BY date_trunc('day', sale_time)
        ORDER BY date_trunc('day', sale_time) DESC
      `;
      const r = await query(sql, vals);
      const headers = ['Дата', 'Реализация'];
      const data = r.rows.map(row => [
        row.sale_date || '',
        (parseFloat(row.realization_sum) || 0).toLocaleString('ru-RU', { minimumFractionDigits: 0 })
      ]);
      return res.json({
        headers,
        data,
        analytics,
        total_overall_sum: analytics?.totals?.total_sum ?? null,
        items_count: data.length,
        page_number: 1,
        items_per_page: data.length || 1
      });
    }

    if (grouping) {
      const sql = `
        SELECT machine_address as address, COUNT(*) as cnt, SUM(item_price_cents)/100.0 as sum
        FROM sales
        ${whereSql}
        GROUP BY machine_address
        ORDER BY sum DESC
      `;
      const r = await query(sql, vals);
      const headers = ['Адрес', 'Количество', 'Сумма'];
      const data = r.rows.map(row => [
        row.address || '',
        parseInt(row.cnt, 10) || 0,
        (parseFloat(row.sum) || 0).toLocaleString('ru-RU', { minimumFractionDigits: 0 })
      ]);
      return res.json({
        headers,
        data,
        analytics,
        total_overall_sum: analytics?.totals?.total_sum ?? null,
        items_count: data.length,
        page_number: 1,
        items_per_page: data.length || 1
      });
    }

    const countSql = `SELECT COUNT(*) as total_count FROM sales ${whereSql}`;
    const dataSql = `
      SELECT sale_time, machine_name, machine_address, item_name, sell_type, item_price_cents, is_return
      FROM sales
      ${whereSql}
      ORDER BY sale_time DESC
      LIMIT $${vals.length + 1} OFFSET $${vals.length + 2}
    `;

    const [countResult, dataResult] = await Promise.all([
      query(countSql, vals),
      query(dataSql, [...vals, itemsOnPage, offset])
    ]);
    const totalItems = parseInt(countResult.rows[0].total_count, 10) || 0;

    const displayHeaders = ['Дата/время', 'Автомат', 'Адрес', 'Товар', 'Тип', 'Сумма'];
    const sellTypeMapping = {
      1: 'Наличные',
      2: 'Безналичные',
      3: 'Кредит',
      4: 'Бонусы',
      99: 'Ошибка времени',
      98: 'Ошибка времени',
      97: 'Ошибка времени',
      89: 'Ошибка датчика',
      88: 'Ошибка датчика',
      87: 'Ошибка датчика',
      90: 'Лимит времени',
      91: 'Внесено больше'
    };
    const data = [];
    const rowClasses = [];
    for (const row of dataResult.rows) {
      const sum = (parseInt(row.item_price_cents, 10) || 0) / 100.0;
      let dt = '';
      if (row.sale_time) {
        const d = new Date(row.sale_time);
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        const hours = String(d.getHours()).padStart(2, '0');
        const minutes = String(d.getMinutes()).padStart(2, '0');
        const seconds = String(d.getSeconds()).padStart(2, '0');
        dt = `${day}.${month}.${year} ${hours}:${minutes}:${seconds}`;
      }

      let rowClass = '';
      const errorSensorTypes = [87, 88, 89];
      const errorTimeTypes = [97, 98, 99];
      const warningTypes = [3, 4, 90, 91];

      if (row.is_return || errorSensorTypes.includes(row.sell_type) || errorTimeTypes.includes(row.sell_type)) rowClass = 'table-danger';
      else if (warningTypes.includes(row.sell_type)) rowClass = 'table-warning';
      rowClasses.push(rowClass);

      data.push([
        dt,
        row.machine_name || '',
        row.machine_address || '',
        row.item_name || '',
        sellTypeMapping[row.sell_type] || String(row.sell_type),
        sum.toLocaleString('ru-RU', { minimumFractionDigits: 0 })
      ]);
    }

    return res.json({
      headers: displayHeaders,
      data,
      rowClasses,
      analytics,
      total_overall_sum: analytics?.totals?.total_sum ?? null,
      items_count: totalItems,
      page_number: pageNumber,
      items_per_page: itemsOnPage
    });
  } catch (e) {
    const status = e?.statusCode || 500;
    console.error('POST /api/db/salesList', e);
    res.status(status).json({ error: e.message });
  }
});

router.post('/overview', async (req, res) => {
  try {
    if (!getPool()) return res.status(503).json({ error: 'db_unconfigured' });

    const p = req.body || {};
    const { ownerId } = await resolveAuthorizedOwner(req, p);
    const access = await resolveMachineAccess({ ownerId, payload: p, headers: req.headers });

    const dateFrom = p.DateFrom ? String(p.DateFrom) : null;
    const dateTo = p.DateTo ? String(p.DateTo) : null;
    const machineId = parseIntOrNull(p.MachineId);
    const divisionId = parseIntOrNull(p.DivisionId);
    const isReturn = p.IsReturn === true;
    const filterText = (p.FilterText || '').trim();
    const sellTypes = parseSellTypes(p.SellTypes);
    const topMachinesLimit = parsePositiveLimit(p.TopMachinesLimit ?? p.topMachinesLimit, 15, 5000);
    const topProductsLimit = parsePositiveLimit(p.TopProductsLimit ?? p.topProductsLimit, 15, 5000);

    const { vals, whereSql } = buildSalesWhere({
      ownerId,
      dateFrom,
      dateTo,
      machineId,
      divisionId,
      isReturn,
      sellTypes,
      filterText,
      allowedMachineIds: access.enabled ? access.allowedMachineIds : null
    });
    const { vals: graphVals, whereSql: graphWhereSql } = buildSalesWhere({
      ownerId,
      dateFrom,
      dateTo,
      machineId,
      divisionId,
      isReturn,
      sellTypes: [1, 2],
      filterText,
      allowedMachineIds: access.enabled ? access.allowedMachineIds : null
    });

    const totalsSql = `
      SELECT
        SUM(CASE WHEN is_return = false THEN item_price_cents ELSE 0 END) AS total_sum_cents,
        COUNT(CASE WHEN is_return = false THEN 1 ELSE NULL END) AS total_count,
        SUM(CASE WHEN is_return = false AND sell_type = 1 THEN item_price_cents ELSE 0 END) AS cash_sum_cents,
        SUM(CASE WHEN is_return = false AND sell_type = 2 THEN item_price_cents ELSE 0 END) AS cashless_sum_cents,
        SUM(CASE WHEN is_return = true THEN item_price_cents ELSE 0 END) AS return_sum_cents
      FROM sales
      ${whereSql}
    `;

    const activeMachinesSql = `
      SELECT COUNT(DISTINCT machine_id) AS active_count
      FROM sales
      ${whereSql ? `${whereSql} AND` : 'WHERE'} machine_id IS NOT NULL
    `;

    const dailySql = `
      SELECT date_trunc('day', sale_time)::date AS sale_day,
             SUM(CASE WHEN is_return = false THEN item_price_cents ELSE 0 END) AS revenue_cents
      FROM sales
      ${graphWhereSql}
      GROUP BY 1
      ORDER BY 1 ASC
    `;

    const hourlySql = `
      SELECT EXTRACT(HOUR FROM sale_time)::int AS sale_hour,
             SUM(CASE WHEN is_return = false THEN item_price_cents ELSE 0 END) AS revenue_cents
      FROM sales
      ${graphWhereSql}
      GROUP BY 1
      ORDER BY 1 ASC
    `;

    const weekdaySql = `
      SELECT EXTRACT(ISODOW FROM sale_time)::int AS iso_weekday,
             SUM(CASE WHEN is_return = false THEN item_price_cents ELSE 0 END) AS revenue_cents
      FROM sales
      ${graphWhereSql}
      GROUP BY 1
      ORDER BY 1 ASC
    `;

    const topMachinesSql = `
      SELECT
        machine_id,
        MAX(NULLIF(machine_name, '')) AS machine_name,
        MAX(NULLIF(machine_address, '')) AS machine_address,
        COUNT(CASE WHEN is_return = false THEN 1 ELSE NULL END) AS sales_count,
        SUM(CASE WHEN is_return = false THEN item_price_cents ELSE 0 END) AS revenue_cents
      FROM sales
      ${graphWhereSql ? `${graphWhereSql} AND` : 'WHERE'} machine_id IS NOT NULL
      GROUP BY machine_id
      ORDER BY revenue_cents DESC NULLS LAST
      LIMIT $${graphVals.length + 1}
    `;

    const topProductsSql = `
      SELECT
        COALESCE(NULLIF(item_name, ''), 'Неизвестный товар') AS product_name,
        COUNT(*) AS sales_count,
        SUM(item_price_cents) AS revenue_cents
      FROM sales
      ${graphWhereSql ? `${graphWhereSql} AND` : 'WHERE'} is_return = false AND item_name IS NOT NULL
      GROUP BY 1
      ORDER BY revenue_cents DESC NULLS LAST
      LIMIT $${graphVals.length + 1}
    `;

    const allowedMachineIds = access.enabled ? access.allowedMachineIds : null;
    const totalMachinesSql = machineId != null
      ? Promise.resolve({ rows: [{ total_count: 1 }] })
      : allowedMachineIds
        ? (allowedMachineIds.length
          ? query('SELECT COUNT(*) AS total_count FROM machines WHERE owner_id = $1 AND id = ANY($2)', [ownerId, allowedMachineIds])
          : Promise.resolve({ rows: [{ total_count: 0 }] }))
        : query('SELECT COUNT(*) AS total_count FROM machines WHERE owner_id = $1', [ownerId]);

    const fallbackTotalMachinesSql = machineId != null
      ? Promise.resolve({ rows: [{ total_count: 1 }] })
      : allowedMachineIds
        ? (allowedMachineIds.length
          ? query('SELECT COUNT(DISTINCT machine_id) AS total_count FROM sales WHERE owner_id = $1 AND machine_id = ANY($2)', [ownerId, allowedMachineIds])
          : Promise.resolve({ rows: [{ total_count: 0 }] }))
        : query('SELECT COUNT(DISTINCT machine_id) AS total_count FROM sales WHERE owner_id = $1 AND machine_id IS NOT NULL', [ownerId]);

    const [
      totalsRes,
      activeRes,
      dailyRes,
      hourlyRes,
      weekdayRes,
      topMachinesRes,
      topProductsRes,
      totalMachinesRes,
      fallbackTotalMachinesRes
    ] = await Promise.all([
      query(totalsSql, vals),
      query(activeMachinesSql, vals),
      query(dailySql, graphVals),
      query(hourlySql, graphVals),
      query(weekdaySql, graphVals),
      query(topMachinesSql, [...graphVals, topMachinesLimit]),
      query(topProductsSql, [...graphVals, topProductsLimit]),
      totalMachinesSql,
      fallbackTotalMachinesSql
    ]);

    const totals = totalsRes.rows[0] || {};
    const totalSum = toRub(totals.total_sum_cents);
    const cashSum = toRub(totals.cash_sum_cents);
    const cashlessSum = toRub(totals.cashless_sum_cents);
    const returnSum = toRub(totals.return_sum_cents);
    const totalCount = parseInt(totals.total_count, 10) || 0;
    const knownSum = cashSum + cashlessSum;
    const otherSum = Math.max(0, totalSum - knownSum);
    const totalDisplay = knownSum > 0 ? knownSum : totalSum;
    const avgCheck = totalCount > 0 ? totalDisplay / totalCount : 0;

    let activeCount = parseInt(activeRes.rows[0]?.active_count, 10) || 0;
    let totalMachines = parseInt(totalMachinesRes.rows[0]?.total_count, 10) || 0;
    if (!totalMachines) totalMachines = parseInt(fallbackTotalMachinesRes.rows[0]?.total_count, 10) || 0;
    if (machineId != null) {
      totalMachines = 1;
      activeCount = activeCount > 0 ? 1 : 0;
    }
    const activePct = totalMachines > 0 ? Math.round((activeCount / totalMachines) * 100) : 0;

    const daily = (dailyRes.rows || []).map(r => ({
      date: r.sale_day,
      revenue: toRub(r.revenue_cents)
    }));

    const hourlyMap = {};
    for (let i = 0; i < 24; i++) hourlyMap[i] = 0;
    for (const row of hourlyRes.rows || []) {
      const h = parseInt(row.sale_hour, 10);
      if (!Number.isNaN(h) && h >= 0 && h <= 23) hourlyMap[h] = toRub(row.revenue_cents);
    }
    const hourly = Object.keys(hourlyMap).map(h => ({ hour: parseInt(h, 10), revenue: hourlyMap[h] }));

    const weekdayMap = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
    for (const row of weekdayRes.rows || []) {
      const d = parseInt(row.iso_weekday, 10);
      if (!Number.isNaN(d) && d >= 1 && d <= 7) weekdayMap[d] = toRub(row.revenue_cents);
    }
    const weekday = Object.keys(weekdayMap).map(d => ({ isoWeekday: parseInt(d, 10), revenue: weekdayMap[d] }));

    const topMachines = (topMachinesRes.rows || []).map(r => ({
      machine_id: parseInt(r.machine_id, 10),
      machine_name: r.machine_name || '',
      machine_address: r.machine_address || '',
      sales_count: parseInt(r.sales_count, 10) || 0,
      revenue: toRub(r.revenue_cents)
    }));

    const topProducts = (topProductsRes.rows || []).map(r => ({
      product_name: r.product_name || 'Неизвестный товар',
      sales_count: parseInt(r.sales_count, 10) || 0,
      revenue: toRub(r.revenue_cents)
    }));

    return res.json({
      owner_id: ownerId,
      filters: {
        date_from: dateFrom,
        date_to: dateTo,
        machine_id: machineId,
        division_id: divisionId,
        filter_text: filterText || null
      },
      totals: {
        total: totalSum,
        total_display: totalDisplay,
        cash: cashSum,
        cashless: cashlessSum,
        other: otherSum,
        returns: returnSum,
        count: totalCount,
        avg_check: avgCheck
      },
      machines: {
        active: activeCount,
        total: totalMachines,
        active_percent: activePct
      },
      series: {
        daily,
        hourly,
        weekday
      },
      topMachines,
      topProducts,
      updated_at: new Date().toISOString()
    });
  } catch (e) {
    const status = e?.statusCode || 500;
    console.error('POST /api/db/overview', e);
    return res.status(status).json({ error: e.message });
  }
});

router.get('/sales/latest-timestamp', async (req, res) => {
  try {
    if (!getPool()) return res.status(503).json({ error: 'db_unconfigured' });
    const { ownerId } = await resolveAuthorizedOwner(req, req.query || {});
    const access = await resolveMachineAccess({ ownerId, query: req.query || {}, headers: req.headers });
    let result;
    if (access.enabled) {
      if (!access.allowedMachineIds.length) {
        result = { rows: [{ latest_time: null }] };
      } else {
        result = await query(
          'SELECT MAX(sale_time) as latest_time FROM sales WHERE owner_id = $1 AND machine_id = ANY($2)',
          [ownerId, access.allowedMachineIds]
        );
      }
    } else {
      result = await query('SELECT MAX(sale_time) as latest_time FROM sales WHERE owner_id = $1', [ownerId]);
    }
    const latestTime = result.rows[0]?.latest_time || null;
    return res.json({ latest_time: latestTime });
  } catch (e) {
    const status = e?.statusCode || 500;
    console.error('GET /api/db/sales/latest-timestamp', e);
    return res.status(status).json({ error: e.message });
  }
});

module.exports = router;
