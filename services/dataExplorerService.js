const { query } = require('./db');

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

const SELL_TYPE_PRESETS = {
  cash: [1],
  нал: [1],
  nal: [1],
  cashless: [2],
  card: [2],
  безнал: [2],
  beznal: [2],
  credit: [3],
  bonus: [4],
  bonuses: [4],
  errors: [87, 88, 89, 97, 98, 99],
  errors_time: [97, 98, 99],
  errors_sensor: [87, 88, 89],
  service: [90, 91],
  error: [87, 88, 89, 97, 98, 99]
};

const PRODUCT_NAME_EXPR = "COALESCE(p.name, s.item_name, 'Товар')";
const MACHINE_NAME_EXPR = "COALESCE(s.machine_name, m.name, 'Автомат ' || s.machine_id::text)";
const MACHINE_ADDRESS_EXPR = "COALESCE(s.machine_address, m.address)";

function applyCoreSalesFilters(builder, filters, options = {}) {
  const { productNameColumns } = options;
  applyDateRange(builder, 's.sale_time', filters.dateFrom, filters.dateTo);
  applyInFilter(builder, 's.machine_id', filters.machineIds);
  if (filters.divisionId != null) builder.addWhere(`s.division_id = ${builder.addParam(filters.divisionId)}`);
  if (filters.terminalIds && filters.terminalIds.length) {
    applyInFilter(builder, 's.terminal_id', filters.terminalIds, { caseInsensitive: true });
  }
  if (filters.sellTypes && filters.sellTypes.length) {
    applyInFilter(builder, 's.sell_type', filters.sellTypes);
  }
  if (filters.isReturn === true) builder.addWhere('s.is_return = TRUE');
  else if (filters.isReturn === false) builder.addWhere('s.is_return IS DISTINCT FROM TRUE');
  else if (filters.includeReturns === false) builder.addWhere('s.is_return IS DISTINCT FROM TRUE');
  if (filters.productIds && filters.productIds.length) {
    applyInFilter(builder, 's.item_id', filters.productIds);
  }
  if (typeof filters.minAmountCents === 'number') {
    builder.addWhere(`s.item_price_cents >= ${builder.addParam(filters.minAmountCents)}`);
  }
  if (typeof filters.maxAmountCents === 'number') {
    builder.addWhere(`s.item_price_cents <= ${builder.addParam(filters.maxAmountCents)}`);
  }
  if (filters.productName && productNameColumns && productNameColumns.length) {
    applyTextSearch(builder, productNameColumns, filters.productName);
  }
}

