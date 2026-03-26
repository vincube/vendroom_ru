const { addQueryParam, fetchApiData, API_BASE_URL, buildDateTimeWithOffset } = require('./api');
const db = require('./db');
const { filterItemsByAllowedMachineIds, isAllowedId } = require('./machineFilterUtils');

function sqlDateFilters(field, dateFrom, dateTo, startIndex = 2) {
  const clauses = [];
  const params = [];
  let idx = startIndex;
  if (dateFrom) {
    clauses.push(`${field}::date >= $${idx++}::date`);
    params.push(dateFrom);
  }
  if (dateTo) {
    clauses.push(`${field}::date <= $${idx++}::date`);
    params.push(dateTo);
  }
  return { clause: clauses.length ? ` AND ${clauses.join(' AND ')}` : '', params };
}

async function fetchSalesSummary({ ownerId, dateFrom, dateTo, machineId, topProductsLimit = 10 }) {
  const safeTopProductsLimit = Number.isFinite(Number(topProductsLimit))
    ? Math.max(1, Math.min(1000, Number(topProductsLimit)))
    : 10;
  const params = [ownerId];
  let idx = 2;
  let machineClause = '';
  if (machineId) {
    machineClause = ` AND machine_id = $${idx++}`;
    params.push(machineId);
  }
  const dateFilters = sqlDateFilters('sale_time', dateFrom, dateTo, idx);
  const summarySql = `
    SELECT
      COUNT(*) FILTER (WHERE is_return IS DISTINCT FROM TRUE) AS total_count,
      COUNT(*) FILTER (WHERE sell_type = 1 AND is_return IS DISTINCT FROM TRUE) AS cash_count,
      COUNT(*) FILTER (WHERE sell_type = 2 AND is_return IS DISTINCT FROM TRUE) AS cashless_count,
      SUM(CASE WHEN is_return IS DISTINCT FROM TRUE THEN item_price_cents ELSE 0 END) AS revenue_cents,
      SUM(CASE WHEN sell_type = 1 AND is_return IS DISTINCT FROM TRUE THEN item_price_cents ELSE 0 END) AS cash_cents,
      SUM(CASE WHEN sell_type = 2 AND is_return IS DISTINCT FROM TRUE THEN item_price_cents ELSE 0 END) AS cashless_cents,
      SUM(CASE WHEN is_return THEN item_price_cents ELSE 0 END) AS return_cents
    FROM sales
    WHERE owner_id = $1 ${machineClause}${dateFilters.clause};
  `;
  const summaryParams = params.concat(dateFilters.params);
  const summaryRes = await db.query(summarySql, summaryParams);

  const topSql = `
    SELECT
      COALESCE(p.name, s.item_name, 'Товар') AS product_name,
      COUNT(*) FILTER (WHERE s.is_return IS DISTINCT FROM TRUE) AS qty,
      SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE THEN s.item_price_cents ELSE 0 END) AS sum_cents
    FROM sales s
    LEFT JOIN products p ON p.vendista_item_id = s.item_id AND (p.owner_id = s.owner_id OR p.owner_id IS NULL)
    WHERE s.owner_id = $1 AND s.is_return IS DISTINCT FROM TRUE ${machineClause}${dateFilters.clause}
    GROUP BY 1
    ORDER BY sum_cents DESC NULLS LAST
    LIMIT ${safeTopProductsLimit};
  `;
  const topRes = await db.query(topSql, summaryParams);

  const machineSql = `
    SELECT
      COALESCE(s.machine_name, 'Автомат ' || s.machine_id::text) AS machine_name,
      s.machine_id,
      COUNT(*) FILTER (WHERE s.is_return IS DISTINCT FROM TRUE) AS qty,
      SUM(CASE WHEN s.is_return IS DISTINCT FROM TRUE THEN s.item_price_cents ELSE 0 END) AS sum_cents
    FROM sales s
    WHERE s.owner_id = $1 AND s.is_return IS DISTINCT FROM TRUE ${machineClause}${dateFilters.clause}
    GROUP BY 1, s.machine_id
    ORDER BY sum_cents DESC NULLS LAST
    LIMIT 10;
  `;
  const machinesRes = await db.query(machineSql, summaryParams);

  const row = summaryRes.rows[0] || {};
  return {
    totals: {
      revenue: Number(row.revenue_cents || 0) / 100,
      cash: Number(row.cash_cents || 0) / 100,
      cashless: Number(row.cashless_cents || 0) / 100,
      returns: Number(row.return_cents || 0) / 100,
      count: {
        total: Number(row.total_count || 0),
        cash: Number(row.cash_count || 0),
        cashless: Number(row.cashless_count || 0)
      }
    },
    topProducts: topRes.rows.map(r => ({
      name: r.product_name,
      quantity: Number(r.qty || 0),
      sum: Number(r.sum_cents || 0) / 100
    })),
    topMachines: machinesRes.rows.map(r => ({
      machineId: r.machine_id,
      name: r.machine_name,
      quantity: Number(r.qty || 0),
      sum: Number(r.sum_cents || 0) / 100
    }))
  };
}

