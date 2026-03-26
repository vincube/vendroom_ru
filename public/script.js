function getAuthValue(key) {
    try {
        return localStorage.getItem(key) || sessionStorage.getItem(key);
    } catch (_) {
        try { return sessionStorage.getItem(key); } catch (__){ return null; }
    }
}

// SelectedMachine session persistence (clear only on dashboard reload or from index)
(function(){
  function pageId(){ try{ var id=(document.body&&document.body.getAttribute('data-page'))||''; if(id) return id.toLowerCase(); var p=(location.pathname||'').split('/').pop().toLowerCase(); return (p&&p.replace('.html',''))||'index'; }catch(_){ return 'index'; } }
  function machineCacheKey(){
    try{
      var owner = String(getAuthValue('owner_id') || 'anon_owner');
      var user = String(localStorage.getItem('user_id') || 'anon_user');
      return 'machineListCache:' + owner + ':' + user;
    }catch(_){ return 'machineListCache:anon_owner:anon_user'; }
  }
  function readMachineCache(){ try{ return localStorage.getItem(machineCacheKey()) || localStorage.getItem('machineListCache'); }catch(_){ return null; } }
  function writeMachineCache(list){ try{ localStorage.setItem(machineCacheKey(), JSON.stringify(list)); }catch(_){ } try{ localStorage.removeItem('machineListCache'); }catch(_){ } }
  function clearMachineCache(){ try{ localStorage.removeItem(machineCacheKey()); }catch(_){ } try{ localStorage.removeItem('machineListCache'); }catch(_){ } }
  function smClear(){ try{ sessionStorage.removeItem('selectedMachine'); }catch(_){ } try{ localStorage.removeItem('selectedMachine'); }catch(_){ } clearMachineCache(); }
  
  function __prefetchMachinesList(){
    try{
      var tk = getAuthValue('token');
      if (!tk) return;
      apiCall('machineList', { token: tk, ownerId: getAuthValue('owner_id') })
        .then(function(data){
          var list = __normalizeMachineArray(data);
          writeMachineCache(list);
        })
    }catch(e){}
  }
  window.refreshTerminals = function(){
    clearMachineCache();
    __prefetchMachinesList();
    try{ if (window.$ && $('#machineId').length){ $('#machineId').val(null).trigger('change'); } }catch(_){}
  };
function smMaybeClearOnEntry(){
    try{
      if (pageId()!=='dashboard') return;
      var nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || null;
      var isReload = nav ? (nav.type==='reload') : (performance.navigation && performance.navigation.type===1);
      var ref = document.referrer || ''; var refPath=''; try{ refPath = new URL(ref, location.href).pathname || ''; }catch(_){}
      var cameFromIndex = /(^|\/)index(\.html)?$/i.test(refPath);
      if (isReload || cameFromIndex){ smClear(); __prefetchMachinesList(); }
    }catch(_){}
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', smMaybeClearOnEntry); } else { smMaybeClearOnEntry(); }
window.__sm = {
    get: function(){ try{ var t=sessionStorage.getItem('selectedMachine'); return t?JSON.parse(t):null; }catch(_){ return null; } },
    set: function(obj){ try{ sessionStorage.setItem('selectedMachine', JSON.stringify(obj)); }catch(_){ } try{ localStorage.removeItem('selectedMachine'); }catch(_){ } },
    clear: smClear
  };
  window.__machineCache = {
    read: readMachineCache,
    write: writeMachineCache,
    clear: clearMachineCache
  };
})();
// Redirect to login if no token
if (!(localStorage.getItem('token') || sessionStorage.getItem('token')) && !window.location.pathname.endsWith('login.html')) {
    window.location.href = 'login.html';
}

let cachedSalesData = null;
let cachedEventsData = null;
let cachedRefundsData = null;
let cachedSalesListData = null;
let machineList = [];

function __normalizeMachineArray(data){
    var arr;
    if (Array.isArray(data)) arr = data;
    else if (data && Array.isArray(data.results)) arr = data.results;
    else if (data && Array.isArray(data.items)) arr = data.items;
    else if (data && data.data && Array.isArray(data.data)) arr = data.data;
    else arr = [];
    return arr.map(function(m){
        // Construct the full display text
        var displayText = m.name; // This is usually the terminal ID
        if (m.address) {
            displayText += ' | ' + m.address;
        }
        if (m.id != null) {
            displayText += ' (ID: ' + m.id + ')';
        }

        return {
            id: m.id,
            text: String(displayText || ''), // Use the constructed display text
            terminal_id: m.terminal_id || m.name, // Ensure terminal_id is present
            name: m.name || '', // Keep original name
            address: m.address || '', // Keep original address
            product_matrix_id: m.product_matrix_id || '', // Keep product_matrix_id
            last_sale_at: m.last_sale_at || ''
        };
    });
}

async function __applyMachineVisibilityToMachineList(list){
    const arr = Array.isArray(list) ? list : [];
    try{
        if (window.MachineVisibility && window.MachineVisibility.filterMachines) {
            return await window.MachineVisibility.filterMachines(arr);
        }
    }catch(_){}
    return arr;
}

function parseSumString(sumStr) {
    if (sumStr == null) return 0;
    try {
        let s = String(sumStr);
        // Remove spaces and currency/non-digit symbols, keep digits, separators and minus
        s = s.replace(/\s+/g, '');
        s = s.replace(/[^0-9,\.\-]/g, '');
        // Normalize decimal/thousand separators
        // If both separators present, decide which is thousand
        if (s.indexOf(',') > -1 && s.indexOf('.') > -1) {
            if (s.lastIndexOf('.') > s.lastIndexOf(',')) {
                // 1,234.56 -> remove commas
                s = s.replace(/,/g, '');
            } else {
                // 1.234,56 -> remove dots, comma -> dot
                s = s.replace(/\./g, '');
                s = s.replace(',', '.');
            }
        } else {
            // Only one type of separator -> make comma a dot
            s = s.replace(',', '.');
        }
        const n = parseFloat(s);
        return isNaN(n) ? 0 : n;
    } catch (_) {
        return 0;
    }
}

// Helper function to identify date columns
function isDateColumn(headerText) {
    const dateKeywords = ['Дата', 'Время', 'Последняя продажа', 'last_sale_at', 'lastSaleAgo']; // Add more as needed
    return dateKeywords.some(keyword => headerText && typeof headerText === 'string' && headerText.toLowerCase().includes(keyword.toLowerCase()));
}

function isNumericColumn(headerText) {
    const numericKeywords = ['Сумма', 'Кол-во', 'Нал', 'Безнал', 'Кредит', 'Бонусы', 'Количество', 'Себестоимость', 'Продажи', 'Прибыль', 'Товар'];
    return numericKeywords.some(keyword => headerText && typeof headerText === 'string' && keyword && headerText.toLowerCase().includes(keyword.toLowerCase()));
}

const formatSum = (sum) => (typeof sum === 'number' ? sum : 0).toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
function escapeHtml(s){
  return String(s==null? '': s)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}

function showLoading(containerId) { document.getElementById(containerId).innerHTML = `<div class="loader"><div class="spinner-border text-primary" role="status"><span class="visually-hidden">Загрузка...</span></div><p class="mt-2">Получение данных...</p></div>`; }
function showError(error, containerId) { document.getElementById(containerId).innerHTML = `<div class="alert alert-danger">${error.message || 'Произошла неизвестная ошибка'}</div>`; }

function renderVendistaTable(containerId, result, title, mode, rawHtmlColumns = []) {

    const container = document.getElementById(containerId);

    if (!container) {

        console.error('Container not found:', containerId);

        return;

    }



    if (!result || !result.headers || !result.data) {

        showError({ message: "Ошибка рендеринга таблицы: некорректная структура данных (headers/data)" }, containerId);

        return;

    }



    let originalHeaders = result.headers || [];

    let originalData = result.data || [];

    let headers = [...originalHeaders];

    let data = JSON.parse(JSON.stringify(originalData)); // Deep copy



    // Mobile-specific column hiding logic

    if (window.matchMedia('(max-width: 900px)').matches) {

        let columnsToHide = [];

        if (title === 'Отчет по продажам') {

            columnsToHide = ['Терминал'];

        } else if (title === 'Список продаж') {

            // Check if grouped data based on headers

            if (originalHeaders.length === 3 && originalHeaders[0] === 'Адрес' && originalHeaders[1] === 'Количество' && originalHeaders[2] === 'Сумма') {

                // Grouped data, no 'Автомат' column to hide

                columnsToHide = []; // Or any other columns specific to grouped mobile view

            } else {

                // Non-grouped data

                columnsToHide = ['Возврат?', 'Автомат'];

            }

        } else if (title === 'Отчет по событиям') {

            columnsToHide = ['Город', 'Автомат'];

        } else if (title === 'Журнал движений') { // New rule for the main inventory log table

            columnsToHide = ['ID Терминала'];

        } else if (title === 'Продажи (база)') {

            columnsToHide = ['Автомат'];

        } else if (title === 'Автоматы') {

            columnsToHide = ['Автомат'];

        }



        if (columnsToHide.length > 0) {

            const indicesToHide = [];

            headers.forEach((header, index) => {

                if (columnsToHide.includes(header)) {

                    indicesToHide.push(index);

                }

            });



            // Adjust rawHtmlColumns based on which columns are being hidden
            const adjustedHtmlColumns = rawHtmlColumns.map(colIndex => {
                // Count how many hidden columns appear before this column
                const shift = indicesToHide.filter(hiddenIndex => hiddenIndex < colIndex).length;
                return colIndex - shift;
            });

            // Now, use the adjusted array for the rest of the function
            rawHtmlColumns = adjustedHtmlColumns;

            // Filter headers
            headers = headers.filter((_, index) => !indicesToHide.includes(index));



            // Filter data

            data = data.map(row => row.filter((_, index) => !indicesToHide.includes(index)));

        }

    }



    let summaryHtml = `<h4 class="mt-4 mb-3">${title}</h4>`;

    // Special summary formatting for DB Sales (use analytics totals if present)
    if (title === 'Продажи (база)' && result.analytics && result.analytics.totals) {
        try {
            const t = result.analytics.totals || {};
            const cashVal = parseSumString(t.cash_sum || 0);
            const cashlessVal = parseSumString(t.cashless_sum || 0);
            const totalVal = parseSumString(t.total_sum || 0);
            const otherValRaw = totalVal - (cashVal + cashlessVal);
            const otherVal = otherValRaw > 0 ? otherValRaw : 0;
            const overall = cashVal + cashlessVal; // Общая сумма = безнал + нал
            summaryHtml += `<p class="lead">Общая сумма: <strong>${formatSum(overall)} ₽</strong> (Безнал: ${formatSum(cashlessVal)} ₽, Нал: ${formatSum(cashVal)} ₽, Прочее ${formatSum(otherVal)} ₽)</p>`;
        } catch(_) {
            // Fallback to default behavior if parsing fails
            if (result.total_overall_sum !== undefined) {
                summaryHtml += `<p class="lead">Общая сумма: <strong>${formatSum(parseSumString(result.total_overall_sum))} ₽</strong></p>`;
            }
        }
    } else if (result.total_overall_sum !== undefined) {

        summaryHtml += `<p class="lead">Общая сумма: <strong>${formatSum(parseSumString(result.total_overall_sum))} ₽</strong>`;

        if (title === 'Отчет по продажам' && result.total_cash_sum !== undefined) {

            // Order: Безнал, Нал
            summaryHtml += ` (Безнал: ${formatSum(parseSumString(result.total_cashless_sum))} ₽, Нал: ${formatSum(parseSumString(result.total_cash_sum))} ₽)`;

        }

        summaryHtml += `</p>`;

    } else if (title === 'Банк (возвраты)' && result.total_overall_sum !== undefined) {

        const reportTitle = document.getElementById('isRefundsOnlyFilter')?.checked ? "Общая сумма возвратов:" : "Общая сумма поступлений по банку:";

        summaryHtml += `<p class="lead">${reportTitle} <strong>${formatSum(parseSumString(result.total_overall_sum))} ₽</strong></p>`;

    }



    let tableHtml = `<div class="table-container ${mode === 'fit' ? 'table-mode-fit' : 'table-mode-scroll'}">`;

        tableHtml += '<table id="'+containerId+'-table" class="table table-striped table-bordered table-hover vendista-table"><thead><tr><th class="sortable text-center" style="width: 10%;">№</th>';

    headers.forEach((h, hIndex) => {

        let headerClass = '';

        if (isNumericColumn(h)) {

            headerClass = 'text-end';

        }



        let headerWidthStyle = '';

        // Specific width classes for grouped sales list

        if (title === 'Список продаж' && originalHeaders.length === 3 && originalHeaders[0] === 'Адрес' && originalHeaders[1] === 'Количество' && originalHeaders[2] === 'Сумма') {

            if (h === 'Адрес') headerWidthStyle = 'width: 70%;';

            else if (h === 'Количество') headerWidthStyle = 'width: 5%;';

            else if (h === 'Сумма') headerWidthStyle = 'width: 15%;';

        }



        tableHtml += `<th class="sortable ${headerClass}" style="${headerWidthStyle}">${escapeHtml(h)}</th>`;

    });

    tableHtml += '</tr></thead><tbody>';

    data.forEach((row, rowIndex) => {

        const allowed = new Set(['table-danger','table-warning','table-info','fw-bold','table-success','table-primary','table-secondary']);

        const rawClass = result.rowClasses ? String(result.rowClasses[rowIndex]||'') : '';

        const rowClass = rawClass.split(/\s+/).filter(c => allowed.has(c)).join(' ');

        tableHtml += `<tr class="${rowClass}">`;

        tableHtml += `<td class="text-center">${rowIndex + 1}</td>`;

        row.forEach((cell, cellIndex) => {

            const header = headers[cellIndex];

            let cellClass = '';

            if (isNumericColumn(header)) {

                cellClass = 'text-end';

            } else {

                cellClass = 'wrap';

            }



            // Specific width classes for grouped sales list

            if (title === 'Список продаж' && originalHeaders.length === 3 && originalHeaders[0] === 'Адрес' && originalHeaders[1] === 'Количество' && originalHeaders[2] === 'Сумма') {

                if (header === 'Адрес') cellClass += ' col-address';

                else if (header === 'Количество') cellClass += ' col-quantity';

                else if (header === 'Сумма') cellClass += ' col-sum';

            }



            tableHtml += `<td class="${cellClass}">${rawHtmlColumns.includes(cellIndex) ? cell : escapeHtml(cell)}</td>`;

        });

        tableHtml += '</tr>';

    });

    tableHtml += '</tbody></table></div>';



    // Keep original heading and summary; toolbar will restructure into one line

    container.innerHTML = summaryHtml + tableHtml;

    try { __addCsvToolbar(containerId); } catch(_){}



    const table = container.querySelector('table');

    if (table) {

        makeTableSortable(table);

    }



    // Tweak index column and force wrapping for address columns (any table)

    try {

        const tbl = container.querySelector('table');

        if (tbl) {

            const th0 = tbl.querySelector('thead th:first-child');

            if (th0) { th0.classList.add('col-index'); th0.style.width='1%'; th0.style.whiteSpace='nowrap'; }

            tbl.querySelectorAll('tbody tr').forEach(tr => { const c = tr.cells && tr.cells[0]; if (c) c.classList.add('col-index'); });

            // Detect address-like columns by header text and wrap them

            const headCells = Array.from(tbl.querySelectorAll('thead th'));

            const addrIdxs = [];

            headCells.forEach((th, i) => {

                const t = (th.textContent || '').trim().toLowerCase();

                if (t && (t.includes('адрес') || t.includes('address'))) addrIdxs.push(i);

            });

            if (addrIdxs.length){

                addrIdxs.forEach(idx => {

                    const sel = `thead th:nth-child(${idx+1}), tbody td:nth-child(${idx+1})`;

                    tbl.querySelectorAll(sel).forEach(c => c.classList.add('wrap'));

                });

            }

        }

    } catch(_){}



    // Explicitly trigger interactivity scripts

    try {

        if (window.TableResizer && window.TableResizer.applyAll) {

            window.TableResizer.applyAll();

        }

        if (window.applyScales) { // from mobile-extras.js

            window.applyScales();

        }

    } catch (e) {

        console.error('Error applying table interactivity:', e);

    }

}

function getSharedParams() {
    let machineData = $('#machineId').select2('data')[0];
    if (machineData && !machineData.terminal_id) {
        const storedMachineData = JSON.parse(localStorage.getItem('selectedMachine'));
        if (storedMachineData && storedMachineData.id == machineData.id) {
            machineData = storedMachineData;
        }
    }
    return {
        token: getAuthValue('token'),
        ownerId: getAuthValue('owner_id'),
        memberSessionToken: getAuthValue('member_session_token'),
        MachineId: machineData ? machineData.id : null,
        TermId: machineData ? machineData.terminal_id : null,
        
        DateFrom: $('#dateFrom').val(),
        DateTo: $('#dateTo').val(),
        FilterText: $('#filterText').val()
    };
}

async function apiCall(endpoint, params){
    const payload = { ...(params || {}) };
    if (!payload.ownerId) payload.ownerId = getAuthValue('owner_id');
    if (!payload.token) payload.token = getAuthValue('token');
    if (!payload.memberSessionToken) payload.memberSessionToken = getAuthValue('member_session_token');
    return fetch(`/api/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    }).then(async function(response){
        if (!response.ok){
            if (response.status === 401){
                try{ logout(); }catch(_){}
            }
            let error = {};
            try{ error = await response.json(); }catch(_){}
            throw new Error((error && (error.error || error.message)) || `Ошибка сервера (статус ${response.status})`);
        }
        return response.json();
    });
}

function handleLoadSales() {
    showLoading('sales-result-container');
    const params = getSharedParams();
    params.ItemsOnPage = 20000; // Явно запрашиваем большое количество записей
    apiCall('updateDataSales', params)
        .then(result => {
            cachedSalesData = result;
            // Process result.data to format sums (brute force for all numbers)
            const headers = result.headers; // Get headers for date column check
            result.data = result.data.map(row => {
                return row.map((cell, cellIndex) => {
                    // Skip formatting for date columns
                    if (isDateColumn(headers[cellIndex])) {
                        return cell;
                    }
                    // Format only cells that are purely numeric (no letters)
                    if (typeof cell === 'string') {
                        const s = cell.trim();
                        if (/^[\d\s.,-]+$/.test(s)) {
                            const n = parseSumString(s);
                            if (!isNaN(n)) return formatSum(n);
                        }
                    }
                    return cell; // Return as is
                });
            });
            renderVendistaTable('sales-result-container', result, 'Отчет по продажам', 'fit');
        })
        .catch(err => showError(err, 'sales-result-container'));
}

function handleLoadSalesList() {
  showLoading('sales-list-result-container');
  const params = getSharedParams();
  params.SellTypes = $('#sellTypeFilter').val();

  params.Grouping = $('#groupingFilter').prop('checked');
  
  apiCall('getSalesListData', params)
    .then(result => {
      cachedSalesListData = result;
      // Process result.data to format sums (brute force for all numbers)
      const headers = result.headers; // Get headers for date column check
      result.data = result.data.map(row => {
          return row.map((cell, cellIndex) => {
              if (isDateColumn(headers[cellIndex])) return cell;
              if (typeof cell === 'string') {
                  const s = cell.trim();
                  if (/^[\d\s.,-]+$/.test(s)) {
                      const n = parseSumString(s);
                      if (!isNaN(n)) return formatSum(n);
                  }
              }
              return cell;
          });
      });
      renderVendistaTable('sales-list-result-container', result, 'Список продаж', 'fit');
      
      if (result.analytics) {
        $('#sales-list-analytics-container').html(renderSalesListAnalytics(result.analytics));
        const showAnalytics = $('#showSalesListAnalyticsCheck').prop('checked');
        if (showAnalytics) {
            $('#sales-list-analytics-container').show();
        } else {
            $('#sales-list-analytics-container').hide();
        }
      } else {
        $('#sales-list-analytics-container').hide().empty();
      }
    })
    .catch(err => showError(err, 'sales-list-result-container'));
}

function handleLoadEvents() {
  showLoading('events-result-container');
  apiCall('updateDataEvents', getSharedParams())
    .then(result => {
    cachedEventsData = result;
    // Process result.data to format sums (brute force for all numbers)
    const headers = result.headers; // Get headers for date column check
    result.data = result.data.map(row => {
        return row.map((cell, cellIndex) => {
            if (isDateColumn(headers[cellIndex])) return cell;
            if (typeof cell === 'string') {
                const s = cell.trim();
                if (/^[\d\s.,-]+$/.test(s)) {
                    const n = parseSumString(s);
                    if (!isNaN(n)) return formatSum(n);
                }
            }
            return cell;
        });
    });
    renderVendistaTable('events-result-container', result, 'Отчет по событиям', 'scroll');
    if (result.analytics) {
      $('#events-analytics-container').html(renderEventsAnalytics(result.analytics));
    }
  }).catch(err => showError(err, 'events-result-container'));
}

function handleLoadRefunds() {
  showLoading('refunds-result-container');
  const params = getSharedParams();
  params.isRefundsOnly = $('#isRefundsOnlyFilter').prop('checked');
  params.ownerId = getAuthValue('owner_id'); // Add ownerId
  apiCall('updateDataRefunds', params)
    .then(result => {
    cachedRefundsData = result;
    renderVendistaTable('refunds-result-container', result, 'Банк (возвраты)', 'scroll', result.rawHtmlColumns || []);
  }).catch(err => showError(err, 'refunds-result-container'));
}

function renderSalesListAnalytics(analytics) {
    if (!analytics) return '';
    const totals = analytics.totals;
    let html = '<div class="row g-4">';

    html += `<div class="col-12 col-md-6">
        <div class="card h-100">
            <div class="card-header"><h6 class="m-0">Общая статистика по продажам</h6></div>
            <div class="card-body">
                <ul class="list-group list-group-flush">
                  <li class="list-group-item d-flex justify-content-between align-items-center fw-bold">Всего продаж (сумма): <strong>${formatSum(parseSumString(totals.total_sum))} ₽</strong></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center">Безналичные (сумма/кол-во): <span>${formatSum(parseSumString(totals.cashless_sum))} ₽ / ${totals.cashless_count} шт.</span></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center">Наличные (сумма/кол-во): <span>${formatSum(parseSumString(totals.cash_sum))} ₽ / ${totals.cash_count} шт.</span></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center">Внешний кредит (сумма/кол-во): <span>${formatSum(parseSumString(totals.credit_sum))} ₽ / ${totals.credit_count || 0} шт.</span></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center">Бонусы (сумма/кол-во): <span>${formatSum(parseSumString(totals.bonus_sum))} ₽ / ${totals.bonus_count || 0} шт.</span></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center text-danger">Возвраты (сумма/кол-во): <span>${formatSum(parseSumString(totals.return_sum))} ₽ / ${totals.return_count} шт.</span></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center text-warning">Ошибки (время): <span>${(totals.error_99_count || 0) + (totals.error_98_count || 0) + (totals.error_97_count || 0)} шт.</span></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center text-danger">Ошибки (датчик): <span>${(totals.error_89_count || 0) + (totals.error_88_count || 0) + (totals.error_87_count || 0)} шт.</span></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center text-warning">Лимит времени: <span>${formatSum(parseSumString(totals.error_90_sum))} ₽ / ${totals.error_90_count || 0} шт.</span></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center text-warning">Внесено больше: <span>${formatSum(parseSumString(totals.error_91_sum))} ₽ / ${totals.error_91_count || 0} шт.</span></li>
                </ul>
            </div>
        </div>
    </div>`;

    html += `<div class="col-12 col-md-6">
        <div class="card h-100">
            <div class="card-header"><h6 class="m-0">Топ-20 товаров</h6></div>
            <div class="card-body p-0">
                <div class="table-responsive" style="max-height: 100%; overflow-y: auto;">
                    <table id="top-products-table" class="table table-hover mb-0">
                        <thead><tr><th class="sortable">Товар</th><th class="sortable">Кол-во</th><th class="sortable">Сумма</th></tr></thead>
                        <tbody>`;
    analytics.topProducts.forEach(p => {
        html += `<tr><td>${p.name}</td><td>${p.count}</td><td>${formatSum(parseSumString(p.sum))} ₽</td></tr>`;
    });
    html += `       </tbody>
                    </table>
                </div>
            </div>
        </div>
    </div>`;
    
    html += '</div>';
    setTimeout(() => {
        const topProductsTable = document.getElementById('top-products-table');
        if (topProductsTable) {
            try {
              // Enhance look: borders and sensible widths
              topProductsTable.classList.add('table-bordered');
              const ths = topProductsTable.querySelectorAll('thead th');
              if (ths.length === 3) {
                ths[0].style.width = '60%'; // name
                ths[1].style.width = '20%'; // count
                ths[2].style.width = '20%'; // sum
              }
              // Right align numeric columns (2nd, 3rd)
              topProductsTable.querySelectorAll('tbody tr').forEach(tr => {
                const tds = tr.children;
                if (tds[1]) tds[1].classList.add('text-end');
                if (tds[2]) tds[2].classList.add('text-end');
              });
              // Add CSV + XLS export buttons above the table (no UI text changes)
              const wrapper = topProductsTable.closest('.table-responsive') || topProductsTable.parentElement;
              const host = wrapper && wrapper.parentNode ? wrapper.parentNode : null;
              if (host && !host.querySelector('.csv-export-toolbar')) {
                const bar = document.createElement('div');
                bar.className = 'd-flex justify-content-end mb-2 csv-export-toolbar';
                // CSV
                const btnCsv = document.createElement('button');
                btnCsv.type = 'button';
                btnCsv.className = 'btn btn-sm btn-outline-secondary csv-export-btn me-2';
                btnCsv.setAttribute('aria-label','Export CSV');
                btnCsv.title = 'Export CSV';
                const iCsv = document.createElement('i'); iCsv.className='bi bi-download'; btnCsv.appendChild(iCsv);
                btnCsv.addEventListener('click', function(){
                  const fname = 'top_products_' + new Date().toISOString().slice(0,10) + '.csv';
                  __exportTableToCSV(topProductsTable, fname);
                });
                // XLS
                const btnXls = document.createElement('button');
                btnXls.type = 'button';
                btnXls.className = 'btn btn-sm btn-outline-secondary csv-export-btn';
                btnXls.setAttribute('aria-label','Export Excel');
                btnXls.title = 'Export Excel';
                const iX = document.createElement('i'); iX.className='bi bi-file-earmark-excel'; btnXls.appendChild(iX);
                btnXls.addEventListener('click', function(){
                  const fname = 'top_products_' + new Date().toISOString().slice(0,10) + '.xls';
                  __exportTableToXls(topProductsTable, fname);
                });
                host.insertBefore(bar, wrapper);
                bar.appendChild(btnCsv);
                bar.appendChild(btnXls);
              }
            } catch(_){}
            makeTableSortable(topProductsTable);
        }
    }, 0);
    return html;
}

function renderEventsAnalytics(analytics) {
    if (!analytics) return '';
    let html = '<div class="row g-4">';

    html += `<div class="col-12 col-md-4"><h5>Общая статистика</h5><ul class="list-group">
                  <li class="list-group-item d-flex justify-content-between align-items-center">Всего продаж: <strong>${formatSum(parseSumString(analytics.totals.total))} ₽</strong></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center">Наличные: <span>${formatSum(parseSumString(analytics.totals.cash))} ₽</span></li>
                  <li class="list-group-item d-flex justify-content-between align-items-center">Безналичные: <span>${formatSum(parseSumString(analytics.totals.cashless))} ₽</span></li>
                </ul></div>`;

    html += `<div class="col-12 col-md-4"><h5>Топ-20 товаров</h5><div class="table-responsive"><table class="table table-sm">
                  <thead><tr><th>Товар</th><th>Кол-во</th><th>Сумма</th></tr></thead><tbody>`;
    analytics.topProducts.forEach(p => {
        html += `<tr><td>${p.name}</td><td>${p.count}</td><td>${formatSum(parseSumString(p.sum))} ₽</td></tr>`;
    });
    html += '</tbody></table></div></div>';
    
    html += `<div class="col-12 col-md-4"><h5>Сводка по событиям</h5><div class="table-responsive"><table class="table table-sm">
                  <thead><tr><th>Событие</th><th>Кол-во</th><th>Сумма</th></tr></thead><tbody>`;
    analytics.eventTypes.forEach(e => {
        html += `<tr><td>${e.name}</td><td>${e.count}</td><td>${e.sum > 0 ? formatSum(parseSumString(e.sum)) + ' ₽' : '-'}</td></tr>`;
    });
    html += '</tbody></table></div></div>';

    html += '</div>';
    return html;
}

function loadMachinesReport() {
    showLoading('loader-machines');
    $('#report-container-machines, #error-container-machines').hide();
    $('#refreshMachinesBtn').prop('disabled', true);
    const filters = {
        showWorking: $('#showWorking').prop('checked'),
        showWarning: $('#showWarning').prop('checked'),
        showFailed: $('#showFailed').prop('checked'),
        token: getAuthValue('token')
    };
    apiCall('getMachineData', filters)
        .then(showMachinesReport)
        .catch(showMachinesError);
}

function showMachinesReport(response) {
    const container = document.getElementById('machines-result-container');
    if (!container) return;

    $('#loader-machines').html('').hide();
    $('#refreshMachinesBtn').prop('disabled', false);

    if (!response.success) {
        showMachinesError({ message: response.error });
        return;
    }

    const items = response.items || [];
    $('#report-container-machines').show();
    $('#total-count').text(response.total || items.length);

    var headers = ['Автомат', 'Адрес', 'Статус', 'Выручка (сумма/шт)', 'Последняя продажа'];
    var data = [];
    var rowClasses = [];
    items.forEach(function(item){
        var name = item.name || '';
        var addr = item.address || '';
        var status = item.statusText || '';
        var salesText = formatSum(parseSumString(item.dailySalesSum)) + ' ₽ / ' + (item.dailySalesCount || 0) + ' шт.';
        var last = item.lastSaleAgo || '';
        data.push([ name, addr, status, salesText, last ]);
        rowClasses.push(item.rowClass || '');
    });
    var result = { headers: headers, data: data, rowClasses: rowClasses };
    renderVendistaTable('machines-result-container', result, 'Автоматы', 'fit');
    $('#lastUpdated').text(`Обновлено: ${new Date().toLocaleTimeString()}`);
}

function showMachinesError(error) {
    $('#loader-machines').html('').hide();
    $('#refreshMachinesBtn').prop('disabled', false);
    $('#error-container-machines').text('Произошла ошибка: ' + error.message).show();
}

function parseCellForSort(text) {
    const dateMatch = text.match(/(\d{2})\.(\d{2})\.(\d{4}), (\d{2}):(\d{2}):(\d{2})/);
    if (dateMatch) {
        return new Date(`${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}T${dateMatch[4]}:${dateMatch[5]}:${dateMatch[6]}`).getTime();
    }
    const num = parseFloat(text.replace(/[^\d.,-]/g, '').replace(',', '.'));
    return isNaN(num) ? text.toLowerCase() : num;
}

function makeTableSortable(table) {
    if (!table) return;
    const headers = Array.from(table.querySelectorAll('th.sortable'));
    headers.forEach((header) => {
        header.addEventListener('click', () => {
            const tbody = table.querySelector('tbody');
            if (!tbody) return;
            const rows = Array.from(tbody.querySelectorAll('tr'));
            const totalRow = rows.find(r => r.cells[1] && r.cells[1].innerText.trim() === 'ИТОГО');
            const dataRows = totalRow ? rows.filter(r => r !== totalRow) : rows;
            const isAsc = header.dataset.sortDirection === 'asc';
            const newDirection = isAsc ? 'desc' : 'asc';
            const headerIndex = Array.from(header.parentNode.children).indexOf(header);

            headers.forEach(h => delete h.dataset.sortDirection);
            header.dataset.sortDirection = newDirection;

            dataRows.sort((a, b) => {
                const valA = parseCellForSort(a.cells[headerIndex].innerText);
                const valB = parseCellForSort(b.cells[headerIndex].innerText);

                if (valA < valB) return newDirection === 'asc' ? -1 : 1;
                if (valA > valB) return newDirection === 'asc' ? 1 : -1;
                return 0;
            });

            tbody.innerHTML = '';
            dataRows.forEach(row => tbody.appendChild(row));
            if (totalRow) tbody.appendChild(totalRow);
        });
    });
}

function logout() {
    clearAuthStorageAll();
    window.location.href = 'login.html';
}

function clearAuthStorageAll() {
    ['token','user_id','owner_id','email','member_id','member_login','member_display_name','member_is_admin','member_session_token','auth_mode'].forEach(function(k){
        try { localStorage.removeItem(k); } catch(_){}
        try { sessionStorage.removeItem(k); } catch(_){}
    });
}

function persistAuthIdentity(storage, payload) {
    if (!storage || !payload) return;
    storage.setItem('token', payload.token || '');
    storage.setItem('user_id', payload.user_id != null ? String(payload.user_id) : '');
    storage.setItem('owner_id', payload.owner_id != null ? String(payload.owner_id) : '');
    if (payload.member_id != null) storage.setItem('member_id', String(payload.member_id));
    else storage.removeItem('member_id');
    if (payload.member_login != null) storage.setItem('member_login', String(payload.member_login));
    else storage.removeItem('member_login');
    if (payload.member_display_name != null) storage.setItem('member_display_name', String(payload.member_display_name));
    else storage.removeItem('member_display_name');
    if (payload.member_is_admin != null) storage.setItem('member_is_admin', payload.member_is_admin ? '1' : '0');
    else storage.removeItem('member_is_admin');
    if (payload.member_session_token) storage.setItem('member_session_token', String(payload.member_session_token));
    else storage.removeItem('member_session_token');
    storage.setItem('auth_mode', payload.auth_mode || (payload.member_id ? 'member' : 'owner'));
}

document.addEventListener('DOMContentLoaded', function() {
    let inTokenMode = false;

    if (window.location.pathname.endsWith('login.html')) {
        const loginForm = document.getElementById('loginForm');
        if (loginForm) {
            loginForm.addEventListener('submit', async (e) => {
                if (e && e.cancelable) e.preventDefault();
                
                const loginInput = document.getElementById('login');
                const passwordInput = document.getElementById('password');
                const tokenInput = document.getElementById('token');
                const passwordGroup = passwordInput.closest('.form-floating');
                const tokenGroup = document.getElementById('token-group');
                const errorMessageDiv = document.getElementById('error-message');
                const submitButton = loginForm.querySelector('button[type="submit"]');

                const login = loginInput.value;
                const password = passwordInput.value;

                if (!inTokenMode && login === 'artful' && password === 'artfuladmin') {
                    inTokenMode = true;
                    passwordGroup.classList.add('d-none');
                    tokenGroup.classList.remove('d-none');
                    loginInput.disabled = true; // Lock login input
                    submitButton.textContent = 'Войти с токеном';
                    return; // Wait for user to enter token and click again
                }

                errorMessageDiv.classList.add('d-none');
                submitButton.disabled = true;
                submitButton.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Вход...';

                try {
                    let token;
                    let authMode = 'owner';
                    let memberAuthData = null;

                    if (inTokenMode) {
                        token = tokenInput.value;
                        if (!token) {
                            throw new Error('Токен не может быть пустым.');
                        }
                    } else {
                        const memberResponse = await fetch(`/api/member-auth/login`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ login, password })
                        });
                        if (memberResponse.ok) {
                            memberAuthData = await memberResponse.json();
                            authMode = 'member';
                            token = memberAuthData.token;
                        } else {
                            const tokenResponse = await fetch(`/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password }) });
                            const tokenData = await tokenResponse.json();
                            if (!tokenResponse.ok) {
                                throw new Error(tokenData.error || 'Неверный логин или пароль.');
                            }
                            token = tokenData.token;
                        }
                    }

                    const rememberMe = document.getElementById('rememberMe').checked;
                    const storage = rememberMe ? localStorage : sessionStorage;
                    clearAuthStorageAll();

                    let userData = null;
                    if (authMode === 'member' && memberAuthData) {
                        userData = {
                            id: memberAuthData.user_id,
                            owner_id: memberAuthData.owner_id
                        };
                        persistAuthIdentity(storage, {
                            token,
                            user_id: memberAuthData.user_id,
                            owner_id: memberAuthData.owner_id,
                            member_id: memberAuthData.member_id,
                            member_login: memberAuthData.member_login,
                            member_display_name: memberAuthData.member_display_name,
                            member_is_admin: memberAuthData.member_is_admin,
                            member_session_token: memberAuthData.member_session_token,
                            auth_mode: 'member'
                        });
                    } else {
                        const userResponse = await fetch(`/api/users/me?token=${token}`);
                        if (!userResponse.ok) {
                            throw new Error('Не удалось получить данные пользователя. Возможно, токен недействителен.');
                        }
                        userData = await userResponse.json();
                        persistAuthIdentity(storage, {
                            token,
                            user_id: userData.id,
                            owner_id: userData.owner_id,
                            auth_mode: 'owner'
                        });
                    }

                    // Track login in local DB and check consent
                    try {
                        // Only track when user performed email+password login
                        if (authMode !== 'member' && /@/.test(String(login||''))){
                        const trackRes = await fetch('/api/users/track-login', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ email: login, user_id: userData.id, owner_id: userData.owner_id, token })
                        });
                        const trackJson = await trackRes.json();
                        if (trackRes.ok && trackJson && trackJson.success && (trackJson.needs_consent === true || String(trackJson.needs_consent) === 'true')) {
                            const modal = document.getElementById('pdConsentModal');
                            const closeBtn = document.getElementById('pdConsentCloseBtn');
                            const declineBtn = document.getElementById('pdConsentDeclineBtn');
                            const acceptBtn = document.getElementById('pdConsentAcceptBtn');
                            if (modal && closeBtn && declineBtn && acceptBtn) {
                                modal.style.display = 'block';
                                const end = () => { try{ modal.style.display='none'; }catch(_){} };
                                closeBtn.onclick = () => { end(); };
                                declineBtn.onclick = () => { end(); };
                                acceptBtn.onclick = async () => {
                                    try{
                                        const r = await fetch('/api/users/consent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: login, user_id: userData.id }) });
                                        const j = await r.json();
                                        if (!r.ok || j.success === false) { console.warn('consent failed', j && j.error); }
                                    } catch(e) { console.warn('consent error', e); }
                                    end();
                                    window.location.href = 'dashboard.html';
                                };
                                return; // wait for consent
                            }
                        }
                        }
                    } catch (e) {
                        console.warn('track-login failed', e);
                    }
                    window.location.href = 'dashboard.html';

                } catch (error) {
                    errorMessageDiv.textContent = error.message || 'Ошибка сети. Попробуйте снова.';
                    errorMessageDiv.classList.remove('d-none');
                } finally {
                    submitButton.disabled = false;
                    submitButton.innerHTML = inTokenMode ? 'Войти с токеном' : 'Войти';
                }
            });
        }
    } else if (document.body.dataset.page === 'dashboard') {
        const today = new Date().toISOString().split('T')[0];
        $('#dateFrom').val(today);
        $('#dateTo').val('');
        
        // Определяем ближайший контейнер для привязки ширины
        $('#machineId').select2({
            width: 'resolve',
            dropdownAutoWidth: false,
            dropdownParent: $('body'),
            dropdownCssClass: 'vendroom-dropdown-fixed',
            selectionCssClass: 'vendroom-select-fixed',
            theme: "bootstrap-5",
            allowClear: true,
            placeholder: "Все терминалы",
            ajax: {
                transport: (params, success, failure) => {
                    const cachedList = (window.__machineCache && window.__machineCache.read) ? window.__machineCache.read() : localStorage.getItem('machineListCache');
                    if (cachedList) {
                        try {
                            const machineList = __normalizeMachineArray(JSON.parse(cachedList));
                            __applyMachineVisibilityToMachineList(machineList)
                                .then(filtered => success({ results: filtered }))
                                .catch(() => success({ results: machineList }));
                        } catch (e) {
                            // If cache is invalid, fetch from API
                            if (window.__machineCache && window.__machineCache.clear) window.__machineCache.clear();
                            else localStorage.removeItem('machineListCache');
                            apiCall('machineList', { token: getAuthValue('token'), ownerId: getAuthValue('owner_id') })
                                .then(data => {
                                    const machineList = __normalizeMachineArray(data);
                                    if (window.__machineCache && window.__machineCache.write) window.__machineCache.write(machineList);
                                    else localStorage.setItem('machineListCache', JSON.stringify(machineList));
                                    return __applyMachineVisibilityToMachineList(machineList)
                                        .then(filtered => success({ results: filtered }))
                                        .catch(() => success({ results: machineList }));
                                })
                                .catch(failure);
                        }
                        return;
                    }
                    apiCall('machineList', { token: getAuthValue('token'), ownerId: getAuthValue('owner_id') })
                        .then(data => {
                            const normalized = __normalizeMachineArray(data);
                            machineList = normalized;
                            if (window.__machineCache && window.__machineCache.write) window.__machineCache.write(normalized);
                            else localStorage.setItem('machineListCache', JSON.stringify(normalized));
                            return __applyMachineVisibilityToMachineList(normalized)
                                .then(filtered => success({ results: filtered }))
                                .catch(() => success({ results: normalized }));
                        })
                        .catch(failure);
                },
                processResults: (data, params) => {
                    params.term = params.term || '';
                    const searchLower = params.term.toLowerCase();
                    const normalized = __normalizeMachineArray(data);
                    const filtered = searchLower ? normalized.filter(item => item.text.toLowerCase().includes(searchLower)) : normalized;
                    return { results: filtered };
                },
                cache: true
            }
        });
        // Подгон ширины дропдауна под ширину поля
        $('#machineId').off('select2:open.__fit').on('select2:open.__fit', function(){
          try{
            var inst = $(this).data('select2');
            var $cont = inst && inst.$container;
            var $drop = $('.select2-container--open .select2-dropdown');
            if($cont && $drop && $drop.length){
              var w = $cont.outerWidth();
              var dropEl = $drop.get(0);
              if (dropEl && dropEl.style) {
                dropEl.style.setProperty('width', w + 'px', 'important');
                dropEl.style.setProperty('max-width', w + 'px', 'important');
                dropEl.style.setProperty('min-width', w + 'px', 'important');
                dropEl.style.setProperty('left', '0', 'important');
              }
              $drop.css({position:'absolute', 'white-space':'normal', 'word-break':'break-word'});
            }
          }catch(_){}
        });
        // Подгон ширины дропдауна под ширину поля
        $('#machineId').off('select2:open.__fit').on('select2:open.__fit', function(){
          try{
            var inst = $(this).data('select2');
            var $cont = inst && inst.$container;
            var $drop = $('.select2-container--open .select2-dropdown');
            if($cont && $drop && $drop.length){
              var w = $cont.outerWidth();
              var dropEl = $drop.get(0);
              if (dropEl && dropEl.style) {
                dropEl.style.setProperty('width', w + 'px', 'important');
                dropEl.style.setProperty('min-width', w + 'px', 'important');
                dropEl.style.setProperty('max-width', w + 'px', 'important');
                dropEl.style.setProperty('left', '0', 'important');
              }
              $drop.css({position:'absolute'});
            }
          }catch(_){}
        });

        // Rebind dropdownParent to offcanvas to allow focusing the search input on mobile
        document.addEventListener('shown.bs.offcanvas', function(ev){
            try {
                var oc = ev.target;
                if (!oc || !oc.id) return;
                if (!$('#machineId').data('select2')) return;
                // Reinit with new parent
                $('#machineId').select2('destroy').select2({
                    theme: "bootstrap-5",
                    allowClear: true,
                    placeholder: "Все терминалы",
                    width: 'resolve',
                    dropdownAutoWidth: false,
                    dropdownParent: $(oc),
                    selectionCssClass: 'vendista-select2 vendista-select2--xxs',
                    dropdownCssClass: 'vendroom-dropdown-fixed',
                    ajax: {
                        transport: (params, success, failure) => {
                            const cachedList = (window.__machineCache && window.__machineCache.read) ? window.__machineCache.read() : localStorage.getItem('machineListCache');
                            if (cachedList) {
                                try { machineList = JSON.parse(cachedList); } catch(e){ machineList = []; }
                                machineList = __normalizeMachineArray({results: machineList});
                                __applyMachineVisibilityToMachineList(machineList)
                                    .then(filtered => success({ results: filtered }))
                                    .catch(() => success({ results: machineList }));
                                return;
                            }
                            apiCall('machineList', { token: getAuthValue('token'), ownerId: getAuthValue('owner_id') })
                                .then(data => {
                                    const normalized = __normalizeMachineArray(data);
                                    machineList = normalized;
                                    if (window.__machineCache && window.__machineCache.write) window.__machineCache.write(normalized);
                                    else localStorage.setItem('machineListCache', JSON.stringify(normalized));
                                    return __applyMachineVisibilityToMachineList(normalized)
                                        .then(filtered => success({ results: filtered }))
                                        .catch(() => success({ results: normalized }));
                                })
                                .catch(failure);
                        },
                        processResults: (data, params) => {
                            params = params || {}; params.term = params.term || '';
                            var normalized = __normalizeMachineArray(data);
                            var filtered = params.term ? normalized.filter(function(it){ return it.text.toLowerCase().includes(params.term.toLowerCase()); }) : normalized;
                            return { results: filtered };
                        },
                        delay: 150,
                        cache: true
                    }
                });
                try{
                  $('#machineId').off('select2:open.__fit').on('select2:open.__fit', function(){
                    var inst = $(this).data('select2');
                    var $cont = inst && inst.$container;
                    var $drop = $('.select2-container--open .select2-dropdown');
                    if ($cont && $drop && $drop.length){
                      var w = $cont.outerWidth();
                      var dropEl = $drop.get(0);
                      if (dropEl && dropEl.style) {
                        dropEl.style.setProperty('width', w + 'px', 'important');
                        dropEl.style.setProperty('max-width', w + 'px', 'important');
                        dropEl.style.setProperty('min-width', w + 'px', 'important');
                        dropEl.style.setProperty('left', '0', 'important');
                      }
                      $drop.css({position:'absolute', 'white-space':'normal', 'word-break':'break-word'});
                    }
                  });
                }catch(_){ }
            } catch(e) {}
        });
    
        const selectedMachine = JSON.parse(localStorage.getItem('selectedMachine'));
        if (selectedMachine && selectedMachine.id) {
            const newOption = new Option(selectedMachine.text, selectedMachine.id, true, true);
            $('#machineId').append(newOption).trigger('change');
        }

        // --- UNIFIED FILTER AND REFRESH LOGIC ---
        function refreshActiveTab() {
            const activeTabId = $('.nav-link.active[data-bs-toggle="tab"]').attr('id');
            console.log("Refreshing tab:", activeTabId);
            if (activeTabId === 'nav-overview-tab') {
                if (typeof window.loadOverview === 'function') window.loadOverview();
            }
            else if (activeTabId === 'nav-sales-tab') handleLoadSales();
            else if (activeTabId === 'nav-sales-list-tab') handleLoadSalesList();
            else if (activeTabId === 'nav-sales-list-db-tab') runSyncAndRefreshDbView(); // Use the new orchestrator
            else if (activeTabId === 'nav-events-tab') handleLoadEvents();
            else if (activeTabId === 'nav-refunds-tab') handleLoadRefunds();
            else if (activeTabId === 'nav-machines-tab') loadMachinesReport();
        }

        // Attach the unified handler to all relevant GLOBAL filters
        $('#machineId, #dateFrom, #dateTo, #filterText').on('change', refreshActiveTab);
        
        // Attach handlers for LOCAL filters
        $('#sellTypeFilter, #groupingFilter, #isRefundsOnlyFilter').on('change', refreshActiveTab);

        $('#nav-refresh-link').on('click', (e) => {
            e.preventDefault();
            runSilentDbSync({ force: true }); // Принудительная синхронизация по явному действию пользователя
            refreshActiveTab();
        });
        
        // Initial load
        handleLoadSales();
        runSilentDbSync(); // Запускаем фоновую синхронизацию с БД

        // Inject "Продажи (база)" tab dynamically - REMOVED (Moved to HTML)
        try {
            // Initializing DB filters logic for the static tab
            var tabContent = document.getElementById('nav-tabContent');
            if (tabContent) {
                 // Make the DB filters compact and consistent using Select2 (like inventory_log)
                try {
                  var $dbSel = $('#db-sellTypeFilter');
                  if ($dbSel.length && !$dbSel.data('select2')){
                    $dbSel.select2({
                      theme: 'bootstrap-5',
                      width: '100%', dropdownAutoWidth: false,
                      dropdownParent: $('body'),
                      minimumResultsForSearch: Infinity,
                      selectionCssClass: 'vendista-select2 vendista-select2--xxs',
                      dropdownCssClass: 'vendista-select2 vendista-select2--xxs vendista-select2-dropdown'
                    });
                  }
                } catch(_) {}
            }
        } catch(_) {}

        $('button[data-bs-toggle="tab"]').on('shown.bs.tab', function(e) {
            const targetId = $(e.target).attr('id');
            if (targetId === 'nav-sales-tab' && !cachedSalesData) handleLoadSales();
            if (targetId === 'nav-sales-list-tab' && !cachedSalesListData) handleLoadSalesList();
            if (targetId === 'nav-sales-list-db-tab') runSyncAndRefreshDbView(); // Use the new orchestrator
            if (targetId === 'nav-events-tab' && !cachedEventsData) handleLoadEvents();
            if (targetId === 'nav-refunds-tab' && !cachedRefundsData) handleLoadRefunds();
            if (targetId === 'nav-machines-tab') loadMachinesReport();
        });
        
        // --- DB Tab Specific Filters Handler ---
        $(document).on('change', '#db-sellTypeFilter, #db-groupingFilter, #db-groupByDateFilter', function() {
            if (this && this.id === 'db-groupByDateFilter' && $('#db-groupByDateFilter').is(':checked')) {
                // Avoid ambiguous UI state: by-date is a dedicated aggregation mode.
                $('#db-groupingFilter').prop('checked', false);
            }
            if ($('#nav-sales-list-db-tab').hasClass('active')) {
                handleLoadSalesListDb(1);
            }
        });

        $('.form-check-input[data-bs-target]').on('change', function() {
            const target = $($(this).data('bs-target'));
            if (this.checked) {
                target.show();
            } else {
                target.hide();
            }
            if ($(this).attr('id') === 'showSalesListAnalyticsCheck') {
                // This was the old API-based tab, now does nothing extra
            }
        }).trigger('change');

        $('#refreshMachinesBtn, .filter-checkbox').on('click', loadMachinesReport);

        $(document).on('click', '.cancel-transaction-btn', function() {
            const transactionId = $(this).data('id');
            const row = $(this).closest('tr');
            const date = row.find('td:eq(1)').text();
            const terminal = row.find('td:eq(2)').text();
            const amount = row.find('td:eq(5)').text();

            if (confirm(`Вы уверены, что хотите отменить транзакцию?\n\nID: ${transactionId}\nДата: ${date}\nАвтомат: ${terminal}\nСумма: ${amount}`)) {
                apiCall('cancelTransaction', { id: transactionId, token: getAuthValue('token') })
                    .then(result => {
                        if (result.success) {
                            alert('Транзакция успешно отменена.');
                            handleLoadRefunds(); // Refresh the table
                        } else {
                            alert(`Не удалось отменить транзакцию: ${result.error}`);
                        }
                    })
                    .catch(error => {
                        alert(`Произошла ошибка: ${error.message}`);
                    });
            }
        });

        const logoutButton = document.getElementById('logoutButton');
        if(logoutButton) {
            logoutButton.addEventListener('click', logout);
        }
    }
});