const RESOURCE_DEFINITIONS = {
  sales: {
    alias: 's',
    from: `
      sales s
      LEFT JOIN products p ON p.vendista_item_id = s.item_id AND (p.owner_id = s.owner_id OR p.owner_id IS NULL)
      LEFT JOIN machines m ON m.id = s.machine_id AND m.owner_id = s.owner_id
    `,
    select: [
      's.id',
      's.sale_time',
      's.machine_id',
      'COALESCE(s.machine_name, m.name) AS machine_name',
      'COALESCE(s.machine_address, m.address) AS machine_address',
      's.item_id',
      'COALESCE(p.name, s.item_name) AS product_name',
      's.item_price_cents',
      's.sell_type',
      's.is_return',
      's.division_id',
      's.terminal_id'
    ],
    defaultOrder: 's.sale_time DESC',
    allowedSorts: {
      sale_time: 's.sale_time',
      machine_name: 'COALESCE(s.machine_name, m.name)',
      machine_id: 's.machine_id',
      product_name: 'COALESCE(p.name, s.item_name)',
      amount: 's.item_price_cents'
    },
    searchColumns: [
      'COALESCE(p.name, s.item_name)',
      'COALESCE(s.machine_name, m.name)',
      'COALESCE(s.machine_address, m.address)'
    ],
    productNameColumns: ['COALESCE(p.name, s.item_name)'],
    machineNameColumns: ['COALESCE(s.machine_name, m.name)', 'COALESCE(s.machine_address, m.address)'],
    metrics: [
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE THEN s.item_price_cents ELSE 0 END) AS revenue_cents`,
      `SUM(CASE WHEN s.is_return THEN s.item_price_cents ELSE 0 END) AS return_cents`,
      `COUNT(*) FILTER (WHERE s.is_return IS DISTINCT FROM TRUE) AS sale_count`,
      `COUNT(*) FILTER (WHERE s.is_return) AS return_count`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE AND s.sell_type = 1 THEN s.item_price_cents ELSE 0 END) AS cash_cents`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE AND s.sell_type = 2 THEN s.item_price_cents ELSE 0 END) AS cashless_cents`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE AND s.sell_type = 3 THEN s.item_price_cents ELSE 0 END) AS credit_cents`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE AND s.sell_type = 4 THEN s.item_price_cents ELSE 0 END) AS bonus_cents`
    ],
    transformMetrics: row => ({
      total_revenue: centsToRub(row.revenue_cents),
      total_returns: centsToRub(row.return_cents),
      sale_count: Number(row.sale_count || 0),
      return_count: Number(row.return_count || 0),
      cash: centsToRub(row.cash_cents),
      cashless: centsToRub(row.cashless_cents),
      credit: centsToRub(row.credit_cents),
      bonus: centsToRub(row.bonus_cents)
    }),
    transformRow: row => {
      const priceCents = Number(row.item_price_cents || 0);
      return {
        id: Number(row.id),
        sale_time: row.sale_time,
        machine_id: row.machine_id,
        machine_name: row.machine_name,
        machine_address: row.machine_address,
        item_id: row.item_id,
        product_name: row.product_name,
        item_price_cents: priceCents,
        item_price: centsToRub(priceCents),
        sell_type: row.sell_type,
        sell_type_label: SELL_TYPE_LABELS[row.sell_type] || 'Другой',
        is_return: row.is_return === true,
        division_id: row.division_id,
        terminal_id: row.terminal_id
      };
    },
    applyFilters(builder, filters) {
      applyCoreSalesFilters(builder, filters, { productNameColumns: this.productNameColumns });
      if (filters.machineName && this.machineNameColumns) {
        applyTextSearch(builder, this.machineNameColumns, filters.machineName);
      }
    }
  },
  'sales_products': {
    alias: 's',
    from: `
      sales s
      LEFT JOIN products p ON p.vendista_item_id = s.item_id AND (p.owner_id = s.owner_id OR p.owner_id IS NULL)
    `,
    select: [
      `${PRODUCT_NAME_EXPR} AS product_name`,
      's.item_id',
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE THEN 1 ELSE 0 END) AS sale_count`,
      `SUM(CASE WHEN s.is_return THEN 1 ELSE 0 END) AS return_count`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE THEN s.item_price_cents ELSE 0 END) AS revenue_cents`,
      `SUM(CASE WHEN s.is_return THEN s.item_price_cents ELSE 0 END) AS return_cents`
    ],
    groupBy: `GROUP BY ${PRODUCT_NAME_EXPR}, s.item_id`,
    defaultOrder: 'revenue_cents DESC',
    allowedSorts: {
      revenue: 'revenue_cents',
      product_name: 'product_name',
      sale_count: 'sale_count'
    },
    searchColumns: [PRODUCT_NAME_EXPR],
    productNameColumns: [PRODUCT_NAME_EXPR],
    metrics: [
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE THEN s.item_price_cents ELSE 0 END) AS total_revenue_cents`,
      `SUM(CASE WHEN s.is_return THEN s.item_price_cents ELSE 0 END) AS total_return_cents`,
      `COUNT(*) FILTER (WHERE s.is_return IS DISTINCT FROM TRUE) AS total_sale_count`,
      `COUNT(*) FILTER (WHERE s.is_return) AS total_return_count`
    ],
    transformMetrics: row => ({
      total_revenue: centsToRub(row.total_revenue_cents),
      total_returns: centsToRub(row.total_return_cents),
      sale_count: Number(row.total_sale_count || 0),
      return_count: Number(row.total_return_count || 0)
    }),
    transformRow: row => ({
      product_name: row.product_name || 'Товар',
      item_id: row.item_id,
      sale_count: Number(row.sale_count || 0),
      return_count: Number(row.return_count || 0),
      revenue: centsToRub(row.revenue_cents),
      returns: centsToRub(row.return_cents)
    }),
    applyFilters(builder, filters) {
      applyCoreSalesFilters(builder, filters, { productNameColumns: this.productNameColumns });
    }
  },
  'sales_machines': {
    alias: 's',
    from: `
      sales s
      LEFT JOIN products p ON p.vendista_item_id = s.item_id AND (p.owner_id = s.owner_id OR p.owner_id IS NULL)
      LEFT JOIN machines m ON m.id = s.machine_id AND m.owner_id = s.owner_id
    `,
    select: [
      's.machine_id',
      `${MACHINE_NAME_EXPR} AS machine_name`,
      `${MACHINE_ADDRESS_EXPR} AS machine_address`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE THEN 1 ELSE 0 END) AS sale_count`,
      `SUM(CASE WHEN s.is_return THEN 1 ELSE 0 END) AS return_count`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE THEN s.item_price_cents ELSE 0 END) AS revenue_cents`,
      `SUM(CASE WHEN s.is_return THEN s.item_price_cents ELSE 0 END) AS return_cents`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE AND s.sell_type = 1 THEN s.item_price_cents ELSE 0 END) AS cash_cents`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE AND s.sell_type = 2 THEN s.item_price_cents ELSE 0 END) AS cashless_cents`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE AND s.sell_type = 3 THEN s.item_price_cents ELSE 0 END) AS credit_cents`,
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE AND s.sell_type = 4 THEN s.item_price_cents ELSE 0 END) AS bonus_cents`
    ],
    groupBy: `GROUP BY s.machine_id, ${MACHINE_NAME_EXPR}, ${MACHINE_ADDRESS_EXPR}`,
    defaultOrder: 'revenue_cents DESC',
    allowedSorts: {
      revenue: 'revenue_cents',
      sale_count: 'sale_count',
      machine_name: 'machine_name'
    },
    searchColumns: [MACHINE_NAME_EXPR, MACHINE_ADDRESS_EXPR, PRODUCT_NAME_EXPR],
    machineNameColumns: [MACHINE_NAME_EXPR, MACHINE_ADDRESS_EXPR],
    productNameColumns: [PRODUCT_NAME_EXPR],
    metrics: [
      `SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE THEN s.item_price_cents ELSE 0 END) AS total_revenue_cents`,
      `SUM(CASE WHEN s.is_return THEN s.item_price_cents ELSE 0 END) AS total_return_cents`,
      `COUNT(*) FILTER (WHERE s.is_return IS DISTINCT FROM TRUE) AS total_sale_count`,
      `COUNT(*) FILTER (WHERE s.is_return) AS total_return_count`
    ],
    transformMetrics: row => ({
      total_revenue: centsToRub(row.total_revenue_cents),
      total_returns: centsToRub(row.total_return_cents),
      sale_count: Number(row.total_sale_count || 0),
      return_count: Number(row.total_return_count || 0)
    }),
    transformRow: row => ({
      machine_id: row.machine_id,
      machine_name: row.machine_name,
      machine_address: row.machine_address,
      sale_count: Number(row.sale_count || 0),
      return_count: Number(row.return_count || 0),
      revenue: centsToRub(row.revenue_cents),
      returns: centsToRub(row.return_cents),
      cash: centsToRub(row.cash_cents),
      cashless: centsToRub(row.cashless_cents),
      credit: centsToRub(row.credit_cents),
      bonus: centsToRub(row.bonus_cents)
    }),
    applyFilters(builder, filters) {
      applyCoreSalesFilters(builder, filters, { productNameColumns: this.productNameColumns });
      if (filters.machineName && this.machineNameColumns) {
        applyTextSearch(builder, this.machineNameColumns, filters.machineName);
      }
    }
  },
  stock_log: {
    alias: 'sl',
    from: `
      stock_log sl
      JOIN products p ON p.id = sl.product_id
      LEFT JOIN machines m ON m.id = sl.related_machine_id AND m.owner_id = sl.owner_id
    `,
    select: [
      'sl.id',
      'sl.operation_date',
      'sl.movement_type',
      'sl.quantity_change',
      'sl.cost_price_per_item',
      'sl.product_id',
      'p.name AS product_name',
      'sl.related_machine_id',
      'm.name AS machine_name',
      'm.address AS machine_address',
      'sl.comment'
    ],
    defaultOrder: 'sl.operation_date DESC',
    allowedSorts: {
      operation_date: 'sl.operation_date',
      product_name: 'p.name',
      movement_type: 'sl.movement_type',
      machine_id: 'sl.related_machine_id'
    },
    searchColumns: ['p.name', 'sl.comment', 'm.name', 'm.address'],
    productNameColumns: ['p.name'],
    metrics: [
      'SUM(sl.quantity_change) AS net_quantity',
      'SUM(sl.quantity_change * sl.cost_price_per_item) AS net_value_cents'
    ],
    transformMetrics: row => ({
      net_quantity: Number(row.net_quantity || 0),
      net_value: centsToRub(row.net_value_cents)
    }),
    transformRow: row => {
      const qty = Number(row.quantity_change || 0);
      const costCents = Number(row.cost_price_per_item || 0);
      const movementValueCents = qty * costCents;
      return {
        id: Number(row.id),
        operation_date: row.operation_date,
        movement_type: row.movement_type,
        quantity_change: qty,
        cost_price_per_item_cents: costCents,
        cost_price_per_item: centsToRub(costCents),
        movement_value_cents: movementValueCents,
        movement_value: centsToRub(movementValueCents),
        product_id: row.product_id,
        product_name: row.product_name,
        related_machine_id: row.related_machine_id,
        machine_name: row.machine_name,
        machine_address: row.machine_address,
        comment: row.comment
      };
    },
    applyFilters(builder, filters) {
      applyDateRange(builder, 'sl.operation_date', filters.dateFrom, filters.dateTo);
      if (filters.movementTypes && filters.movementTypes.length) {
        const normalized = filters.movementTypes.map(v => v.toUpperCase());
        applyInFilter(builder, 'UPPER(sl.movement_type)', normalized, { rawColumn: true });
      }
      applyInFilter(builder, 'sl.related_machine_id', filters.machineIds);
      applyInFilter(builder, 'sl.product_id', filters.productIds);
      if (typeof filters.minQuantity === 'number') {
        builder.addWhere(`sl.quantity_change >= ${builder.addParam(filters.minQuantity)}`);
      }
      if (typeof filters.maxQuantity === 'number') {
        builder.addWhere(`sl.quantity_change <= ${builder.addParam(filters.maxQuantity)}`);
      }
      if (filters.productName && this.productNameColumns) {
        applyTextSearch(builder, this.productNameColumns, filters.productName);
      }
    }
  },
  inventory: {
    alias: 'inv',
    from: `
      inventory inv
      JOIN products p ON p.id = inv.product_id
      LEFT JOIN machines m ON m.id = inv.machine_id AND m.owner_id = inv.owner_id
    `,
    select: [
      'inv.machine_id',
      'm.name AS machine_name',
      'm.address AS machine_address',
      'inv.product_id',
      'p.name AS product_name',
      'inv.quantity',
      'inv.price',
      'inv.error_code',
      'inv.updated_at'
    ],
    defaultOrder: 'm.name ASC, p.name ASC',
    allowedSorts: {
      machine_id: 'inv.machine_id',
      machine_name: 'm.name',
      product_name: 'p.name',
      quantity: 'inv.quantity',
      price: 'inv.price',
      updated_at: 'inv.updated_at'
    },
    searchColumns: ['p.name', 'm.name', 'm.address'],
    productNameColumns: ['p.name'],
    machineNameColumns: ['m.name', 'm.address'],
    metrics: [
      'SUM(inv.quantity) AS total_quantity',
      'SUM(inv.quantity * inv.price) AS total_value_rubles_raw',
      'COUNT(DISTINCT inv.machine_id) AS machine_count'
    ],
    transformMetrics: row => ({
      total_quantity: Number(row.total_quantity || 0),
      total_value_rub: Number(row.total_value_rubles_raw || 0),
      machine_count: Number(row.machine_count || 0)
    }),
    transformRow: row => {
      const qty = Number(row.quantity || 0);
      const priceRubles = Number(row.price || 0);
      const valueRubles = qty * priceRubles;
      return {
        machine_id: row.machine_id,
        machine_name: row.machine_name,
        machine_address: row.machine_address,
        product_id: row.product_id,
        product_name: row.product_name,
        quantity: qty,
        price: priceRubles,
        value: valueRubles,
        error_code: row.error_code,
        updated_at: row.updated_at
      };
    },
    applyFilters(builder, filters) {
      applyInFilter(builder, 'inv.machine_id', filters.machineIds);
      applyInFilter(builder, 'inv.product_id', filters.productIds);
      if (typeof filters.minQuantity === 'number') {
        builder.addWhere(`inv.quantity >= ${builder.addParam(filters.minQuantity)}`);
      }
      if (typeof filters.maxQuantity === 'number') {
        builder.addWhere(`inv.quantity <= ${builder.addParam(filters.maxQuantity)}`);
      }
      if (typeof filters.priceMinCents === 'number') {
        // Фильтр приходит в копейках, а в базе рубли. Делим на 100.
        builder.addWhere(`inv.price >= ${builder.addParam(filters.priceMinCents / 100)}`);
      }
      if (typeof filters.priceMaxCents === 'number') {
        builder.addWhere(`inv.price <= ${builder.addParam(filters.priceMaxCents / 100)}`);
      }
      if (filters.errorCodes && filters.errorCodes.length) {
        applyInFilter(builder, 'inv.error_code', filters.errorCodes);
      }
      if (filters.productName && this.productNameColumns) {
        applyTextSearch(builder, this.productNameColumns, filters.productName);
      }
      if (filters.machineName && this.machineNameColumns) {
        applyTextSearch(builder, this.machineNameColumns, filters.machineName);
      }
    }
  },
  warehouse_value: {
    alias: 'sl',
    from: 'stock_log sl',
    select: ['1'],
    defaultOrder: '',
    allowedSorts: {},
    metrics: [],
    transformRow: () => [],
    applyFilters: () => {}
  },
  load_summary: {
    alias: 'sl',
    from: 'stock_log sl',
    select: ['1'],
    allowedSorts: {},
    metrics: [],
    transformRow: () => [],
    applyFilters: () => {}
  },
  return_summary: {
    alias: 'sl',
    from: 'stock_log sl',
    select: ['1'],
    allowedSorts: {},
    metrics: [],
    transformRow: () => [],
    applyFilters: () => {}
  },
  inventory_log: {
    alias: 'il',
    from: `
      inventory_log il
      JOIN products p ON p.id = il.product_id
      LEFT JOIN machines m ON m.id = il.machine_id AND m.owner_id = il.owner_id
    `,
    select: [
      'il.id',
      'il.timestamp',
      'il.change_type',
      'il.quantity_change',
      'il.machine_id',
      'il.product_id',
      'p.name AS product_name',
      'il.reason',
      'il.related_sale_id',
      'il.user_id',
      'm.name AS machine_name',
      'm.address AS machine_address'
    ],
    defaultOrder: 'il.timestamp DESC',
    allowedSorts: {
      timestamp: 'il.timestamp',
      machine_id: 'il.machine_id',
      product_name: 'p.name',
      change_type: 'il.change_type'
    },
    searchColumns: ['p.name', 'il.reason', 'm.name', 'm.address'],
    productNameColumns: ['p.name'],
    metrics: [
      'SUM(il.quantity_change) AS net_quantity',
      'COUNT(*) AS records_count'
    ],
    transformMetrics: row => ({
      net_quantity: Number(row.net_quantity || 0),
      records_count: Number(row.records_count || 0)
    }),
    transformRow: row => ({
      id: Number(row.id),
      timestamp: row.timestamp,
      change_type: row.change_type,
      quantity_change: Number(row.quantity_change || 0),
      machine_id: row.machine_id,
      machine_name: row.machine_name,
      machine_address: row.machine_address,
      product_id: row.product_id,
      product_name: row.product_name,
      reason: row.reason,
      related_sale_id: row.related_sale_id,
      user_id: row.user_id
    }),
    applyFilters(builder, filters) {
      applyDateRange(builder, 'il.timestamp', filters.dateFrom, filters.dateTo);
      if (filters.changeTypes && filters.changeTypes.length) {
        const normalized = filters.changeTypes.map(v => v.toUpperCase());
        applyInFilter(builder, 'UPPER(il.change_type)', normalized, { rawColumn: true });
      }
      applyInFilter(builder, 'il.machine_id', filters.machineIds);
      applyInFilter(builder, 'il.product_id', filters.productIds);
      applyInFilter(builder, 'il.user_id', filters.userIds);
      if (filters.productName && this.productNameColumns) {
        applyTextSearch(builder, this.productNameColumns, filters.productName);
      }
    }
  },
  expenses: {
    alias: 'e',
    from: 'expenses e',
    select: [
      'e.id',
      'e.operation_date',
      'e.expense_time',
      'e.amount',
      'e.category',
      'e.description',
      'e.user_id'
    ],
    defaultOrder: 'e.operation_date DESC',
    allowedSorts: {
      operation_date: 'e.operation_date',
      amount: 'e.amount',
      category: 'e.category'
    },
    searchColumns: ['e.description', 'e.category'],
    metrics: [
      'SUM(e.amount) AS total_amount_cents',
      'COUNT(*) AS record_count'
    ],
    transformMetrics: row => ({
      total_amount: centsToRub(row.total_amount_cents),
      record_count: Number(row.record_count || 0)
    }),
    transformRow: row => ({
      id: Number(row.id),
      operation_date: row.operation_date,
      expense_time: row.expense_time,
      amount_cents: Number(row.amount || 0),
      amount: centsToRub(row.amount),
      category: row.category,
      description: row.description,
      user_id: row.user_id
    }),
    applyFilters(builder, filters) {
      applyDateRange(builder, 'e.operation_date', filters.dateFrom, filters.dateTo);
      if (filters.categories && filters.categories.length) {
        const lowered = filters.categories.map(v => v.toLowerCase());
        applyInFilter(builder, 'LOWER(e.category)', lowered, { rawColumn: true });
      }
      if (typeof filters.minAmountCents === 'number') {
        builder.addWhere(`e.amount >= ${builder.addParam(filters.minAmountCents)}`);
      }
      if (typeof filters.maxAmountCents === 'number') {
        builder.addWhere(`e.amount <= ${builder.addParam(filters.maxAmountCents)}`);
      }
    }
  },
  incassations: {
    alias: 'ic',
    from: `
      incassations ic
      LEFT JOIN machines m ON m.id = ic.machine_id AND m.owner_id = ic.owner_id
    `,
    select: [
      'ic.id',
      'ic.incassation_time',
      'ic.machine_id',
      'ic.terminal_id',
      'ic.user_id',
      'm.name AS machine_name',
      'm.address AS machine_address'
    ],
    defaultOrder: 'ic.incassation_time DESC',
    allowedSorts: {
      incassation_time: 'ic.incassation_time',
      machine_id: 'ic.machine_id',
      terminal_id: 'ic.terminal_id'
    },
    searchColumns: ['m.name', 'm.address'],
    metrics: [
      'COUNT(*) AS record_count',
      'MAX(ic.incassation_time) AS last_incassation'
    ],
    transformMetrics: row => ({
      record_count: Number(row.record_count || 0),
      last_incassation: row.last_incassation
    }),
    transformRow: row => ({
      id: Number(row.id),
      incassation_time: row.incassation_time,
      machine_id: row.machine_id,
      machine_name: row.machine_name,
      machine_address: row.machine_address,
      terminal_id: row.terminal_id,
      user_id: row.user_id
    }),
    applyFilters(builder, filters) {
      applyDateRange(builder, 'ic.incassation_time', filters.dateFrom, filters.dateTo);
      applyInFilter(builder, 'ic.machine_id', filters.machineIds);
      if (filters.terminalIds && filters.terminalIds.length) {
        const numeric = filters.terminalIds
          .map(v => Number(v))
          .filter(v => Number.isInteger(v));
        if (numeric.length) applyInFilter(builder, 'ic.terminal_id', numeric);
      }
      applyInFilter(builder, 'ic.user_id', filters.userIds);
      if (filters.machineName) {
        applyTextSearch(builder, ['m.name', 'm.address'], filters.machineName);
      }
    }
  }
};