async function fetchDataFromApiSales(params) {
  if (params.allowedMachineIds && params.MachineId && !isAllowedId(params.MachineId, params.allowedMachineIds)) {
    return { headers: ["Сообщение"], data: [["Нет данных по продажам за указанный период"]], items_count: 0, page_number: 1, items_per_page: 0 };
  }
  const baseUrl = `${API_BASE_URL}/sales/totals`;
  const query = [];
  addQueryParam(query, "token", params.token);
  addQueryParam(query, "MachineId", params.MachineId);
  addQueryParam(query, "DivisionId", params.DivisionId);
  addQueryParam(query, "DateFrom", params.DateFrom ? buildDateTimeWithOffset(params.DateFrom, "00:00:00") : null);
  addQueryParam(query, "DateTo", params.DateTo ? buildDateTimeWithOffset(params.DateTo, "23:59:59") : null);
  addQueryParam(query, "ItemsOnPage", 1000);
  addQueryParam(query, "FilterText", params.FilterText);
  addQueryParam(query, "PageNumber", 1);
  const url = `${baseUrl}?${query.join('&')}`;
  const jsonData = await fetchApiData(url, "Ошибка API (Продажи)");
  if (params.allowedMachineIds) {
    jsonData.items = filterItemsByAllowedMachineIds(jsonData.items, params.allowedMachineIds, 'machine_id', 'machineId', 'id');
    jsonData.items_count = Array.isArray(jsonData.items) ? jsonData.items.length : 0;
  }
  if (!jsonData.items || !jsonData.items.length) return { headers: ["Сообщение"], data: [["Нет данных по продажам за указанный период"]], items_count: 0, page_number: 1, items_per_page: 0 };
  return processDataSales(jsonData);
}