let currentDbPage = 1;

// ---- Unified pagination helpers ----
const __PAGE_SIZES = [50,100,200,500];
function __getPageSize(key, def){ try{ const v=parseInt(localStorage.getItem(key)||String(def),10); return (__PAGE_SIZES.indexOf(v)>=0)?v:def; }catch(_){ return def; } }
function __setPageSize(key, val){ try{ localStorage.setItem(key, String(val)); }catch(_){ } }
function __renderStandardPagination($container, page, totalPages, storageKey, onPageChange){
  if (!totalPages || totalPages<=1){ try{$container.empty();}catch(_){ } return; }
  function btn(p, text, disabled, active){ return `<li class="page-item ${disabled?'disabled':''} ${active?'active':''}"><a class="page-link" href="#" data-page="${p}">${text}</a></li>`; }
  const items=[];
  items.push(btn(1,'«', page===1, false));
  items.push(btn(Math.max(1,page-1),'‹', page===1, false));
  const w=2; const start=Math.max(1,page-w); const end=Math.min(totalPages,page+w);
  if (start>1) items.push(btn(1,'1', false, page===1));
  if (start>2) items.push('<li class="page-item disabled"><span class="page-link">…</span></li>');
  for(let i=start;i<=end;i++){ items.push(btn(i,String(i),false,i===page)); }
  if (end<totalPages-1) items.push('<li class="page-item disabled"><span class="page-link">…</span></li>');
  if (end<totalPages) items.push(btn(totalPages,String(totalPages),false,page===totalPages));
  items.push(btn(Math.min(totalPages,page+1),'›', page===totalPages, false));
  items.push(btn(totalPages,'»', page===totalPages, false));
  const saved = __getPageSize(storageKey, 100);
  const sel = `
    <div class="d-flex align-items-center flex-nowrap">
      <label for="pg-size-${storageKey}" class="form-label me-2 mb-0">На странице</label>
      <select id="pg-size-${storageKey}" class="form-select form-select-sm" style="width:auto; min-width:86px;">
        ${__PAGE_SIZES.map(x=>`<option value="${x}" ${x===saved?'selected':''}>${x}</option>`).join('')}
      </select>
    </div>`;
  const html = `<div class="d-flex flex-column align-items-center w-100">
    <ul class="pagination pagination-sm justify-content-center mb-1">${items.join('')}</ul>
    <div class="d-flex justify-content-center align-items-center gap-2">
      <div class="page-status text-muted"><small>Стр. ${page} из ${totalPages}</small></div>
      <div class="ms-3">${sel}</div>
    </div>
  </div>`;
  const container = (typeof $container === 'string') ? document.getElementById($container) : ($container.jquery ? $container[0] : $container);
  if (container) container.innerHTML = html;
  const $c = $(container);
  $c.find('a.page-link').on('click', function(e){ e.preventDefault(); const newPage = parseInt($(this).data('page'),10); if(newPage && newPage!==page) onPageChange(newPage); });
  $c.find(`#pg-size-${storageKey}`).on('change', function(){ __setPageSize(storageKey, parseInt(this.value,10)); onPageChange(1); });
}