async function queryResource({ resource, ownerId, filters, pagination, order }) {
  if (resource === 'warehouse_value') {
    const valueRow = await queryWarehouseValue(ownerId);
    return {
      resource,
      ownerId,
      metrics: valueRow,
      filters: { ownerId }
    };
  }
  if (resource === 'load_summary') {
    const summary = await queryMovementSummary(ownerId, filters, 'LOAD_TO_MACHINE');
    return {
      resource,
      ownerId,
      filters: {
        movementType: 'LOAD_TO_MACHINE',
        limit: filters.limit || 10,
        dateFrom: filters.dateFrom || null,
        dateTo: filters.dateTo || null,
        machineName: filters.machineName || null,
        productName: filters.productName || null
      },
      items: summary
    };
  }
  if (resource === 'return_summary') {
    const summary = await queryMovementSummary(ownerId, filters, 'RETURN_FROM_MACHINE');
    return {
      resource,
      ownerId,
      filters: {
        movementType: 'RETURN_FROM_MACHINE',
        limit: filters.limit || 10,
        dateFrom: filters.dateFrom || null,
        dateTo: filters.dateTo || null,
        machineName: filters.machineName || null,
        productName: filters.productName || null
      },
      items: summary
    };
  }
  if (!Number.isInteger(ownerId) || ownerId <= 0) {
    const err = new Error('Некорректный ownerId');
    err.statusCode = 400;
    throw err;
  }
  const definition = RESOURCE_DEFINITIONS[resource];
  const builder = createBuilder(definition.alias, ownerId);
  if (typeof definition.applyFilters === 'function') {
    definition.applyFilters(builder, filters);
  }
  if (filters.search && definition.searchColumns) {
    applyTextSearch(builder, definition.searchColumns, filters.search);
  }
  const whereSql = builder.where.length ? `WHERE ${builder.where.join(' AND ')}` : '';
  const groupByClause = definition.groupBy ? ` ${definition.groupBy}` : '';
  const baseFrom = definition.from;
  const paginationInfo = normalizePagination(pagination, definition);
  const orderClause = resolveOrderClause(definition, order);

  const paramsForWhere = builder.params.slice();

  const dataPromise = filters.metricsOnly
    ? Promise.resolve(null)
    : query(
        `SELECT ${definition.select.join(',\n               ')}
           FROM ${baseFrom}
         ${whereSql}
         ${groupByClause}
         ${orderClause}
         LIMIT $${paramsForWhere.length + 1}
         OFFSET $${paramsForWhere.length + 2}`,
        paramsForWhere.concat([paginationInfo.perPage, paginationInfo.offset])
      );

  const countPromise = filters.metricsOnly
    ? Promise.resolve(null)
    : definition.groupBy
      ? query(
          `SELECT COUNT(*) AS total_count
             FROM (
              SELECT 1
                FROM ${baseFrom}
              ${whereSql}
              ${definition.groupBy}
            ) grouped_count`,
          paramsForWhere
        )
      : query(
          `SELECT COUNT(*) AS total_count
             FROM ${baseFrom}
           ${whereSql}`,
          paramsForWhere
        );

  const metricsPromise = definition.metrics
    ? query(
        `SELECT ${definition.metrics.join(',\n               ')}
           FROM ${baseFrom}
         ${whereSql}`,
        paramsForWhere
      )
    : Promise.resolve(null);

  const [dataResult, countResult, metricsResult] = await Promise.all([dataPromise, countPromise, metricsPromise]);
  const rows = dataResult?.rows || [];
  const totalItems = countResult?.rows?.[0]?.total_count ? Number(countResult.rows[0].total_count) : (filters.metricsOnly ? 0 : rows.length);
  const processedRows = filters.metricsOnly
    ? []
    : (typeof definition.transformRow === 'function'
        ? rows.map(row => definition.transformRow(row))
        : rows);
  const metrics = metricsResult?.rows?.length && typeof definition.transformMetrics === 'function'
    ? definition.transformMetrics(metricsResult.rows[0])
    : metricsResult?.rows?.[0] || null;

  return {
    resource,
    ownerId,
    appliedFilters: pickAppliedFilters(filters),
    pagination: {
      page: paginationInfo.page,
      perPage: paginationInfo.perPage,
      offset: paginationInfo.offset,
      returned: processedRows.length
    },
    totalItems,
    metrics,
    items: processedRows
  };
}

