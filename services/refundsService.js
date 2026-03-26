const { addQueryParam, fetchApiData, API_BASE_URL, buildDateTimeWithOffset } = require('./api');
const { filterItemsByAllowedTerminalIds, isAllowedId } = require('./machineFilterUtils');

async function fetchDataFromApiRefunds(params) {
  if (params.allowedTerminalIds && params.TermId && !isAllowedId(params.TermId, params.allowedTerminalIds)) {
    return { headers: ["Сообщение"], data: [["Нет данных по возвратам за указанный период"]], total_overall_sum: 0 };
  }
  const baseUrl = `${API_BASE_URL}/transactions`;
  const baseQuery = [];
  addQueryParam(baseQuery, "token", params.token);
  if (!params.ownerId) {
    throw new Error('Owner ID is required for refunds report.');
  }
  addQueryParam(baseQuery, "OwnerId", params.ownerId);
  addQueryParam(baseQuery, "TermId", params.TermId);
  addQueryParam(baseQuery, "DivisionId", params.DivisionId);
  addQueryParam(baseQuery, "DateFrom", params.DateFrom ? buildDateTimeWithOffset(params.DateFrom, "00:00:00") : null);
  addQueryParam(baseQuery, "DateTo", params.DateTo ? buildDateTimeWithOffset(params.DateTo, "23:59:59") : null);
  addQueryParam(baseQuery, "OrderDesc", "true");
  
  if (params.isRefundsOnly) {
    addQueryParam(baseQuery, "FilterText", "0400");
  }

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
      const jsonData = await fetchApiData(url, "Ошибка API (Возвраты)");
      if (jsonData.items && jsonData.items.length > 0) {
        allItems = allItems.concat(jsonData.items);
      }
      if (currentPage === 1) {
        totalPages = Math.ceil((jsonData.items_count || 0) / itemsPerPageApi);
      }
      currentPage++;
    } catch (e) {
      if (e.message.includes("уменьшите интервал")) {
          throw new Error("Слишком большой период для отчета по возвратам. Пожалуйста, уменьшите интервал дат.");
      }
      throw e;
    }
  } while (currentPage <= totalPages);

  if (params.allowedTerminalIds) {
    allItems = filterItemsByAllowedTerminalIds(allItems, params.allowedTerminalIds, 'term_id', 'terminal_id', 'terminalId');
  }

  return processDataRefunds({ items: allItems, isRefundsOnly: params.isRefundsOnly });
}

function processDataRefunds(jsonData) {
    let items = jsonData.items || [];
    const isRefundsOnly = jsonData.isRefundsOnly;

    if (isRefundsOnly) {
        items = items.filter(item => item.sum < 0);
    }

    if (!items.length) {
        return { headers: ["Сообщение"], data: [["Нет данных по возвратам за указанный период"]], total_overall_sum: 0 };
    }

    const responseCodeMapping = { 0: "Успешно", 51: "Недостаточно средств", 59: "Недостаточно средств", 116: "Недостаточно средств", 999: "Ошибка сервера" };

    const displayHeaders = ["Дата", "Автомат", "Адрес", "Товар", "Сумма", "Статус", "Карта", "Код ответа"];

    let totalRefundSum = 0;
    const rowClasses = [];

    const processedData = items.map(item => {
        const sumVal = parseFloat(item.sum) / 100 || 0;
        if (item.response_code === 0) {
            totalRefundSum += sumVal;
        }
        const statusText = responseCodeMapping[item.response_code] || item.response_text || "Неизвестный статус";
        let itemName = "нет проводки";
        if (item.machine_item && Array.isArray(item.machine_item) && item.machine_item.length > 0 && item.machine_item[0]) {
            itemName = item.machine_item[0].item_info || "нет проводки";
        }

        let rowClass = '';
        if (sumVal < 0) {
            rowClass = 'table-danger';
        } else if (item.response_code != 0) {
            rowClass = 'table-warning';
        } else if (itemName !== "нет проводки") {
            rowClass = 'table-success';
        }
        rowClasses.push(rowClass);

        const cardNumber = item.card_number ? `*${item.card_number.slice(-4)}` : "Н/Д";

        let responseCodeCell;
        if (!isRefundsOnly && item.response_code === 0 && sumVal > 0) {
            responseCodeCell = `${item.response_code} <button class="btn btn-danger btn-sm cancel-transaction-btn" data-id="${item.id}" title="Отменить транзакцию"><i class="bi bi-x-lg"></i></button>`;
        } else {
            responseCodeCell = item.response_code !== undefined ? item.response_code : "Н/Д";
        }

        return [
            item.time ? new Date(item.time).toLocaleString("ru-RU") : "Н/Д",
            item.term_id || "Н/Д",
            item.terminal_comment || "Н/Д",
            itemName,
            sumVal.toLocaleString("ru-RU", { minimumFractionDigits: 2 }),
            statusText,
            cardNumber,
            responseCodeCell
        ];
    });

    const totalRow = new Array(displayHeaders.length).fill('');
    totalRow[0] = "ИТОГО";
    totalRow[displayHeaders.indexOf("Сумма")] = totalRefundSum.toLocaleString("ru-RU", { minimumFractionDigits: 2 });
    processedData.push(totalRow);
    rowClasses.push('table-info fw-bold');

    return { headers: displayHeaders, data: processedData, rowClasses: rowClasses, total_overall_sum: totalRefundSum, rawHtmlColumns: [7] };
}

async function cancelTransaction(params) {
    const { id, token } = params;
    const url = `${API_BASE_URL}/transactions/${id}/cancel?token=${token}`;
    const response = await fetch(url, { method: 'POST' });
    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || `Ошибка отмены транзакции (статус ${response.status})`);
    }
    return await response.json();
}

module.exports = {
    fetchDataFromApiRefunds,
    cancelTransaction,
};