// === NEW SILENT SYNC FUNCTION ===
async function runSilentDbSync(options = {}) {
    const force = !!options.force;
    if (runSilentDbSync.__inFlight) return runSilentDbSync.__inFlight;

    const job = (async () => {
        try {
            const ownerId = getAuthValue('owner_id');
            const token = getAuthValue('token');
            const memberSessionToken = getAuthValue('member_session_token');
            if (!ownerId || !token) return;

            const syncKey = `silentSync:last:${ownerId}`;
            const now = Date.now();
            const lastSync = parseInt(localStorage.getItem(syncKey) || '0', 10) || 0;
            const minIntervalMs = 2 * 60 * 1000;

            if (!force && (now - lastSync) < minIntervalMs) {
                return;
            }
            localStorage.setItem(syncKey, String(now));

            console.log('Background Sync: Starting...');

            // 1. Get latest timestamp
            const timeParams = new URLSearchParams({ ownerId, token });
            if (memberSessionToken) timeParams.set('memberSessionToken', memberSessionToken);
            const timeRes = await fetch(`/api/db/sales/latest-timestamp?${timeParams.toString()}`);
            if (!timeRes.ok) throw new Error('Failed to get latest timestamp');
            const { latest_time } = await timeRes.json();

            // 2. Sync call
            const syncRes = await fetch('/api/sync/sales', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    dateFrom: latest_time,
                    token: token,
                    ownerId: ownerId
                })
            });

            if (!syncRes.ok) throw new Error('Sync API failed');
            const syncResult = await syncRes.json();

            if (syncResult.new_sales_found > 0) {
                console.log(`Background Sync: Success! Found ${syncResult.new_sales_found} new sales.`);
            } else {
                console.log('Background Sync: No new sales found.');
            }
        } catch (e) {
            console.error('Background Sync Error:', e);
        } finally {
            runSilentDbSync.__inFlight = null;
        }
    })();

    runSilentDbSync.__inFlight = job;
    return job;
}