function processDataSales(jsonData) {
  const headersFromApi = Object.keys(jsonData.items[0]);
  const dataFromApi = jsonData.items.map(item => Object.values(item));
  const excludedColumns = ["machine_id", "machine_name", "machine_model", "percentage"];
  const columnMapping = { "machine_address": "Адрес", "sum": "Сумма", "cash_count": "Кол-во нал", "cash_sum": "Нал", "cashless_count": "Кол-во безнал", "cashless_sum": "Безнал", "division_name": "Город", "terminal_id": "Терминал", "sale_datetime": "Время продажи" };
  const columnsToKeepIndices = headersFromApi.reduce((acc, header, index) => { if (!excludedColumns.includes(header)) acc.push(index); return acc; }, []);
  let filteredHeaders = columnsToKeepIndices.map(i => columnMapping[headersFromApi[i]] || headersFromApi[i]);
  let filteredData = dataFromApi.map(row => columnsToKeepIndices.map(i => row[i]));
  const sumColumnsNames = ["Сумма", "Нал", "Безнал"];
  const countColumnsNames = ["Кол-во нал", "Кол-во безнал"];
  const sumIndices = [], countIndices = [];
  filteredHeaders.forEach((h, i) => { if (sumColumnsNames.includes(h)) sumIndices.push(i); if (countColumnsNames.includes(h)) countIndices.push(i); });
  const totalSumsArray = new Array(filteredHeaders.length).fill(0);
  let totalOverallSum = 0;
  let totalCashSum = 0;
  let totalCashlessSum = 0;

  const processedData = filteredData.map(row => {
    return row.map((cell, index) => {
      if (sumIndices.includes(index)) {
        const val = parseFloat(String(cell).replace(',', '.')) / 100 || 0;
        totalSumsArray[index] += val;
        if (filteredHeaders[index] === "Сумма") totalOverallSum += val;
        if (filteredHeaders[index] === "Нал") totalCashSum += val;
        if (filteredHeaders[index] === "Безнал") totalCashlessSum += val;
        return val.toLocaleString("ru-RU", { minimumFractionDigits: 0 });
      }
      if (countIndices.includes(index)) {
        const val = parseInt(cell) || 0;
        totalSumsArray[index] += val;
        return val;
      }
      if (filteredHeaders[index] === "Время продажи" && cell) { try { return new Date(cell).toLocaleString("ru-RU"); } catch (e) { return cell; } }
      return cell;
    });
  });
  const totalRow = filteredHeaders.map((header, i) => {
    if (i === 0) return "ИТОГО";
    if (sumIndices.includes(i) || countIndices.includes(i)) return totalSumsArray[i].toLocaleString("ru-RU", { minimumFractionDigits: 0 });
    return "";
  });
  processedData.push(totalRow);
  return {
    headers: filteredHeaders,
    data: processedData,
    items_count: jsonData.items_count,
    page_number: jsonData.page_number,
    items_per_page: jsonData.items_per_page,
    total_overall_sum: totalOverallSum,
    total_cash_sum: totalCashSum,
    total_cashless_sum: totalCashlessSum
  };
}