function normalizeFilters(input = {}) {
  const filters = {};
  const pick = (...keys) => pickFirst(input, keys);

  filters.dateFrom = normalizeDateValue(pick('dateFrom', 'DateFrom', 'from'));
  filters.dateTo = normalizeDateValue(pick('dateTo', 'DateTo', 'to'));
  filters.machineIds = parseNumberList(pick('machineIds', 'MachineIds', 'machineId', 'MachineId'));
  filters.productIds = parseNumberList(pick('productIds', 'ProductIds', 'productId', 'ProductId', 'itemId', 'ItemId'));
  filters.userIds = parseNumberList(pick('userIds', 'UserIds', 'userId', 'UserId'));
  filters.divisionId = parseInteger(pick('divisionId', 'DivisionId'));
  filters.sellTypes = parseSellTypes(pick('sellTypes', 'SellTypes', 'sellType', 'SellType', 'payment', 'Payment'));
  filters.isReturn = parseOptionalBool(pick('isReturn', 'IsReturn'));
  const includeReturns = parseOptionalBool(pick('includeReturns', 'IncludeReturns', 'withReturns'));
  filters.includeReturns = includeReturns === null ? true : includeReturns;
  filters.movementTypes = parseStringList(pick('movementTypes', 'MovementTypes', 'movementType', 'MovementType')).map(v => v.toUpperCase());
  filters.changeTypes = parseStringList(pick('changeTypes', 'ChangeTypes', 'changeType', 'ChangeType')).map(v => v.toUpperCase());
  filters.categories = parseStringList(pick('categories', 'Categories', 'category', 'Category')).map(v => v.toLowerCase());
  filters.search = normalizeString(pick('search', 'Search', 'filterText', 'FilterText', 'q'));
  filters.productName = normalizeString(pick('productName', 'ProductName', 'itemName', 'ItemName'));
  filters.machineName = normalizeString(pick('machineName', 'MachineName'));
  filters.terminalIds = parseStringList(pick('terminalId', 'TerminalId', 'terminalIds', 'TerminalIds')).map(v => v.toLowerCase());
  filters.minQuantity = parseInteger(pick('quantityGte', 'QuantityGte', 'minQuantity', 'MinQuantity'));
  filters.maxQuantity = parseInteger(pick('quantityLte', 'QuantityLte', 'maxQuantity', 'MaxQuantity'));
  filters.minAmountCents = parseMoneyToCents(pick('amountMin', 'AmountMin', 'minAmount', 'MinAmount', 'amountFrom', 'AmountFrom'));
  filters.maxAmountCents = parseMoneyToCents(pick('amountMax', 'AmountMax', 'maxAmount', 'MaxAmount', 'amountTo', 'AmountTo'));
  filters.priceMinCents = parseMoneyToCents(pick('priceMin', 'PriceMin'));
  filters.priceMaxCents = parseMoneyToCents(pick('priceMax', 'PriceMax'));
  filters.errorCodes = parseNumberList(pick('errorCode', 'ErrorCode', 'errorCodes', 'ErrorCodes'));
  filters.metricsOnly = parseOptionalBool(pick('metricsOnly', 'MetricsOnly', 'totalsOnly', 'TotalsOnly')) === true;
  filters.limit = parseInteger(pick('limit', 'Limit')); // Allow direct limit override

  return filters;
}