// New orchestrator function for the DB tab
async function runSyncAndRefreshDbView() {
    const statusDiv = $('#db-sync-status');
    try {
        const isForceSync = $('#db-force-sync-check').prop('checked');
        const dateFrom = $('#dateFrom').val();
        const dateTo = $('#dateTo').val();
        const ownerId = getAuthValue('owner_id');

        if (!ownerId) {
            throw new Error('ID организации не найден. Пожалуйста, войдите в систему заново.');
        }

        let syncDateFrom;

        if (isForceSync) {
            if (!dateFrom || !dateTo) {
                statusDiv.html('<div class="alert alert-warning">Для сверки необходимо указать \"Период с\" и \"Период до\". Загрузка данных из локальной базы...</div>');
                handleLoadSalesListDb(1);
                setTimeout(() => statusDiv.empty(), 5000);
                return;
            }
            syncDateFrom = dateFrom;
            statusDiv.html('<div class="alert alert-info">Шаг 1/2: Запущена принудительная сверка за указанный период...</div>');
        } else {
            statusDiv.html('<div class="alert alert-info">Шаг 1/3: Получение времени последней продажи...</div>');
            const token = getAuthValue('token');
            const memberSessionToken = getAuthValue('member_session_token');
            const timeParams = new URLSearchParams({ ownerId, token: token || '' });
            if (memberSessionToken) timeParams.set('memberSessionToken', memberSessionToken);
            const timeRes = await fetch(`/api/db/sales/latest-timestamp?${timeParams.toString()}`);
            if (!timeRes.ok) throw new Error('Не удалось получить время последней продажи');
            const { latest_time } = await timeRes.json();
            syncDateFrom = latest_time;
            statusDiv.html('<div class="alert alert-info">Шаг 2/3: Синхронизация новых продаж с сервером...</div>');
        }

        const syncPayload = {
            dateFrom: syncDateFrom,
            token: getAuthValue('token'),
            ownerId: ownerId
        };

        if (isForceSync) {
            syncPayload.dateTo = dateTo;
        }

        const syncRes = await fetch('/api/sync/sales', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(syncPayload)
        });

        if (!syncRes.ok) throw new Error('Ошибка во время синхронизации');
        const syncResult = await syncRes.json();

        const step = isForceSync ? '2/2' : '3/3';
        const message = `Шаг ${step}: Синхронизация завершена. Найдено новых записей: ${syncResult.new_sales_found}. Загрузка таблицы...`;
        statusDiv.html(`<div class="alert alert-success">${message}</div>`);

        handleLoadSalesListDb(1);

        setTimeout(() => statusDiv.empty(), 5000);

    } catch (e) {
        statusDiv.html(`<div class="alert alert-danger">Ошибка: ${e.message}</div>`);
        handleLoadSalesListDb(1);
    }
}


