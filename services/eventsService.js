const { addQueryParam, fetchApiData, API_BASE_URL, buildDateTimeWithOffset } = require('./api');
const { filterItemsByAllowedMachineIds, isAllowedId } = require('./machineFilterUtils');

async function fetchDataFromApiEvents(params) {
  if (params.allowedMachineIds && params.MachineId && !isAllowedId(params.MachineId, params.allowedMachineIds)) {
    return { headers: ["Сообщение"], data: [["Нет данных по событиям за указанный период"]], analytics: { totals: { cash: 0, cashless: 0, sbp: 0, total: 0 }, topProducts: [], eventTypes: [] } };
  }
  const baseUrl = `${API_BASE_URL}/events`;
  const baseQuery = [];
  addQueryParam(baseQuery, "token", params.token);
  addQueryParam(baseQuery, "MachineId", params.MachineId);
  addQueryParam(baseQuery, "DivisionId", params.DivisionId);
  addQueryParam(baseQuery, "DateFrom", params.DateFrom ? buildDateTimeWithOffset(params.DateFrom, "00:00:00") : null);
  addQueryParam(baseQuery, "DateTo", params.DateTo ? buildDateTimeWithOffset(params.DateTo, "23:59:59") : null);
  addQueryParam(baseQuery, "FilterText", params.FilterText);
  addQueryParam(baseQuery, "OrderByColumn", 6);
  addQueryParam(baseQuery, "OrderDesc", "true");
  let allItems = [];
  let currentPage = 1;
  let totalPages = 1;
  let firstResponseData = null;
  const itemsPerPageApi = 1000;
  do {
    const currentQuery = [...baseQuery];
    addQueryParam(currentQuery, "ItemsOnPage", itemsPerPageApi);
    addQueryParam(currentQuery, "PageNumber", currentPage);
    const url = `${baseUrl}?${currentQuery.join("&")}`;
    try {
      const jsonData = await fetchApiData(url, "Ошибка API (События)");
      if (!firstResponseData) firstResponseData = jsonData;
      else if (jsonData.total && jsonData.total.sum !== undefined) firstResponseData.total = jsonData.total;
      if (jsonData.items && jsonData.items.length > 0) allItems = allItems.concat(jsonData.items);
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
  return processDataEvents({ ...firstResponseData, items: allItems, items_count: allItems.length });
}
function processDataEvents(jsonData) {
  const items = jsonData.items || [];
  const analytics = { totals: { cash: 0, cashless: 0, sbp: 0, total: 0 }, topProducts: {}, eventTypes: {}};
  if (!items.length) {
    return { headers: ["Сообщение"], data: [["Нет данных по событиям за указанный период"]], analytics: analytics };
  }
  const displayHeaders = ["Дата", "Автомат", "Адрес", "Событие", "№/Товар", "Сумма", "Город"];
  const apiKeysForDisplay = ["date", "machine_name", "machine_address", "event_name", "product_name", "sum", "division_name"];
  items.forEach(item => {
    const originalEventName = item.event_name || "";
    const sumValueRubles = (parseFloat(item.sum) || 0) / 100;
    const productName = String(item.product_name || (originalEventName.includes("Продажа") ? "Не указан" : ""));

    if (originalEventName.includes("Продажа безнал")) {
        analytics.totals.cashless += sumValueRubles;
    } else if (originalEventName.includes("Продажа нал")) {
        analytics.totals.cash += sumValueRubles;
    }
    analytics.totals.total += sumValueRubles;
    analytics.eventTypes[originalEventName] = (analytics.eventTypes[originalEventName] || { count: 0, sum: 0, name: originalEventName });
    analytics.eventTypes[originalEventName].count++;
    analytics.eventTypes[originalEventName].sum += sumValueRubles;
    if (productName !== "Не указан" && originalEventName.includes("Продажа")) {
        analytics.topProducts[productName] = (analytics.topProducts[productName] || { count: 0, sum: 0, name: productName });
        analytics.topProducts[productName].count++;
        analytics.topProducts[productName].sum += sumValueRubles;
    }
  });

  analytics.topProducts = Object.values(analytics.topProducts).sort((a, b) => b.sum - a.sum).slice(0, 20);
  analytics.eventTypes = Object.values(analytics.eventTypes).sort((a, b) => b.count - a.count);

  const processedData = items.map(item => {
    return apiKeysForDisplay.map(key => {
      let value = item[key];
      if (key === "date" && value) { try { return new Date(value).toLocaleString("ru-RU"); } catch (e) { return value; } }
      if (key === "sum") { return (parseFloat(value) / 100 || 0).toLocaleString("ru-RU", { minimumFractionDigits: 2 }); }
      return value || "";
    });
  });

  return { headers: displayHeaders, data: processedData, analytics: analytics };
}

module.exports = {
    fetchDataFromApiEvents,
};