function parsePagination(input = {}) {
  const perPage = parseInteger(pickFirst(input, ['perPage', 'PerPage', 'per_page', 'limit', 'Limit', 'ItemsOnPage']));
  const page = parseInteger(pickFirst(input, ['page', 'Page', 'pageNumber', 'PageNumber'])) || 1;
  const offset = parseInteger(pickFirst(input, ['offset', 'Offset']));
  return { perPage, page, offset };
}

function parseOrder(input = {}) {
  const field = normalizeString(pickFirst(input, ['orderBy', 'OrderBy', 'sortBy', 'SortBy', 'sort_field']));
  const direction = normalizeString(pickFirst(input, ['order', 'Order', 'direction', 'Direction', 'sortDirection', 'SortDirection']));
  return { field, direction };
}

function normalizeResourceName(name) {
  if (!name) return null;
  return String(name).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').replace(/-/g, '_');
}

function isResourceSupported(resource) {
  return Boolean(RESOURCE_DEFINITIONS[resource]);
}

module.exports = {
  queryResource,
  normalizeFilters,
  parsePagination,
  parseOrder,
  normalizeResourceName,
  isResourceSupported
};

function centsToRub(value) {
  const cents = Number(value || 0);
  return Number((cents / 100).toFixed(2));
}

function createBuilder(alias, ownerId) {
  const params = [];
  const where = [];
  params.push(ownerId);
  where.push(`${alias}.owner_id = $1`);
  return {
    alias,
    params,
    where,
    addParam(value) {
      params.push(value);
      return `$${params.length}`;
    },
    addWhere(fragment) {
      if (fragment) where.push(fragment);
    }
  };
}

