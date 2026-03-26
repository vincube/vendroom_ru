const express = require('express');
const router = express.Router();
const salesService = require('../services/salesService');
const eventsService = require('../services/eventsService');
const refundsService = require('../services/refundsService');
const reportsService = require('../services/reportsService');
const warehouseService = require('../services/warehouseService');
const inventoryService = require('../services/inventoryService');
const { _vendistaApiFetch } = require('../services/vendista');
const db = require('../services/db');
const { createTenantAuthMiddleware } = require('../services/tenantContextService');
const agentProfileService = require('../services/agentProfileService');

const DEFAULT_PERIOD_DAYS = 30;
const tenantAuth = createTenantAuthMiddleware();

function toNumber(val) {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function resolvePeriod(body = {}) {
  const now = new Date();
  const dateTo = body.dateTo || body.DateTo || now.toISOString().slice(0, 10);
  const dateFrom =
    body.dateFrom ||
    body.DateFrom ||
    new Date(now.getTime() - DEFAULT_PERIOD_DAYS * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
  return { dateFrom, dateTo };
}

function parseMachineId(body = {}) {
  return toNumber(body.machineId || body.MachineId);
}

function sanitizeToken(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length ? trimmed : null;
}

function emitSecurityAudit(req) {
  if (!req.securityAudit || req.securityAudit.type !== 'owner_mismatch') return;
  const audit = {
    event: 'owner_mismatch',
    appUserId: req.securityAudit.appUserId,
    tokenOwnerId: req.securityAudit.tokenOwnerId,
    bodyOwnerId: req.securityAudit.bodyOwnerId,
    path: req.originalUrl,
    method: req.method,
    ip: req.ip
  };
  console.warn('[SECURITY_AUDIT]', JSON.stringify(audit));
}

async function fetchSalesSummary({ ownerId, dateFrom, dateTo, machineId }) {
  return salesService.fetchSalesSummary({ ownerId, dateFrom, dateTo, machineId });
}

async function fetchExpensesSummary({ ownerId, dateFrom, dateTo }) {
  const result = await warehouseService.getExpensesLog({
    ownerId,
    dateFrom,
    dateTo,
    pageNumber: 1,
    itemsPerPage: 500
  });
  const items = Array.isArray(result.items) ? result.items : [];
  const total = items.reduce((acc, row) => acc + Number(row.amount || 0), 0);
  const byCategory = {};
  items.forEach(row => {
    const key = (row.category || 'Без категории').trim();
    byCategory[key] = (byCategory[key] || 0) + Number(row.amount || 0);
  });
  return {
    total: total / 100,
    categories: Object.entries(byCategory).map(([name, cents]) => ({
      name,
      sum: cents / 100
    })),
    items: items.slice(0, 50).map(row => ({
      id: row.id,
      amount: Number(row.amount || 0) / 100,
      description: row.description,
      category: row.category,
      date: row.operation_date
    }))
  };
}

async function fetchWarehouseSummary(ownerId) {
  const summary = await warehouseService.getWarehouseSummary({ ownerId });
  const items = Array.isArray(summary.items) ? summary.items : [];
  let totalValue = 0;
  let totalUnits = 0;
  const enriched = items.map(item => {
    const qty = Number(item.on_hand_quantity || 0);
    const price = Number(item.last_cost_price || 0);
    totalUnits += qty;
    totalValue += qty * price;
    return {
      productId: item.product_id,
      name: item.product_name,
      quantity: qty,
      costPerItem: price / 100,
      value: (qty * price) / 100
    };
  });
  return {
    totalUnits,
    totalValue: totalValue / 100,
    products: enriched
  };
}

async function fetchInventoryByMachines({ ownerId, machineId, quantityLte }) {
  const filters = { ownerId };
  if (Number.isFinite(machineId)) filters.machineId = machineId;
  if (Number.isFinite(quantityLte)) filters.quantityLte = quantityLte;
  const rows = await inventoryService.getInventoryByMachine(filters);
  const asArray = Array.isArray(rows) ? rows : rows?.items || [];
  let totalQuantity = 0;
  let totalValue = 0;
  const machines = asArray.map(row => {
    const products = Array.isArray(row.products)
      ? row.products
      : typeof row.products === 'string'
        ? (() => { try { return JSON.parse(row.products); } catch (_) { return []; } })()
        : [];
    const machineQuantity = products.reduce((acc, prod) => acc + Number(prod.quantity || 0), 0);
    const machineValue = products.reduce((acc, prod) => {
      const qty = Number(prod.quantity || 0);
      const price = Number(prod.price || 0);
      return acc + qty * price;
    }, 0);
    totalQuantity += machineQuantity;
    totalValue += machineValue;
    return {
      machineId: row.machine_id,
      name: row.machine_name || row.machine_address || `Автомат ${row.machine_id}`,
      address: row.machine_address || null,
      quantity: machineQuantity,
      value: machineValue,
      allowedErrors: row.allowed_errors,
      uartSpeed: row.uart_speed,
      lastPacketTime: row.last_packet_time,
      products
    };
  });
  return {
    totalQuantity,
    totalValue,
    machineCount: machines.length,
    machines
  };
}

async function fetchMachineStatuses({ ownerId, token, thresholdMinutes = 30 }) {
  const thresholdMs = thresholdMinutes * 60 * 1000;
  const now = Date.now();
  if (token) {
    const apiRes = await _vendistaApiFetch('/machines', 'get', token, null, { ItemsOnPage: 1000, Stat: 'true' });
    if (apiRes && apiRes.success === false && apiRes.error) {
      throw new Error(apiRes.error);
    }
    const machines = Array.isArray(apiRes?.items) ? apiRes.items : Array.isArray(apiRes?.data) ? apiRes.data : [];
    const filtered = machines.filter(machine => {
      if (!ownerId) return true;
      const machineOwner = Number(machine.owner_id ?? machine.ownerId ?? machine.ownerID);
      if (!Number.isFinite(machineOwner)) {
        // API не вернул владельца — считаем, что автомат наш (Vendista чаще всего отдаёт только привязанные токену)
        return true;
      }
      return machineOwner === ownerId;
    });
    const statuses = filtered.map(machine => {
      const lastOnlineRaw = machine.last_online_time || machine.lastOnlineTime || machine.lastSaleAt || machine.last_sale_at;
      const lastOnlineMs = lastOnlineRaw ? new Date(lastOnlineRaw).getTime() : null;
      const state = typeof machine.state === 'string' ? machine.state.toLowerCase() : null;
      const stateId = Number(machine.state_id ?? machine.stateId);
      const stateMask = Number(machine.state_mask ?? machine.stateMask);
      let status = 'offline';
      if (state === 'online' || stateId === 1 || stateMask === 0) {
        status = 'online';
      } else if (lastOnlineMs && now - lastOnlineMs <= thresholdMs) {
        status = 'online';
      }
      return {
        machineId: machine.id,
        name: machine.name || machine.address || `Автомат ${machine.id}`,
        address: machine.address || null,
        terminalId: machine.terminal_id || machine.terminalId,
        status,
        state: machine.state || null,
        stateId: machine.state_id ?? machine.stateId ?? null,
        stateMask: machine.state_mask ?? machine.stateMask ?? null,
        lastOnlineTime: lastOnlineRaw || null,
        lastSaleTime: machine.last_sale || machine.last_sale_at || machine.lastSaleAt || null,
        ownerId: machine.owner_id || machine.ownerId || null
      };
    });
    const online = statuses.filter(s => s.status === 'online').length;
    return {
      total: statuses.length,
      online,
      offline: statuses.length - online,
      statuses
    };
  }

  const sql = `
    WITH last_sale AS (
      SELECT machine_id, MAX(sale_time) AS last_sale_time
      FROM sales
      WHERE owner_id = $1
      GROUP BY machine_id
    )
    SELECT
      m.id,
      COALESCE(m.address, m.name, 'Автомат ' || m.id::text) AS name,
      m.address,
      ms.last_packet_time,
      ms.allowed_errors,
      ms.uart_speed,
      ls.last_sale_time
    FROM machines m
    LEFT JOIN machine_status ms ON ms.machine_id = m.id
    LEFT JOIN last_sale ls ON ls.machine_id = m.id
    WHERE m.owner_id = $1
    ORDER BY name;
  `;
  const { rows } = await db.query(sql, [ownerId]);
  const statuses = rows.map(row => {
    const lastPacket = row.last_packet_time ? new Date(row.last_packet_time).getTime() : null;
    const status = lastPacket && now - lastPacket <= thresholdMs ? 'online' : 'offline';
    return {
      machineId: row.id,
      name: row.name,
      address: row.address,
      status,
      lastPacketTime: row.last_packet_time,
      lastSaleTime: row.last_sale_time,
      allowedErrors: row.allowed_errors,
      uartSpeed: row.uart_speed
    };
  });
  const onlineFallback = statuses.filter(s => s.status === 'online').length;
  return {
    total: statuses.length,
    online: onlineFallback,
    offline: statuses.length - onlineFallback,
    statuses
  };
}

async function fetchProfitabilitySummary({ ownerId, dateFrom, dateTo, machineId, productId, groupBy, includeLosses }) {
  const report = await reportsService.getProfitabilityReport({
    ownerId,
    dateFrom,
    dateTo,
    machineId,
    productId,
    groupBy: groupBy || 'detailed',
    includeLosses
  });
  const items = Array.isArray(report.items) ? report.items : [];
  const totalRow = items.find(item => item.is_total_row);
  const summary = totalRow
    ? {
        revenue: Number(totalRow.total_revenue_cents || 0) / 100,
        cost: Number(totalRow.total_cost_cents || 0) / 100,
        profit: Number(totalRow.total_profit_cents || 0) / 100,
        writeOffs: Number(totalRow.total_writeoff_cents || 0) / 100,
        expenses: Number(totalRow.total_expenses_cents || 0) / 100,
        quantity: Number(totalRow.total_quantity_sold || 0)
      }
    : null;
  const breakdown = items
    .filter(item => !item.is_total_row)
    .slice(0, 50)
    .map(item => ({
      machine: item.machine_name,
      product: item.product_name,
      revenue: Number(item.total_revenue_cents || 0) / 100,
      cost: Number(item.total_cost_cents || 0) / 100,
      profit: Number(item.total_profit_cents || 0) / 100,
      quantity: Number(item.total_quantity_sold || 0)
    }));
  return { summary, breakdown, groupBy: report.groupBy || 'detailed' };
}

function summarizeSalesLegacy(result) {
  if (!result || result.error) return { error: result?.error || 'Нет данных' };
  const total = Number(result.total_overall_sum || 0);
  const cash = Number(result.total_cash_sum || 0);
  const cashless = Number(result.total_cashless_sum || 0);
  const rows = Array.isArray(result.data) ? result.data : [];
  const sampleRows = rows.slice(0, Math.max(0, Math.min(5, rows.length - 1)));
  const simplified = sampleRows.map(row => ({
    label: String(row[0] || row[1] || 'Запись'),
    sum: Number(row[1] || 0),
    cash: Number(row[2] || 0),
    cashless: Number(row[3] || 0)
  }));
  return { total, cash, cashless, topRows: simplified };
}

function summarizeEventsLegacy(result) {
  if (!result || result.error) return { error: result?.error || 'Нет данных' };
  const totals = result.analytics?.totals || {};
  const topProducts = Array.isArray(result.analytics?.topProducts) ? result.analytics.topProducts.slice(0, 5) : [];
  const topEvents = Array.isArray(result.analytics?.eventTypes) ? result.analytics.eventTypes.slice(0, 5) : [];
  return {
    totals: {
      total: Number(totals.total || 0),
      cash: Number(totals.cash || 0),
      cashless: Number(totals.cashless || 0)
    },
    topProducts: topProducts.map(item => ({ name: item.name, count: item.count, sum: item.sum })),
    topEvents: topEvents.map(item => ({ name: item.name, count: item.count, sum: item.sum }))
  };
}

function summarizeRefundsLegacy(result) {
  if (!result || result.error) return { error: result?.error || 'Нет данных' };
  const rows = Array.isArray(result.data) ? result.data : [];
  const total = Number(result.total_overall_sum || 0);
  const lastOperations = rows.slice(0, Math.min(5, rows.length - 1)).map(row => ({
    date: row[0],
    machine: row[1],
    product: row[3],
    sum: Number(row[4] || 0),
    status: row[5]
  }));
  return {
    total,
    operationsCount: Math.max(0, rows.length - 1),
    lastOperations
  };
}

router.use(tenantAuth);

router.get('/profile', async (req, res) => {
  try {
    const ownerId = Number(req.tenant.ownerId);
    const profileState = await agentProfileService.getProfileByOwnerId(ownerId);
    return res.json({
      ownerId: profileState.ownerId,
      profile: profileState.profile,
      source: profileState.source,
      updatedByAppUserId: profileState.updatedByAppUserId,
      updatedAt: profileState.updatedAt
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Не удалось получить настройки агента' });
  }
});

router.put('/profile', async (req, res) => {
  try {
    const ownerId = Number(req.tenant.ownerId);
    const appUserId = Number(req.tenant.appUserId) || null;
    const patch = req.body && typeof req.body === 'object' ? req.body : {};
    const saved = await agentProfileService.saveProfileByOwnerId({
      ownerId,
      appUserId,
      profilePatch: patch
    });
    return res.json({
      ownerId: saved.ownerId,
      profile: saved.profile,
      source: saved.source,
      updatedByAppUserId: saved.updatedByAppUserId,
      updatedAt: saved.updatedAt
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Не удалось сохранить настройки агента' });
  }
});

router.post('/snapshot', async (req, res) => {
  const ownerId = req.tenant.ownerId;
  emitSecurityAudit(req);
  const { dateFrom, dateTo } = resolvePeriod(req.body);
  const machineId = parseMachineId(req.body);
  try {
    const [salesResult, eventsResult, refundsResult] = await Promise.allSettled([
      salesService.fetchDataFromApiSales({ ...req.body, ownerId }),
      eventsService.fetchDataFromApiEvents({ ...req.body, ownerId }),
      refundsService.fetchDataFromApiRefunds({ ...req.body, ownerId, isRefundsOnly: true })
    ]);
    const response = {
      fetchedAt: new Date().toISOString(),
      filters: { ownerId, dateFrom, dateTo, machineId },
      sales: salesResult.status === 'fulfilled' ? summarizeSalesLegacy(salesResult.value) : { error: salesResult.reason?.message || 'Ошибка продаж' },
      events: eventsResult.status === 'fulfilled' ? summarizeEventsLegacy(eventsResult.value) : { error: eventsResult.reason?.message || 'Ошибка событий' },
      refunds: refundsResult.status === 'fulfilled'
        ? summarizeRefundsLegacy(refundsResult.value)
        : { error: refundsResult.reason?.message || 'Ошибка возвратов' }
    };
    res.json(response);
  } catch (error) {
    res.status(500).json({ error: error.message || 'agent snapshot failed' });
  }
});

router.post('/sales', async (req, res) => {
  try {
    const ownerId = req.tenant.ownerId;
    emitSecurityAudit(req);
    const { dateFrom, dateTo } = resolvePeriod(req.body);
    const machineId = parseMachineId(req.body);
    const summary = await fetchSalesSummary({ ownerId, dateFrom, dateTo, machineId });
    res.json({ ownerId, period: { dateFrom, dateTo }, machineId, ...summary });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Не удалось получить данные по продажам' });
  }
});

router.post('/profitability', async (req, res) => {
  try {
    const ownerId = req.tenant.ownerId;
    emitSecurityAudit(req);
    const { dateFrom, dateTo } = resolvePeriod(req.body);
    const machineId = parseMachineId(req.body);
    const productId = toNumber(req.body.productId);
    const includeLosses = req.body.includeLosses === true || req.body.includeLosses === 1;
    const [data, totalExpensesCents] = await Promise.all([
      fetchProfitabilitySummary({ ownerId, dateFrom, dateTo, machineId, productId, groupBy: req.body.groupBy, includeLosses }),
      warehouseService.getExpensesTotal({ ownerId, dateFrom, dateTo })
    ]);
    res.json({
      ownerId,
      period: { dateFrom, dateTo },
      summary: data.summary,
      breakdown: data.breakdown,
      groupBy: data.groupBy,
      expenses: Number(totalExpensesCents || 0) / 100
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Не удалось получить отчет по прибыльности' });
  }
});

router.post('/expenses', async (req, res) => {
  try {
    const ownerId = req.tenant.ownerId;
    emitSecurityAudit(req);
    const { dateFrom, dateTo } = resolvePeriod(req.body);
    const data = await fetchExpensesSummary({ ownerId, dateFrom, dateTo });
    res.json({ ownerId, period: { dateFrom, dateTo }, ...data });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Не удалось получить список расходов' });
  }
});

router.post('/warehouse', async (req, res) => {
  try {
    const ownerId = req.tenant.ownerId;
    emitSecurityAudit(req);
    const summary = await fetchWarehouseSummary(ownerId);
    res.json({ ownerId, ...summary });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Не удалось получить данные склада' });
  }
});

router.post('/inventory/machines', async (req, res) => {
  try {
    const ownerId = req.tenant.ownerId;
    emitSecurityAudit(req);
    const machineId = parseMachineId(req.body);
    const quantityLte = toNumber(req.body.quantityLte);
    const data = await fetchInventoryByMachines({ ownerId, machineId, quantityLte });
    res.json({ ownerId, ...data });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Не удалось получить остатки в автоматах' });
  }
});

router.post('/machines/status', async (req, res) => {
  try {
    const ownerId = req.tenant.ownerId;
    emitSecurityAudit(req);
    const thresholdMinutes = toNumber(req.body.thresholdMinutes) || 30;
    const token = sanitizeToken(req.tenant.token);
    const data = await fetchMachineStatuses({ ownerId, token, thresholdMinutes });
    res.json({ ownerId, thresholdMinutes, ...data });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Не удалось получить статусы автоматов' });
  }
});

module.exports = router;