async function getSalesListData(params) {
  if (params.allowedMachineIds && params.MachineId && !isAllowedId(params.MachineId, params.allowedMachineIds)) {
    if (params.timestampBeforeCommand) return [];
    return { headers: ["Сообщение"], data: [["Нет данных по продажам для указанных фильтров"]], total_overall_sum: 0, analytics: null };
  }
  // Special handler for the timesheet debug poll
  if (params.timestampBeforeCommand) {
    const baseUrl = `${API_BASE_URL}/sales/list`;
    const query = [];
    addQueryParam(query, "token", params.token);
    addQueryParam(query, "MachineId", params.machineId);

    const centerDate = new Date(params.timestampBeforeCommand);
    const dateFrom = new Date(centerDate.getTime() - 2 * 60 * 1000); // 2 minutes before
    const dateTo = new Date(centerDate.getTime() + 10 * 60 * 1000); // 10 minutes after

    // Format date/time for Vendista in a consistent timezone to avoid env-dependent shifts.
    // Default to Europe/Moscow which matches typical Vendista expectations; make it overrideable.
    const targetTz = process.env.VENDISTA_TIMEZONE || 'Europe/Moscow';
    const formatDateTz = (d) => {
      try {
        const parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: targetTz,
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit',
          hour12: false
        }).formatToParts(d);
        const get = (t) => (parts.find(p => p.type === t) || {}).value || '00';
        // en-GB yields 2-digit month/day/hour etc
        return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}`;
      } catch (_) {
        // Fallback to UTC formatting (stable across environments)
        return (d.toISOString().slice(0, 19));
      }
    };

    addQueryParam(query, "DateFrom", formatDateTz(dateFrom));
    addQueryParam(query, "DateTo", formatDateTz(dateTo));

    const debugSellTypes = ["3", "4", "87", "88", "89", "90", "91", "97", "98", "99"];
    debugSellTypes.forEach(type => {
        addQueryParam(query, "SellTypes", type);
    });

    addQueryParam(query, "ItemsOnPage", 50);
    addQueryParam(query, "PageNumber", 1);
    
    const url = `${baseUrl}?${query.join("&")}`;

    try {
        const jsonData = await fetchApiData(url, "Ошибка API (Отладка продаж)");
        return filterItemsByAllowedMachineIds(jsonData.items || [], params.allowedMachineIds, 'machine_id', 'machineId', 'id');
    } catch (e) {
        console.error(`Debug sales fetch failed:`, e);
        return { error: `Debug sales fetch failed: ${e.message}` };
    }
  }

  // --- Original logic for other reports ---
  const baseUrl = `${API_BASE_URL}/sales/list`;
  const baseQuery = [];
  addQueryParam(baseQuery, "token", params.token);
  addQueryParam(baseQuery, "MachineId", params.MachineId);
  addQueryParam(baseQuery, "DivisionId", params.DivisionId);
  addQueryParam(baseQuery, "DateFrom", params.DateFrom ? buildDateTimeWithOffset(params.DateFrom, "00:00:00") : null);
  addQueryParam(baseQuery, "DateTo", params.DateTo ? buildDateTimeWithOffset(params.DateTo, "23:59:59") : null);
  addQueryParam(baseQuery, "FilterText", params.FilterText);
  const sellTypeParam = params.SellTypes;
  let typesToQuery = [];

  if (!sellTypeParam || sellTypeParam === 'all') {
      typesToQuery = ["1", "2", "3", "4", "87", "88", "89", "90", "91", "97", "98", "99"];
  } else if (sellTypeParam === 'errors_time') {
      typesToQuery = ["97", "98", "99"];
  } else if (sellTypeParam === 'errors_sensor') {
      typesToQuery = ["87", "88", "89"];
  } else {
      typesToQuery = [sellTypeParam];
  }
  
  typesToQuery.forEach(type => {
      addQueryParam(baseQuery, "SellTypes", type);
  });


  
  let allItems = [];
  let currentPage = 1;
  let totalPages = 1;
  const itemsPerPageApi = 1000;

  do {
    const currentQuery = [...baseQuery];
    addQueryParam(currentQuery, "ItemsOnPage", itemsPerPageApi);
    addQueryParam(currentQuery, "PageNumber", currentPage);
    const url = `${baseUrl}?${currentQuery.join("&")}`;
    try {
      const jsonData = await fetchApiData(url, "Ошибка API (Список Продаж)");
      if (jsonData.items && jsonData.items.length > 0) {
        allItems = allItems.concat(jsonData.items);
      }
      if (currentPage === 1) {
        totalPages = Math.ceil((jsonData.items_count || 0) / itemsPerPageApi);
      }
      currentPage++;
    } catch (e) {
      throw e;
    }
  } while (currentPage <= totalPages);

  if (params.allowedMachineIds) {
    allItems = filterItemsByAllowedMachineIds(allItems, params.allowedMachineIds, 'machine_id', 'machineId', 'id');
  }


  if (allItems.length === 0) {
    return { headers: ["Сообщение"], data: [["Нет данных по продажам для указанных фильтров"]], total_overall_sum: 0, analytics: null };
  }
  
  allItems.sort((a, b) => new Date(b.time) - new Date(a.time));

  if (params.Grouping) {
    return processSalesListDataGrouped({ items: allItems });
  } else {
    return processSalesListData({ items: allItems });
  }
}

function processSalesListData(jsonData) {
  const items = jsonData.items || [];
  const displayHeaders = ["Дата", "Автомат", "Адрес", "Товар", "Тип", "Сумма"];
  const sellTypeMapping = { 
    1: "Нал", 2: "Безнал", 3: "Внеш. кредит", 4: "Бонусы", 
    99: "Ошибка удаленная выдача(время)", 98: "Ошибка безнал(время)", 97: "Ошибка наличные (время)",
    89: "Ошибка удаленная выдача(датчик)", 88: "Ошибка безнал(датчик)", 87: "Ошибка наличные (датчик)",
    90: "Лимит времени", 91: "Внесено больше"
  };
  
  const analytics = {
    totals: { 
        total_sum: 0, total_count: 0, 
        cash_sum: 0, cash_count: 0, 
        cashless_sum: 0, cashless_count: 0, 
        credit_sum: 0, credit_count: 0,
        bonus_sum: 0, bonus_count: 0,
        return_sum: 0, return_count: 0, 
        error_99_count: 0, error_98_count: 0, error_97_count: 0,
        error_89_count: 0, error_88_count: 0, error_87_count: 0,
        error_90_sum: 0, error_90_count: 0,
        error_91_sum: 0, error_91_count: 0
    },
    topProducts: {}
  };
  const rowClasses = [];

  const processedData = items.map(item => {
    const sumValue = parseFloat(item.item_price) / 100 || 0;
    const productName = item.item_name || "Не указан";
    let rowClass = '';

    const errorSensorTypes = [87, 88, 89];
    const errorTimeTypes = [97, 98, 99];
    const warningTypes = [3, 4, 90, 91];

    if (item.is_return || errorSensorTypes.includes(item.sell_type) || errorTimeTypes.includes(item.sell_type)) {
        rowClass = 'table-danger';
    } else if (warningTypes.includes(item.sell_type)) {
        rowClass = 'table-warning';
    }
    rowClasses.push(rowClass);

    if (item.is_return) {
      analytics.totals.return_sum += sumValue;
      analytics.totals.return_count++;
    } else {
      analytics.totals.total_sum += sumValue;
      analytics.totals.total_count++;
      if(item.sell_type === 1) { analytics.totals.cash_sum += sumValue; analytics.totals.cash_count++; }
      if(item.sell_type === 2) { analytics.totals.cashless_sum += sumValue; analytics.totals.cashless_count++; }
      if(item.sell_type === 3) { analytics.totals.credit_sum += sumValue; analytics.totals.credit_count++; }
      if(item.sell_type === 4) { analytics.totals.bonus_sum += sumValue; analytics.totals.bonus_count++; }
      if(item.sell_type === 99) { analytics.totals.error_99_count++; }
      if(item.sell_type === 98) { analytics.totals.error_98_count++; }
      if(item.sell_type === 97) { analytics.totals.error_97_count++; }
      if(item.sell_type === 89) { analytics.totals.error_89_count++; }
      if(item.sell_type === 88) { analytics.totals.error_88_count++; }
      if(item.sell_type === 87) { analytics.totals.error_87_count++; }
      if(item.sell_type === 90) { analytics.totals.error_90_sum += sumValue; analytics.totals.error_90_count++; }
      if(item.sell_type === 91) { analytics.totals.error_91_sum += sumValue; analytics.totals.error_91_count++; }
      if (productName !== "Не указан" && item.sell_type < 50) { 
          analytics.topProducts[productName] = (analytics.topProducts[productName] || { count: 0, sum: 0, name: productName });
          analytics.topProducts[productName].count++;
          analytics.topProducts[productName].sum += sumValue;
      }
    }
    
    return [
      item.time ? new Date(item.time).toLocaleString("ru-RU") : "Н/Д",
      item.machine_name || "Н/Д",
      item.machine_address || "Н/Д",
      productName,
      sellTypeMapping[item.sell_type] || item.sell_type,
      sumValue.toLocaleString("ru-RU", { minimumFractionDigits: 0 })
    ];
  });

  analytics.topProducts = Object.values(analytics.topProducts).sort((a, b) => b.sum - a.sum).slice(0, 20);

  return {
    headers: displayHeaders,
    data: processedData,
    rowClasses: rowClasses,
    total_overall_sum: analytics.totals.total_sum,
    analytics: analytics
  };
}

function processSalesListDataGrouped(jsonData) {
  const items = jsonData.items || [];
  const groupedByAddress = {};

  items.forEach(item => {
    const address = item.machine_address || "Адрес не указан";
    if (!groupedByAddress[address]) {
      groupedByAddress[address] = { count: 0, sum: 0 };
    }
    groupedByAddress[address].count++;
    groupedByAddress[address].sum += parseFloat(item.item_price) / 100 || 0;
  });

  const displayHeaders = ["Адрес", "Количество", "Сумма"];
  const processedData = [];
  for (const address in groupedByAddress) {
    const data = groupedByAddress[address];
    processedData.push([
      address,
      data.count,
      data.sum.toLocaleString("ru-RU", { minimumFractionDigits: 0 })
    ]);
  }

  return {
    headers: displayHeaders,
    data: processedData,
    total_overall_sum: items.reduce((acc, item) => acc + (parseFloat(item.item_price) / 100 || 0), 0),
    analytics: null
  };
}

module.exports = {
    fetchDataFromApiSales,
    getSalesListData,
    fetchSalesSummary,
};