// Load Sales List from DB (Rewritten for pagination and correct filters)
function handleLoadSalesListDb(page = 1){
  currentDbPage = page;
  const containerId = 'sales-list-db-result-container';
  const analyticsContainerId = '#sales-list-db-analytics-container';
  const paginationContainerId = 'sales-list-db-pagination';

  showLoading(containerId);

  function isoTodayLocal(){
    const d = new Date();
    const tz = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - tz).toISOString().slice(0, 10);
  }
  function shiftIsoDays(isoDate, days){
    const [y, m, d] = String(isoDate || '').split('-').map(Number);
    if (!y || !m || !d) return isoDate;
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  }
  function resolveDbDateRange() {
    const inputFrom = $('#dateFrom').val();
    const inputTo = $('#dateTo').val();
    const byDate = $('#db-groupByDateFilter').prop('checked');
    if (!byDate) return { dateFrom: inputFrom, dateTo: inputTo };
    const today = isoTodayLocal();
    // Default mode: DateFrom=today and DateTo empty -> show last 30 days.
    if (inputFrom === today && !inputTo) {
      return { dateFrom: shiftIsoDays(today, -29), dateTo: '' };
    }
    // Any custom values should be respected as entered.
    return { dateFrom: inputFrom, dateTo: inputTo };
  }

  const byDateMode = $('#db-groupByDateFilter').is(':checked');
  const resolvedRange = resolveDbDateRange();
  const itemsPerPage = __getPageSize('dbSalesPageSize', 100);
  const params = {
      token: getAuthValue('token'),
      ownerId: getAuthValue('owner_id'),
      memberSessionToken: getAuthValue('member_session_token'),
      MachineId: $('#machineId').val(),
      DateFrom: resolvedRange.dateFrom,
      DateTo: resolvedRange.dateTo,
      FilterText: $('#filterText').val(),
      SellTypes: $('#db-sellTypeFilter').val(),
      // In by-date mode we force day aggregation and ignore address grouping.
      Grouping: byDateMode ? false : $('#db-groupingFilter').prop('checked'),
      GroupByDate: byDateMode,
      PageNumber: currentDbPage,
      ItemsOnPage: itemsPerPage
  };
  
  fetch('/api/db/salesList', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(params)})
    .then(async (r)=>{ if(!r.ok){ let e={}; try{e=await r.json();}catch(_){ } throw new Error(e.error||('HTTP '+r.status)); } return r.json(); })
    .then(result => {
      try{ window.cachedSalesListData = result; }catch(_){ }
      const headers = result.headers||[];
      result.data = (result.data||[]).map(row => row.map((cell, idx)=>{
        if (isDateColumn(headers[idx])) return cell;
        if (typeof cell === 'string'){
          const s = cell.trim();
          if (/^[\d\s.,-]+$/.test(s)){
            const n = parseSumString(s);
            if (!isNaN(n)) return formatSum(n);
          }
        }
        return cell;
      }));

      // In "by-date" mode add an extra visual bar column after "Реализация".
      const isByDateView = Array.isArray(result.headers)
        && result.headers.length >= 2
        && String(result.headers[0]).trim() === 'Дата'
        && String(result.headers[1]).trim() === 'Реализация';
      let rawHtmlColumns = [];
      if (isByDateView) {
        const rows = Array.isArray(result.data) ? result.data : [];
        const values = rows.map(r => parseSumString(r && r[1]));
        const maxVal = Math.max(1, ...values);
        result.headers = [...result.headers, 'График'];
        result.data = rows.map((row, idx) => {
          const v = Number(values[idx] || 0);
          const pctRaw = Math.max(0, Math.min(100, Math.round((v / maxVal) * 100)));
          const pctFill = v > 0 ? Math.max(4, pctRaw) : 0; // minimal visible width for non-zero values
          // Stronger color for larger values: dark blue for high pct, light blue for low pct.
          const lightness = 78 - Math.round(pctRaw * 0.28); // 78% -> 50%
          const barColor = `hsl(210 85% ${lightness}%)`;
          const bar = `<div style="min-width:170px;max-width:360px;width:100%;display:flex;align-items:center;gap:8px;">
              <div style="flex:1 1 auto;height:12px;background:#e9ecef;border-radius:999px;overflow:hidden;">
                <div style="height:12px;width:${pctFill}%;background:${barColor};transition:width .2s ease;"></div>
              </div>
              <span style="flex:0 0 auto;min-width:42px;text-align:right;font-size:12px;color:#334155;">${pctRaw}%</span>
            </div>`;
          return [...row, bar];
        });
        rawHtmlColumns.push(result.headers.length - 1);
      }
      
      if (result.analytics){
        const showAnalytics = $('#db-showSalesListAnalyticsCheck').prop('checked');
        $(analyticsContainerId).html(renderSalesListAnalytics(result.analytics));
        if (showAnalytics) {
            $(analyticsContainerId).show();
        } else {
            $(analyticsContainerId).hide();
        }
      } else {
        $(analyticsContainerId).hide().empty();
      }

      renderVendistaTable(containerId, result, 'Продажи (база)', 'fit', rawHtmlColumns);
      const totalPages = Math.ceil((result.items_count || 0) / itemsPerPage);
      __renderStandardPagination(paginationContainerId, result.page_number, totalPages, 'dbSalesPageSize', handleLoadSalesListDb);

    })
    .catch(err => showError(err, containerId));
}

