const salesService = require('./salesService');
const reportsService = require('./reportsService');
const warehouseService = require('./warehouseService');
const inventoryService = require('./inventoryService');
const refundsService = require('./refundsService');
const db = require('./db');
const { _vendistaApiFetch } = require('./vendista');

const SELL_TYPE_LABELS = {
  1: 'Наличные',
  2: 'Безналичные',
  3: 'Кредит',
  4: 'Бонусы',
  87: 'Ошибка датчика (87)',
  88: 'Ошибка датчика (88)',
  89: 'Ошибка датчика (89)',
  90: 'Лимит времени (90)',
  91: 'Внесено больше (91)',
  97: 'Ошибка времени (97)',
  98: 'Ошибка времени (98)',
  99: 'Ошибка времени (99)'
};

function toNumber(val) {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function resolvePeriod(filters = {}, defaultDays = 30) {
  const now = new Date();
  const dateTo = filters.dateTo || now.toISOString().slice(0, 10);
  const dateFrom =
    filters.dateFrom ||
    new Date(now.getTime() - defaultDays * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
  return { dateFrom, dateTo };
}

async function salesSummary({ ownerId, filters = {} }) {
  const { dateFrom, dateTo } = resolvePeriod(filters);
  const machineId = toNumber(filters.machineId);
  const topProductsLimit = toNumber(filters.topProductsLimit) || 10;
  const summary = await salesService.fetchSalesSummary({
    ownerId,
    dateFrom,
    dateTo,
    machineId,
    topProductsLimit
  });
  return {
    period: { dateFrom, dateTo },
    ...summary
  };
}

async function profitabilitySummary({ ownerId, filters = {} }) {
  const { dateFrom, dateTo } = resolvePeriod(filters);
  const machineId = toNumber(filters.machineId);
  const productId = toNumber(filters.productId);
  const includeLosses = filters.includeLosses === true || filters.includeLosses === 1;

  const [report, totalExpensesCents] = await Promise.all([
    reportsService.getProfitabilityReport({
      ownerId,
      dateFrom,
      dateTo,
      machineId,
      productId,
      groupBy: filters.groupBy || 'detailed',
      includeLosses
    }),
    warehouseService.getExpensesTotal({ ownerId, dateFrom, dateTo })
  ]);

  const items = Array.isArray(report.items) ? report.items : [];
  const totalRow = items.find((item) => item.is_total_row);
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
    .filter((item) => !item.is_total_row)
    .slice(0, 50)
    .map((item) => ({
      machine: item.machine_name,
      product: item.product_name,
      revenue: Number(item.total_revenue_cents || 0) / 100,
      cost: Number(item.total_cost_cents || 0) / 100,
      profit: Number(item.total_profit_cents || 0) / 100,
      quantity: Number(item.total_quantity_sold || 0)
    }));

  return {
    period: { dateFrom, dateTo },
    summary,
    breakdown,
    groupBy: report.groupBy || 'detailed',
    expenses: Number(totalExpensesCents || 0) / 100
  };
}

async function expensesSummary({ ownerId, filters = {} }) {
  const { dateFrom, dateTo } = resolvePeriod(filters);
  const result = await warehouseService.getExpensesLog({
    ownerId,
    dateFrom,
    dateTo,
    pageNumber: 1,
    itemsPerPage: 500
  });
  const items = Array.isArray(result.items) ? result.items : [];
  const totalCents = items.reduce((acc, row) => acc + Number(row.amount || 0), 0);
  const byCategory = {};

  items.forEach((row) => {
    const key = (row.category || 'Без категории').trim();
    byCategory[key] = (byCategory[key] || 0) + Number(row.amount || 0);
  });

  return {
    period: { dateFrom, dateTo },
    total: totalCents / 100,
    categories: Object.entries(byCategory).map(([name, cents]) => ({
      name,
      sum: cents / 100
    })),
    items: items.slice(0, 50).map((row) => ({
      id: row.id,
      amount: Number(row.amount || 0) / 100,
      description: row.description,
      category: row.category,
      date: row.operation_date
    }))
  };
}

async function warehouseSummary({ ownerId }) {
  const summary = await warehouseService.getWarehouseSummary({ ownerId });
  const items = Array.isArray(summary.items) ? summary.items : [];
  let totalValue = 0;
  let totalUnits = 0;

  const products = items.map((item) => {
    const quantity = Number(item.on_hand_quantity || 0);
    const price = Number(item.last_cost_price || 0);
    totalUnits += quantity;
    totalValue += quantity * price;
    return {
      productId: item.product_id,
      name: item.product_name,
      quantity,
      costPerItem: price / 100,
      value: (quantity * price) / 100
    };
  });

  return {
    totalUnits,
    totalValue: totalValue / 100,
    products
  };
}

async function inventoryByMachines({ ownerId, filters = {} }) {
  const machineId = toNumber(filters.machineId);
  const quantityLte = toNumber(filters.quantityLte);
  const inventoryFilters = { ownerId };

  if (Number.isFinite(machineId)) inventoryFilters.machineId = machineId;
  if (Number.isFinite(quantityLte)) inventoryFilters.quantityLte = quantityLte;

  const rows = await inventoryService.getInventoryByMachine(inventoryFilters);
  const list = Array.isArray(rows) ? rows : rows?.items || [];

  let totalQuantity = 0;
  let totalValue = 0;

  const machines = list.map((row) => {
    const products = Array.isArray(row.products)
      ? row.products
      : typeof row.products === 'string'
        ? (() => {
            try {
              return JSON.parse(row.products);
            } catch (_) {
              return [];
            }
          })()
        : [];

    const machineQuantity = products.reduce((acc, product) => acc + Number(product.quantity || 0), 0);
    const machineValue = products.reduce((acc, product) => {
      const quantity = Number(product.quantity || 0);
      const price = Number(product.price || 0);
      return acc + quantity * price;
    }, 0);

    totalQuantity += machineQuantity;
    totalValue += machineValue;

    return {
      machineId: row.machine_id,
      name: row.machine_name || row.machine_address || `Автомат ${row.machine_id}`,
      address: row.machine_address || null,
      quantity: machineQuantity,
      value: machineValue,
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

async function machineStatuses({ ownerId, token, filters = {} }) {
  const thresholdMinutes = toNumber(filters.thresholdMinutes) || 30;
  const thresholdMs = thresholdMinutes * 60 * 1000;
  const now = Date.now();

  if (token) {
    const apiRes = await _vendistaApiFetch('/machines', 'get', token, null, {
      ItemsOnPage: 1000,
      Stat: 'true'
    });
    if (apiRes && apiRes.success === false && apiRes.error) {
      throw new Error(apiRes.error);
    }

    const machines = Array.isArray(apiRes?.items)
      ? apiRes.items
      : Array.isArray(apiRes?.data)
        ? apiRes.data
        : [];

    const filtered = machines.filter((machine) => {
      const machineOwner = Number(machine.owner_id ?? machine.ownerId ?? machine.ownerID);
      return !Number.isFinite(machineOwner) || machineOwner === ownerId;
    });

    const statuses = filtered.map((machine) => {
      const lastOnlineRaw =
        machine.last_online_time || machine.lastOnlineTime || machine.lastSaleAt || machine.last_sale_at;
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
        status,
        state: machine.state || null,
        lastOnlineTime: lastOnlineRaw || null,
        ownerId: machine.owner_id || machine.ownerId || null
      };
    });

    const online = statuses.filter((item) => item.status === 'online').length;
    return {
      thresholdMinutes,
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
      ls.last_sale_time
    FROM machines m
    LEFT JOIN machine_status ms ON ms.machine_id = m.id
    LEFT JOIN last_sale ls ON ls.machine_id = m.id
    WHERE m.owner_id = $1
    ORDER BY name;
  `;

  const { rows } = await db.query(sql, [ownerId]);
  const statuses = rows.map((row) => {
    const lastPacket = row.last_packet_time ? new Date(row.last_packet_time).getTime() : null;
    return {
      machineId: row.id,
      name: row.name,
      address: row.address,
      status: lastPacket && now - lastPacket <= thresholdMs ? 'online' : 'offline',
      lastPacketTime: row.last_packet_time,
      lastSaleTime: row.last_sale_time
    };
  });

  const online = statuses.filter((item) => item.status === 'online').length;
  return {
    thresholdMinutes,
    total: statuses.length,
    online,
    offline: statuses.length - online,
    statuses
  };
}

async function salesAnomalies({ ownerId, filters = {} }) {
  const { dateFrom, dateTo } = resolvePeriod(filters);
  const thresholdRub = Number.isFinite(Number(filters.priceThresholdRub))
    ? Number(filters.priceThresholdRub)
    : 10;
  const thresholdCents = Math.max(0, Math.round(thresholdRub * 100));
  const excludedSellTypes = Array.isArray(filters.excludedSellTypes)
    ? filters.excludedSellTypes
        .map((v) => Number(v))
        .filter((v) => Number.isInteger(v) && v >= 0 && v <= 99)
    : [];
  const excludedSet = new Set(excludedSellTypes);

  const sql = `
    SELECT
      s.id,
      s.sale_time,
      s.machine_id,
      COALESCE(s.machine_address, s.machine_name, 'Автомат ' || s.machine_id::text) AS machine_label,
      COALESCE(p.name, s.item_name, 'Товар') AS product_name,
      s.item_price_cents,
      s.sell_type,
      s.is_return,
      s.terminal_id
    FROM sales s
    LEFT JOIN products p ON p.vendista_item_id = s.item_id AND (p.owner_id = s.owner_id OR p.owner_id IS NULL)
    WHERE s.owner_id = $1
      AND s.sale_time::date >= $2::date
      AND s.sale_time::date <= $3::date
    ORDER BY s.sale_time ASC;
  `;

  const { rows } = await db.query(sql, [ownerId, dateFrom, dateTo]);
  const items = Array.isArray(rows) ? rows : [];
  const lowPriceCases = [];
  const nonStandardSellTypeCases = [];
  const spikeCases = [];
  let excludedByTypeCount = 0;

  const minuteBucket = new Map();
  items.forEach((row) => {
    const cents = Number(row.item_price_cents || 0);
    const isReturn = row.is_return === true;
    const sellType = Number(row.sell_type || 0);
    const saleTimeIso = row.sale_time ? new Date(row.sale_time).toISOString() : null;
    const caseItem = {
      id: Number(row.id),
      sale_time: saleTimeIso,
      machine: row.machine_label,
      machine_id: row.machine_id,
      product: row.product_name,
      price: cents / 100,
      sell_type: sellType,
      sell_type_label: SELL_TYPE_LABELS[sellType] || 'Нестандартный тип',
      is_return: isReturn,
      terminal_id: row.terminal_id
    };

    if (excludedSet.has(sellType)) {
      excludedByTypeCount += 1;
      return;
    }

    if (!isReturn && cents > 0 && cents < thresholdCents) {
      lowPriceCases.push(caseItem);
    }

    if (![1, 2, 3, 4].includes(sellType)) {
      nonStandardSellTypeCases.push(caseItem);
    }

    if (saleTimeIso) {
      const minuteKey = saleTimeIso.slice(0, 16);
      const spikeKey = `${minuteKey}|${row.machine_id}|${row.product_name}|${cents}`;
      const bucket = minuteBucket.get(spikeKey) || {
        minute: minuteKey,
        machine: row.machine_label,
        machine_id: row.machine_id,
        product: row.product_name,
        price: cents / 100,
        count: 0
      };
      bucket.count += 1;
      minuteBucket.set(spikeKey, bucket);
    }
  });

  minuteBucket.forEach((bucket) => {
    if (bucket.count >= 8) spikeCases.push(bucket);
  });
  spikeCases.sort((a, b) => b.count - a.count);

  return {
    period: { dateFrom, dateTo },
    thresholdRub,
    totalSalesInRange: items.length,
    excludedSellTypes,
    summary: {
      excludedByTypeCount,
      lowPriceCount: lowPriceCases.length,
      nonStandardSellTypeCount: nonStandardSellTypeCases.length,
      spikeCount: spikeCases.length
    },
    lowPriceCases,
    nonStandardSellTypeCases,
    spikeCases
  };
}

async function salesTypesBreakdown({ ownerId, filters = {} }) {
  const { dateFrom, dateTo } = resolvePeriod(filters);
  const sql = `
    SELECT
      sell_type,
      COUNT(*) AS total_count,
      COUNT(*) FILTER (WHERE is_return IS TRUE) AS return_count,
      SUM(CASE WHEN is_return IS TRUE THEN item_price_cents ELSE 0 END) AS return_sum_cents,
      COUNT(*) FILTER (WHERE is_return IS DISTINCT FROM TRUE) AS sale_count,
      SUM(CASE WHEN is_return IS DISTINCT FROM TRUE THEN item_price_cents ELSE 0 END) AS sale_sum_cents
    FROM sales
    WHERE owner_id = $1
      AND sale_time::date >= $2::date
      AND sale_time::date <= $3::date
    GROUP BY sell_type
    ORDER BY sell_type;
  `;
  const { rows } = await db.query(sql, [ownerId, dateFrom, dateTo]);
  const items = Array.isArray(rows) ? rows : [];

  const byType = items.map((row) => {
    const sellType = Number(row.sell_type || 0);
    return {
      sell_type: sellType,
      label: SELL_TYPE_LABELS[sellType] || 'Нестандартный тип',
      total_count: Number(row.total_count || 0),
      return_count: Number(row.return_count || 0),
      return_sum: Number(row.return_sum_cents || 0) / 100,
      sale_count: Number(row.sale_count || 0),
      sale_sum: Number(row.sale_sum_cents || 0) / 100
    };
  });

  const totals = byType.reduce((acc, row) => {
    acc.total_count += Number(row.total_count || 0);
    acc.return_count += Number(row.return_count || 0);
    acc.return_sum += Number(row.return_sum || 0);
    acc.sale_count += Number(row.sale_count || 0);
    acc.sale_sum += Number(row.sale_sum || 0);
    return acc;
  }, {
    total_count: 0,
    return_count: 0,
    return_sum: 0,
    sale_count: 0,
    sale_sum: 0
  });

  return {
    period: { dateFrom, dateTo },
    byType,
    totals
  };
}

async function bankRefundsSummary({ ownerId, token, filters = {} }) {
  const { dateFrom, dateTo } = resolvePeriod(filters);
  const isRefundsOnly = filters.isRefundsOnly !== false;
  const payload = {
    token,
    ownerId,
    DateFrom: dateFrom,
    DateTo: dateTo,
    isRefundsOnly
  };

  const result = await refundsService.fetchDataFromApiRefunds(payload);
  const rows = Array.isArray(result?.data) ? result.data : [];
  const bodyRows = rows.filter((row) => Array.isArray(row) && String(row[0] || '').toUpperCase() !== 'ИТОГО');
  const total = Number(result?.total_overall_sum || 0);
  const successCount = bodyRows.filter((row) => String(row[5] || '').toLowerCase().includes('успеш')).length;
  const failedCount = Math.max(0, bodyRows.length - successCount);
  const operations = bodyRows.map((row) => ({
    date: row[0] || null,
    terminal: row[1] || null,
    address: row[2] || null,
    product: row[3] || null,
    sum: Number(String(row[4] || '0').replace(/\s/g, '').replace(',', '.')) || 0,
    status: row[5] || null,
    card: row[6] || null,
    responseCode: row[7] || null
  }));

  return {
    period: { dateFrom, dateTo },
    isRefundsOnly,
    total,
    operationsCount: bodyRows.length,
    successCount,
    failedCount,
    operations,
    lastOperations: operations.slice(0, 20)
  };
}

async function incassationsSummary({ ownerId, filters = {} }) {
  const { dateFrom, dateTo } = resolvePeriod(filters);
  const sql = `
    SELECT
      i.id,
      i.machine_id,
      i.terminal_id,
      i.user_id,
      i.incassation_time,
      COALESCE(m.address, m.name, 'Автомат ' || i.machine_id::text) AS machine_label
    FROM incassations i
    LEFT JOIN machines m ON m.id = i.machine_id
    WHERE i.owner_id = $1
      AND i.incassation_time::date >= $2::date
      AND i.incassation_time::date <= $3::date
    ORDER BY i.incassation_time DESC
    LIMIT 500;
  `;
  const { rows } = await db.query(sql, [ownerId, dateFrom, dateTo]);
  const items = Array.isArray(rows) ? rows : [];

  const byMachine = new Map();
  items.forEach((row) => {
    const key = String(row.machine_id || '0');
    const prev = byMachine.get(key) || {
      machineId: row.machine_id,
      machine: row.machine_label || `Автомат ${row.machine_id}`,
      count: 0,
      lastIncassationTime: null
    };
    prev.count += 1;
    if (!prev.lastIncassationTime || String(row.incassation_time) > String(prev.lastIncassationTime)) {
      prev.lastIncassationTime = row.incassation_time;
    }
    byMachine.set(key, prev);
  });

  return {
    period: { dateFrom, dateTo },
    total: items.length,
    byMachine: Array.from(byMachine.values()).sort((a, b) => Number(b.count || 0) - Number(a.count || 0)),
    items: items.slice(0, 100).map((row) => ({
      id: row.id,
      machineId: row.machine_id,
      machine: row.machine_label,
      terminalId: row.terminal_id,
      userId: row.user_id,
      incassationTime: row.incassation_time
    }))
  };
}

const TOOL_HANDLERS = {
  sales: salesSummary,
  sales_anomalies: salesAnomalies,
  sales_types_breakdown: salesTypesBreakdown,
  bank_refunds: bankRefundsSummary,
  profitability: profitabilitySummary,
  expenses: expensesSummary,
  incassations: incassationsSummary,
  warehouse: warehouseSummary,
  inventory_machines: inventoryByMachines,
  machine_status: machineStatuses
};

function selectToolsForPrompt(prompt) {
  const text = String(prompt || '').toLowerCase();
  const selected = [];

  const add = (name) => {
    if (!selected.includes(name)) selected.push(name);
  };

  if (/продаж|выручк|оборот|sales|реализац|доход/.test(text)) add('sales');
  if (/товар|продукт|ассортимент|номенклатур|позиц|sku/.test(text)) add('sales');
  if (/(за|с)\s*\d{1,2}[./-]\d{1,2}([./-]\d{2,4})?/.test(text)) add('sales');
  if (/с\s*\d{1,2}[./-]\d{1,2}([./-]\d{2,4})?\s*по\s*\d{1,2}[./-]\d{1,2}([./-]\d{2,4})?/.test(text)) add('sales');
  if (/(с начала года|за год|этот месяц|прошлый месяц|прошлый год|сравн|динамик)/.test(text)) add('sales');
  if (/(аномал|странн|подозрит|менее\s*\d+|ниже\s*\d+|<\s*\d+)/.test(text)) add('sales_anomalies');
  if (/(возврат|refund|банк.*возврат|ошибк.*(датчик|врем)|датчик.*ошиб|ошибки?\s+за|sell[_\s-]*type|типы?\s*продаж|бонус|кредит)/.test(text)) {
    add('sales_types_breakdown');
  }
  if (/(банк|эквайр|транзакц|refund|возврат)/.test(text)) add('bank_refunds');
  if (/прибыл|марж|profit|убыт|p&l|pnl|рентаб/.test(text)) add('profitability');
  if (/расход|expense|затрат/.test(text)) add('expenses');
  if (/инкасс|инкасс|incass/.test(text)) add('incassations');
  if (/склад|остатк|warehouse/.test(text)) add('warehouse');
  if (/автомат|machine|статус/.test(text)) add('machine_status');
  if (/(остатк.*автомат|inventory|во всех автоматах|в автоматах|сумм[ауы].*товар.*автомат|на какую сумму.*автомат)/.test(text)) {
    add('inventory_machines');
  }

  return selected.slice(0, 3);
}

async function executeTool({ toolName, ownerId, token, filters }) {
  const handler = TOOL_HANDLERS[toolName];
  if (!handler) {
    throw new Error(`Unknown tool: ${toolName}`);
  }
  return handler({ ownerId, token, filters });
}

module.exports = {
  executeTool,
  selectToolsForPrompt,
  TOOL_HANDLERS
};