function applyDateRange(builder, column, dateFrom, dateTo) {
  if (dateFrom) {
    builder.addWhere(`${column} >= ${builder.addParam(dateFrom)}::date`);
  }
  if (dateTo) {
    builder.addWhere(`${column} < (${builder.addParam(dateTo)}::date + interval '1 day')`);
  }
}

function applyInFilter(builder, column, values, options = {}) {
  if (!values || !values.length) return;
  const opts = { caseInsensitive: false, rawColumn: false, ...options };
  let expr = column;
  let normalizedValues = values;
  if (opts.caseInsensitive && !opts.rawColumn) {
    expr = `LOWER(${column})`;
    normalizedValues = values.map(v => String(v).toLowerCase());
  } else if (opts.rawColumn && opts.caseInsensitive) {
    expr = `LOWER(${column})`;
    normalizedValues = values.map(v => String(v).toLowerCase());
  } else if (opts.rawColumn) {
    expr = column;
  }
  const placeholder = builder.addParam(normalizedValues);
  builder.addWhere(`${expr} = ANY(${placeholder})`);
}

function applyTextSearch(builder, columns, term) {
  if (!term || !columns || !columns.length) return;
  const normalized = `%${term.toLowerCase()}%`;
  const placeholder = builder.addParam(normalized);
  const clauses = columns.map(col => `LOWER(${col}) LIKE ${placeholder}`);
  builder.addWhere(`(${clauses.join(' OR ')})`);
}