// Build current DB Sales params from UI
function __getDbSalesParamsForExport(){
  function isoTodayLocal(){
    const d = new Date();
    const tz = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - tz).toISOString().slice(0, 10);
  }
  function shiftIsoDays(isoDate, days){
    const [y, m, d] = String(isoDate || '').split('-').map(Number);
    if (!y || !m || !d) return isoDate;
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  }
  const byDate = $('#db-groupByDateFilter').is(':checked');
  const rawFrom = $('#dateFrom').val();
  const rawTo = $('#dateTo').val();
  const today = isoTodayLocal();
  const dateFrom = (byDate && rawFrom === today && !rawTo) ? shiftIsoDays(today, -29) : rawFrom;
  const dateTo = (byDate && rawFrom === today && !rawTo) ? '' : rawTo;
  return {
    token: getAuthValue('token'),
    ownerId: getAuthValue('owner_id'),
    memberSessionToken: getAuthValue('member_session_token'),
    MachineId: $('#machineId').val(),
    DateFrom: dateFrom,
    DateTo: dateTo,
    FilterText: $('#filterText').val(),
    SellTypes: $('#db-sellTypeFilter').val(),
    Grouping: byDate ? false : $('#db-groupingFilter').prop('checked'),
    GroupByDate: byDate,
    PageNumber: 1,
    ItemsOnPage: 200 // larger page size for fewer requests
  };
}

