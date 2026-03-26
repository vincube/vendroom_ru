const { addQueryParam, fetchApiData, API_BASE_URL, buildDateTimeWithOffset } = require("./api");
const { saveSales } = require("./ingestService");

/**
 * Fetches all sales from the Vendista API from a given start time to now and saves them to the local DB.
 * @param {string} dateFrom - The starting date/time in 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm:ss' format.
 * @returns {Promise<object>} A summary of the sync operation.
 */
async function syncSalesFromVendista(dateFrom, token, ownerId) {
  const baseUrl = `${API_BASE_URL}/sales/list`;
  const baseQuery = [];

  // Add the token for authorization
  addQueryParam(baseQuery, "token", token);
  
  // 1. Set the date range for the sync
  // We subtract 10 minutes from the provided start date for safety, to avoid missing sales due to clock skew.
  const startDate = dateFrom ? new Date(dateFrom) : new Date('2020-01-01');
  startDate.setMinutes(startDate.getMinutes() - 10);

  // Format the date to a naive local time string, e.g., '2025-10-04T22:14:45'
  const year = startDate.getFullYear();
  const month = String(startDate.getMonth() + 1).padStart(2, '0');
  const day = String(startDate.getDate()).padStart(2, '0');
  const hours = String(startDate.getHours()).padStart(2, '0');
  const minutes = String(startDate.getMinutes()).padStart(2, '0');
  const seconds = String(startDate.getSeconds()).padStart(2, '0');
  const localFormattedDateFrom = `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`;

  addQueryParam(baseQuery, "DateFrom", localFormattedDateFrom);
  // Per user request, DateTo is removed to get all sales up to the present moment.

  // 2. Explicitly request ALL sell types to get complete data
  const allSellTypes = ["1", "2", "3", "4", "87", "88", "89", "90", "91", "97", "98", "99"];
  allSellTypes.forEach(type => {
    addQueryParam(baseQuery, "SellTypes", type);
  });

  // 3. Handle pagination to fetch all new sales
  let allItems = [];
  let currentPage = 1;
  let totalPages = 1;
  const itemsPerPageApi = 1000;
  let totalFound = 0;

  do {
    const currentQuery = [...baseQuery];
    addQueryParam(currentQuery, "ItemsOnPage", itemsPerPageApi);
    addQueryParam(currentQuery, "PageNumber", currentPage);
    const url = `${baseUrl}?${currentQuery.join('&')}`;

    try {
      const jsonData = await fetchApiData(url, "Ошибка API (Синхронизация продаж)");
      if (jsonData.items && jsonData.items.length > 0) {
        allItems = allItems.concat(jsonData.items);
      }
      if (currentPage === 1) {
        totalFound = jsonData.items_count || 0;
        totalPages = Math.ceil(totalFound / itemsPerPageApi);
      }
      currentPage++;
    } catch (e) {
      console.error(`Sync failed on page ${currentPage}:`, e);
      throw new Error(`Sync failed: ${e.message}`);
    }
  } while (currentPage <= totalPages);

  // 4. Save the fetched data to the database
  if (allItems.length === 0) {
    return { new_sales_found: 0, duplicates_skipped: 0, total_items_from_api: 0 };
  }

  const saveResult = await saveSales(allItems, ownerId);

  return {
    new_sales_found: saveResult.inserted,
    duplicates_skipped: saveResult.duplicates,
    total_items_from_api: totalFound
  };
}

module.exports = { syncSalesFromVendista };