function normalizePagination(pagination, definition) {
  const maxLimit = definition.maxLimit || 500;
  const defaultLimit = definition.defaultLimit || Math.min(100, maxLimit);
  const perPageRaw = Number(pagination?.perPage);
  let perPage = Number.isInteger(perPageRaw) && perPageRaw > 0 ? perPageRaw : defaultLimit;
  perPage = Math.min(perPage, maxLimit);
  const pageRaw = Number(pagination?.page);
  let page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  if (page > 1e6) page = 1e6;
  const offsetRaw = Number(pagination?.offset);
  const offset = Number.isInteger(offsetRaw) && offsetRaw >= 0 ? offsetRaw : (page - 1) * perPage;
  return { perPage, page, offset };
}

function resolveOrderClause(definition, order) {
  if (!order || !order.field) {
    return definition.defaultOrder ? `ORDER BY ${definition.defaultOrder}` : '';
  }
  const fieldKey = order.field.toLowerCase();
  if (!definition.allowedSorts || !definition.allowedSorts[fieldKey]) {
    return definition.defaultOrder ? `ORDER BY ${definition.defaultOrder}` : '';
  }
  const direction = (order.direction || '').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  return `ORDER BY ${definition.allowedSorts[fieldKey]} ${direction}`;
}

function pickAppliedFilters(filters) {
  const result = {
    dateFrom: filters.dateFrom || null,
    dateTo: filters.dateTo || null,
    machineIds: filters.machineIds && filters.machineIds.length ? filters.machineIds : undefined,
    productIds: filters.productIds && filters.productIds.length ? filters.productIds : undefined,
    sellTypes: filters.sellTypes && filters.sellTypes.length ? filters.sellTypes : undefined,
    movementTypes: filters.movementTypes && filters.movementTypes.length ? filters.movementTypes : undefined,
    changeTypes: filters.changeTypes && filters.changeTypes.length ? filters.changeTypes : undefined,
    categories: filters.categories && filters.categories.length ? filters.categories : undefined,
    search: filters.search || null,
    metricsOnly: !!filters.metricsOnly
  };
  return Object.fromEntries(Object.entries(result).filter(([, value]) => value !== undefined && value !== null));
}

function pickFirst(source = {}, keys = []) {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(source, key)) return source[key];
  }
  return undefined;
}

function splitToArray(value) {
  if (Array.isArray(value)) return value.filter(v => v !== undefined && v !== null);
  if (value === undefined || value === null || value === '') return [];
  if (typeof value === 'string') {
    return value
      .split(/[,\s]+/)
      .map(v => v.trim())
      .filter(Boolean);
  }
  return [value];
}

function parseNumberList(value) {
  const items = splitToArray(value);
  const numbers = items
    .map(v => Number(v))
    .filter(v => Number.isFinite(v));
  return [...new Set(numbers)];
}

function parseStringList(value) {
  const items = splitToArray(value);
  const strings = items
    .map(v => String(v).trim())
    .filter(Boolean);
  return [...new Set(strings)];
}

function normalizeString(value) {
  if (value === undefined || value === null) return null;
  const str = String(value).trim();
  return str.length ? str : null;
}

function parseInteger(value) {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isInteger(num)) return null;
  return num;
}

function parseOptionalBool(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'boolean') return value;
  const str = String(value).trim().toLowerCase();
  if (!str) return null;
  if (['1', 'true', 'yes', 'y', 'on'].includes(str)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(str)) return false;
  return null;
}

function parseSellTypes(value) {
  const entries = splitToArray(value);
  const result = new Set();
  for (const entry of entries) {
    if (entry === undefined || entry === null || entry === '') continue;
    if (typeof entry === 'number' && Number.isInteger(entry)) {
      result.add(entry);
      continue;
    }
    const str = String(entry).trim().toLowerCase();
    if (!str) continue;
    if (SELL_TYPE_PRESETS[str]) {
      SELL_TYPE_PRESETS[str].forEach(code => result.add(code));
      continue;
    }
    const num = Number(str);
    if (Number.isInteger(num)) result.add(num);
  }
  return Array.from(result);
}