async function __fetchAllDbSalesRows(){
  const params = __getDbSalesParamsForExport();
  const first = await fetch('/api/db/salesList', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(params)}).then(r=>r.json());
  const headers = first.headers || [];
  let rows = first.data || [];
  const total = first.items_count || rows.length;
  const perPage = first.items_per_page || params.ItemsOnPage || 200;
  const pages = Math.ceil(total / perPage);
  for (let p=2; p<=pages; p++){
    params.PageNumber = p;
    // eslint-disable-next-line no-await-in-loop
    const res = await fetch('/api/db/salesList', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(params)}).then(r=>r.json());
    rows = rows.concat(res.data || []);
  }
  return { headers, rows };
}

function __toCsv(headers, rows){
  const esc = v => '"'+String(v==null?'':v).replace(/"/g,'""')+'"';
  const lines = [];
  lines.push(headers.map(esc).join(','));
  rows.forEach(r => lines.push(r.map(esc).join(',')));
  return lines.join('\r\n');
}

async function __exportDbSalesAllCSV(){
  try{
    const { headers, rows } = await __fetchAllDbSalesRows();
    const csv = __toCsv(headers, rows);
    const blob = new Blob(["\uFEFF", csv], {type:'text/csv;charset=utf-8'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sales_db_'+(new Date().toISOString().slice(0,10))+'.csv';
    document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },800);
  }catch(e){ alert('Ошибка экспорта: '+(e.message||e)); }
}

async function __exportDbSalesAllXLS(){
  try{
    const { headers, rows } = await __fetchAllDbSalesRows();
    // Build detached table
    const table = document.createElement('table');
    const thead = document.createElement('thead'); const trh = document.createElement('tr');
    headers.forEach(h=>{ const th=document.createElement('th'); th.textContent=String(h||''); trh.appendChild(th); });
    thead.appendChild(trh); table.appendChild(thead);
    const tbody = document.createElement('tbody');
    rows.forEach(r=>{ const tr=document.createElement('tr'); r.forEach(c=>{ const td=document.createElement('td'); td.textContent = String(c==null?'':c); tr.appendChild(td); }); tbody.appendChild(tr); });
    table.appendChild(tbody);
    __exportTableToXls(table, 'sales_db_'+(new Date().toISOString().slice(0,10))+'.xls');
  }catch(e){ alert('Ошибка экспорта: '+(e.message||e)); }
}

// Minimal CSV export (ASCII-only additions)
function __exportTableToCSV(tableEl, filename){
  try{
    if (!tableEl) return;
    var rows = [];
    var selector = 'thead tr, tbody tr';
    tableEl.querySelectorAll(selector).forEach(function(tr){
      var cells = Array.from(tr.children || []);
      var line = cells.map(function(td){
        var text = (td.innerText || td.textContent || '').replace(/\r?\n+/g,' ').trim();
        text = text.replace(/"/g,'""');
        return '"' + text + '"';
      }).join(';');
      rows.push(line);
    });
    var csv = rows.join('\r\n');
    var blob = new Blob(["\uFEFF", csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || ('export_' + new Date().toISOString().slice(0,10) + '.csv');
    document.body.appendChild(a);
    a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }catch(_){ }
}

// HTML-based Excel export (XLS, with borders and widths)
function __exportTableToXls(tableEl, filename){
  try{
    if (!tableEl) return;
    var clone = tableEl.cloneNode(true);
    try{ clone.classList.add('table-bordered'); }catch(_){ }
    // Apply computed widths from header cells
    try{
      var srcTh = tableEl.querySelectorAll('thead th');
      var dstTh = clone.querySelectorAll('thead th');
      for (var i=0;i<Math.min(srcTh.length, dstTh.length);i++){
        var w = Math.max(80, Math.round(srcTh[i].getBoundingClientRect().width));
        dstTh[i].style.width = w + 'px';
        // Apply to body cells in this column as well
        var rows = clone.querySelectorAll('tbody tr');
        rows.forEach(function(tr){ var td=tr.children[i]; if (td) td.style.width = w+'px'; });
      }
    }catch(_){ }
    var html = '<html><head><meta charset="utf-8">' 
      + '<style>table{border-collapse:collapse;}th,td{border:1px solid #999;padding:4px;}thead th{background:#f0f0f0;}</style>'
      + '</head><body>' + clone.outerHTML + '</body></html>';
    var blob = new Blob(["\uFEFF", html], { type: 'application/vnd.ms-excel;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || ('export_' + new Date().toISOString().slice(0,10) + '.xls');
    document.body.appendChild(a);
    a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }catch(_){ }
}

function __addCsvToolbar(containerId){
  try{
    var c = document.getElementById(containerId);
    if (!c) return;
    var table = c.querySelector('table');
    if (!table) return;
    var hostRight = c.querySelector('.table-header-row .header-right');
    var existing = c.querySelector('.csv-export-toolbar');
    var bar = existing || document.createElement('div');
    bar.className = 'd-flex justify-content-end mb-2 csv-export-toolbar';
    // CSV button
    var btnCsv = document.createElement('button');
    btnCsv.type = 'button';
    btnCsv.className = 'btn btn-sm btn-outline-secondary csv-export-btn me-2';
    btnCsv.setAttribute('aria-label','Export CSV');
    btnCsv.title = 'Export CSV';
    var iconCsv = document.createElement('i');
    iconCsv.className = 'bi bi-download';
    btnCsv.appendChild(iconCsv);
    btnCsv.addEventListener('click', function(){
      if (containerId==='sales-list-db-result-container'){ __exportDbSalesAllCSV(); return; }
      var safe = String(containerId||'table').replace(/\s+/g,'_').replace(/[^A-Za-z0-9_\-]/g,'');
      var fname = safe + '_' + new Date().toISOString().slice(0,10) + '.csv';
      __exportTableToCSV(table, fname);
    });
    // XLS button
    var btnXls = document.createElement('button');
    btnXls.type = 'button';
    btnXls.className = 'btn btn-sm btn-outline-secondary csv-export-btn';
    btnXls.setAttribute('aria-label','Export Excel');
    btnXls.title = 'Export Excel';
    var iconX = document.createElement('i');
    iconX.className = 'bi bi-file-earmark-excel';
    btnXls.appendChild(iconX);
    btnXls.addEventListener('click', function(){
      if (containerId==='sales-list-db-result-container'){ __exportDbSalesAllXLS(); return; }
      var safe = String(containerId||'table').replace(/\s+/g,'_').replace(/[^A-Za-z0-9_\-]/g,'');
      var fname = safe + '_' + new Date().toISOString().slice(0,10) + '.xls';
      __exportTableToXls(table, fname);
    });
    // If header-right exists, put buttons there to share one line with summary
    if (hostRight){
      while (hostRight.firstChild) hostRight.removeChild(hostRight.firstChild);
      hostRight.appendChild(btnCsv);
      hostRight.appendChild(btnXls);
    } else {
      // Build two-line header: line 1 = title (h4, оставляем как есть), line 2 = summary left + buttons right
      var wrapper = c.querySelector('.table-container');
      var pLead = null;
      try{ pLead = c.querySelector('p.lead'); }catch(_){ }
      if (wrapper){
      var row = document.createElement('div');
      row.className = 'table-header-row d-flex justify-content-between align-items-center flex-nowrap mb-2';
      var left = document.createElement('div'); left.className = 'header-left lead mb-0 me-2'; left.style.whiteSpace='nowrap';
      var right = document.createElement('div'); right.className = 'header-right';
      // Build left summary: original lead + (нал/безнал) for Sales List if available
      try{
        var leftHtml = pLead ? pLead.innerHTML : '';
        if (containerId === 'sales-list-result-container' && (typeof cachedSalesListData !== 'undefined') && cachedSalesListData && cachedSalesListData.analytics && cachedSalesListData.analytics.totals){
          var t = cachedSalesListData.analytics.totals || {};
          var cash = formatSum(parseSumString(t.cash_sum || 0));
          var cashless = formatSum(parseSumString(t.cashless_sum || 0));
          // Append breakdown only if not already present
          if (!/нал\s*:/i.test(leftHtml) && !/безнал\s*:/i.test(leftHtml)){
            leftHtml += ` (нал: ${cash} ₽, безнал: ${cashless} ₽)`;
          }
        }
        left.innerHTML = leftHtml;
        if (pLead){ try{ pLead.remove(); }catch(_){ } }
      }catch(_){ if (pLead){ left.innerHTML = pLead.innerHTML; try{ pLead.remove(); }catch(_){ } } }
        row.appendChild(left); row.appendChild(right);
        // insert after title (h4) if present, otherwise before wrapper
        var hTitle = c.querySelector('h4');
        if (hTitle && hTitle.parentNode){
          if (hTitle.nextSibling) hTitle.parentNode.insertBefore(row, hTitle.nextSibling);
          else hTitle.parentNode.appendChild(row);
        } else {
          wrapper.parentNode.insertBefore(row, wrapper);
        }
        right.appendChild(btnCsv); right.appendChild(btnXls);
      } else {
        // Fallback: immediately above the table
        if (!existing){
          var wrap2 = c.querySelector('.table-container');
          if (wrap2 && wrap2.parentNode) wrap2.parentNode.insertBefore(bar, wrap2);
          else c.insertBefore(bar, c.firstChild);
        } else {
          while (bar.firstChild) bar.removeChild(bar.firstChild);
        }
        bar.appendChild(btnCsv); bar.appendChild(btnXls);
      }
    }
  }catch(_){ }
}