function parseMoneyToCents(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 100);
  const str = String(value).trim().replace(/\s+/g, '').replace(',', '.');
  if (!str) return null;
  const num = Number(str);
  if (Number.isNaN(num)) return null;
  return Math.round(num * 100);
}

function normalizeDateValue(value) {
  if (!value) return null;
  const str = String(value).trim();
  if (!str) return null;
  return str;
}

async function queryMovementSummary(ownerId, filters, movementType) {
  const limit = filters.limit && filters.limit > 0 ? filters.limit : 10;
  const conditions = ['sl.owner_id = $1', `sl.movement_type = '${movementType}'`, 'sl.related_machine_id IS NOT NULL'];
  const params = [ownerId];
  if (filters.dateFrom) {
    conditions.push(`sl.operation_date >= $${params.length + 1}::timestamp`);
    params.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    conditions.push(`sl.operation_date <= ($${params.length + 1}::timestamp + interval '1 day')`);
    params.push(filters.dateTo);
  }
  const machineParams = [...params, limit];
  const topMachines = await query(
    `
      SELECT sl.related_machine_id, MAX(sl.operation_date) AS last_op, m.name AS machine_name, m.address AS machine_address
      FROM stock_log sl
      LEFT JOIN machines m ON m.id = sl.related_machine_id
      WHERE ${conditions.join(' AND ')}
      GROUP BY sl.related_machine_id, m.name, m.address
      ORDER BY last_op DESC
      LIMIT $${machineParams.length}
    `,
    machineParams
  );
  const machineIds = topMachines.rows.map(row => row.related_machine_id);
  if (!machineIds.length) return [];

  const detailConditions = [
    'sl.owner_id = $1',
    `sl.movement_type = '${movementType}'`,
    'sl.related_machine_id = ANY($2)'
  ];
  const detailParams = [ownerId, machineIds];
  if (filters.dateFrom) {
    detailConditions.push(`sl.operation_date >= $${detailParams.length + 1}::timestamp`);
    detailParams.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    detailConditions.push(`sl.operation_date <= ($${detailParams.length + 1}::timestamp + interval '1 day')`);
    detailParams.push(filters.dateTo);
  }
  if (filters.productName) {
    detailConditions.push(`LOWER(COALESCE(p.name, sl.comment, '')) LIKE $${detailParams.length + 1}`);
    detailParams.push(`%${filters.productName.toLowerCase()}%`);
  }

  const detailResult = await query(
    `
      SELECT
        sl.related_machine_id,
        sl.operation_date,
        COALESCE(p.name, sl.comment, 'Товар') AS product_name,
        sl.quantity_change,
        sl.cost_price_per_item,
        sl.comment,
        m.name AS machine_name,
        m.address AS machine_address
      FROM stock_log sl
      LEFT JOIN products p ON p.id = sl.product_id
      LEFT JOIN machines m ON m.id = sl.related_machine_id
      WHERE ${detailConditions.join(' AND ')}
      ORDER BY sl.related_machine_id, sl.operation_date DESC
    `,
    detailParams
  );

  const rows = detailResult.rows || [];

  const grouped = new Map();
  for (const row of rows) {
    const key = row.related_machine_id;
    if (!grouped.has(key)) {
      grouped.set(key, {
        machine_id: key,
        machine_name: row.machine_name || `Автомат ${key}`,
        machine_address: row.machine_address || 'адрес неизвестен',
        date: row.operation_date,
        products: [],
        total_cost: 0
      });
    }
    const entry = grouped.get(key);
    const qty = Math.abs(row.quantity_change || 0);
    const costPerItem = Number(row.cost_price_per_item || 0);
    entry.products.push({
      product_name: row.product_name || '—',
      quantity: qty,
      cost_price: costPerItem,
      comment: row.comment || '—',
      type: 'LOAD_TO_MACHINE'
    });
    entry.total_cost += qty * costPerItem;
  }

  const summary = [];
  for (const mach of topMachines.rows) {
    const key = mach.related_machine_id;
    const entry = grouped.get(key);
    if (!entry) continue;
    summary.push({
      ...entry,
      total_cost: centsToRub(entry.total_cost)
    });
  }
  return summary;
}

async function queryWarehouseValue(ownerId) {
  const sql = `
    WITH latest_cost AS (
      SELECT product_id, cost_price_per_item
      FROM (
        SELECT product_id, cost_price_per_item,
               ROW_NUMBER() OVER (PARTITION BY product_id ORDER BY operation_date DESC, id DESC) AS rn
        FROM stock_log
        WHERE owner_id = $1 AND movement_type = 'STOCK_IN'
      ) q
      WHERE rn = 1
    ), current_stock AS (
      SELECT product_id, SUM(quantity_change) AS quantity
      FROM stock_log
      WHERE owner_id = $1
      GROUP BY product_id
    )
    SELECT
      ROUND(SUM(cs.quantity::numeric * COALESCE(lc.cost_price_per_item,0)::numeric)/100, 2) AS total_stock_value,
      SUM(cs.quantity) AS total_stock_quantity
    FROM current_stock cs
    LEFT JOIN latest_cost lc ON lc.product_id = cs.product_id;
  `;
  const res = await query(sql, [ownerId]);
  const value = res.rows?.[0]?.total_stock_value || 0;
  const quantity = res.rows?.[0]?.total_stock_quantity || 0;
  return { total_stock_value: Number(value), total_stock_quantity: Number(quantity) };
}
