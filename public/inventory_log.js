document.addEventListener('DOMContentLoaded', () => {
    const machineFilter = $('#machineFilter');
    const productFilter = $('#productFilter');
    const inventoryDateFromFilter = $('#dateFromFilter');
    const inventoryDateToFilter = $('#dateToFilter');
    const inventoryPeriodPresetBtnLabel = $('#inventoryPeriodPresetBtnLabel');
    const inventoryPeriodPresetMenu = $('#inventoryPeriodPresetMenu');
    const generateReportBtn = $('#generateReportBtn');
    const displayArea = $('#logDisplayArea'); // For Inventory Log
    const paginationArea = $('#logPagination'); // For Inventory Log

    const serviceMachineFilter = $('#serviceMachineFilter');
    const serviceProductFilter = $('#serviceProductFilter');
    const serviceDateFromFilter = $('#serviceDateFromFilter');
    const serviceDateToFilter = $('#serviceDateToFilter');
    const servicePeriodPresetBtnLabel = $('#servicePeriodPresetBtnLabel');
    const servicePeriodPresetMenu = $('#servicePeriodPresetMenu');
    const serviceSessionGapFilter = $('#serviceSessionGapFilter');
    const serviceIncludeLoadedToggle = $('#serviceIncludeLoadedToggle');
    const serviceIncludeRemovedToggle = $('#serviceIncludeRemovedToggle');
    const serviceIncludeAdjustmentsToggle = $('#serviceIncludeAdjustmentsToggle');
    const serviceShowCostToggle = $('#serviceShowCostToggle');
    const serviceShowRetailToggle = $('#serviceShowRetailToggle');
    const serviceCompactToggle = $('#serviceCompactToggle');
    const serviceIncassationOnlyToggle = $('#serviceIncassationOnlyToggle');
    const generateServiceReportBtn = $('#generateServiceReportBtn');
    const serviceReportDisplayArea = $('#serviceReportDisplayArea');
    const incassationMachineFilter = $('#incassationMachineFilter');
    const incassationDateFromFilter = $('#incassationDateFromFilter');
    const incassationDateToFilter = $('#incassationDateToFilter');
    const incassationPeriodPresetBtnLabel = $('#incassationPeriodPresetBtnLabel');
    const incassationPeriodPresetMenu = $('#incassationPeriodPresetMenu');
    const incassationCorrectedOnlyToggle = $('#incassationCorrectedOnlyToggle');
    const generateIncassationReportBtn = $('#generateIncassationReportBtn');
    const incassationJournalDisplayArea = $('#incassationJournalDisplayArea');
    const incassationEditModalEl = document.getElementById('incassationEditModal');
    const incassationEditModalMeta = $('#incassationEditModalMeta');
    const incassationEffectiveTimeInput = $('#incassationEffectiveTimeInput');
    const incassationCorrectionReasonInput = $('#incassationCorrectionReasonInput');
    const saveIncassationCorrectionBtn = $('#saveIncassationCorrectionBtn');

    // New elements for Stock Log tab
    const stockProductFilter = $('#stockProductFilter');
    const stockMovementTypeFilter = $('#stockMovementTypeFilter');
    const stockDateFromFilter = $('#stockDateFromFilter');
    const stockDateToFilter = $('#stockDateToFilter');
    const stockPeriodPresetBtnLabel = $('#stockPeriodPresetBtnLabel');
    const stockPeriodPresetMenu = $('#stockPeriodPresetMenu');
    const generateStockReportBtn = $('#generateStockReportBtn');
    const stockLogDisplayArea = $('#stockLogDisplayArea');
    const stockLogPagination = $('#stockLogPagination');
    const warehouseSummaryToggle = $('#warehouseSummaryToggle');

    // --- Warehouse Summary Functions ---
    async function loadWarehouseSummary() {
        stockLogDisplayArea.html('<div class="text-center"><div class="spinner-border text-primary"></div><p>Загрузка сводки по складу...</p></div>');
        stockLogPagination.empty();

        try {
            const result = await apiCall('warehouse/summary', { ownerId: ownerId });
            if (!result.success) throw new Error(result.error);
            renderWarehouseSummaryTable(result.items || []);
        } catch (error) {
            stockLogDisplayArea.html(`<div class="alert alert-danger">Ошибка загрузки сводки по складу: ${error.message}</div>`);
        }
    }

    function renderWarehouseSummaryTable(items) {
        if (items.length === 0) {
            stockLogDisplayArea.html('<p class="text-center text-muted">На складе нет товаров.</p>');
            return;
        }

        let grandTotal = 0;
        const headers = ['Товар', 'Кол-во на складе', 'Себестоимость (за ед.)', 'Сумма'];
        const data = items.map(item => {
            const quantity = parseFloat(item.on_hand_quantity) || 0;
            const cost = parseFloat(item.last_cost_price) || 0;
            const total = quantity * (cost / 100); // cost is in kopecks
            grandTotal += total;

            return [
                item.product_name,
                formatNumber(quantity),
                (cost / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' руб.',
                total.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' руб.'
            ];
        });

        const footer = `
            <div class="card-footer fw-bold text-end">
                Общая сумма по складу: ${grandTotal.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} руб.
            </div>
        `;

        const result = { headers, data, rowClasses: new Array(data.length).fill('') };
        renderVendistaTable('stockLogDisplayArea', result, 'Сводка по складу', 'fit');
        stockLogDisplayArea.append(footer);
    }

    function handleStockLogView() {
        if (warehouseSummaryToggle.is(':checked')) {
            loadWarehouseSummary();
        } else {
            loadStockLog(1);
        }
    }

    warehouseSummaryToggle.on('change', handleStockLogView);


    // New elements for Profitability tab
    const profitProductFilter = $('#profitProductFilter');
    const profitMachineFilter = $('#profitMachineFilter');
    const profitDateFromFilter = $('#profitDateFromFilter');
    const profitDateToFilter = $('#profitDateToFilter');
    const profitPeriodPresetBtnLabel = $('#profitPeriodPresetBtnLabel');
    const profitPeriodPresetMenu = $('#profitPeriodPresetMenu');
    const generateProfitReportBtn = $('#generateProfitReportBtn');
    const profitabilityDisplayArea = $('#profitabilityDisplayArea');
    const profitabilityPagination = $('#profitabilityPagination');

    // New elements for Expenses Report tab
    const expenseCategoryFilter = $('#expenseCategoryFilter');
    const expenseDescriptionFilter = $('#expenseDescriptionFilter');
    const expenseDateFromFilter = $('#expenseDateFromFilter');
    const expenseDateToFilter = $('#expenseDateToFilter');
    const expensesPeriodPresetBtnLabel = $('#expensesPeriodPresetBtnLabel');
    const expensesPeriodPresetMenu = $('#expensesPeriodPresetMenu');
    const generateExpensesReportBtn = $('#generateExpensesReportBtn');
    const expensesDisplayArea = $('#expensesDisplayArea');
    const expensesPagination = $('#expensesPagination');

    const globalStatusMessage = document.getElementById('globalStatusMessage');
    function hideGlobalStatus() { if (globalStatusMessage.timeoutId) clearTimeout(globalStatusMessage.timeoutId); globalStatusMessage.classList.add('hidden'); }
    window.showStatus = function(message, type = 'info', duration = 7000, keepExisting = false) {
        console.log(`Status (${type}): ${message}`);

        const notification = document.createElement('div');
        notification.className = `alert alert-${type} status-popup`;
        notification.textContent = message;
        
        // Basic styling for the pop-up
        Object.assign(notification.style, {
            position: 'fixed',
            top: '20px',
            right: '20px',
            zIndex: '1050',
            padding: '15px 20px',
            borderRadius: '5px',
            boxShadow: '0 2px 10px rgba(0,0,0,0.2)',
            opacity: '0',
            transition: 'opacity 0.5s ease-in-out'
        });

        document.body.appendChild(notification);

        // Animate in
        setTimeout(() => { notification.style.opacity = '1'; }, 10);

        if (duration > 0) {
            setTimeout(() => {
                notification.style.opacity = '0';
                notification.addEventListener('transitionend', () => notification.remove());
            }, duration);
        }
    };

    const ownerId = localStorage.getItem('owner_id') || sessionStorage.getItem('owner_id');
    if (!ownerId) {
        displayArea.html('<div class="alert alert-danger">ID организации не найден. Пожалуйста, войдите в систему заново.</div>');
        return;
    }

    function getMemberSessionToken() {
        return localStorage.getItem('member_session_token') || sessionStorage.getItem('member_session_token') || '';
    }

    let lastServiceReportResult = null;
    let lastIncassationJournalResult = null;
    let currentIncassationEditItem = null;

    function getAuthValue(key) {
        return localStorage.getItem(key) || sessionStorage.getItem(key) || '';
    }

    function canManageIncassations() {
        const memberSessionToken = getMemberSessionToken();
        if (!memberSessionToken) return true;
        return String(getAuthValue('member_is_admin') || '') === '1';
    }

    async function fetchJsonWithMemberSession(url, options = {}) {
        const memberSessionToken = getMemberSessionToken();
        const token = getAuthValue('token');
        const headers = { ...(options.headers || {}) };
        if (memberSessionToken) headers['x-member-session-token'] = memberSessionToken;
        if (token) headers['x-auth-token'] = token;
        let requestUrl = url;
        if (token && typeof url === 'string' && !/[?&]token=/.test(url)) {
            requestUrl += (url.includes('?') ? '&' : '?') + `token=${encodeURIComponent(token)}`;
        }
        const response = await fetch(requestUrl, { ...options, headers });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || `Ошибка запроса (${response.status})`);
        return result;
    }

    async function apiCall(endpoint, params) {
        const token = localStorage.getItem('token') || sessionStorage.getItem('token');
        const memberSessionToken = getMemberSessionToken();
        if (!token) throw new Error('Token not found');
        const payload = { ...params, token };
        if (memberSessionToken && !payload.memberSessionToken) payload.memberSessionToken = memberSessionToken;
        const response = await fetch(`/api/${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({ error: 'Request failed' }));
            throw new Error(err.error);
        }
        return response.json();
    }

    async function populateFilters() {
        try {
            function normalizeMachines(raw) {
                try {
                    let arr;
                    if (Array.isArray(raw)) arr = raw;
                    else if (raw && Array.isArray(raw.items)) arr = raw.items;
                    else if (raw && Array.isArray(raw.Items)) arr = raw.Items;
                    else if (raw && Array.isArray(raw.results)) arr = raw.results;
                    else if (raw && raw.data && Array.isArray(raw.data)) arr = raw.data;
                    else arr = [];
                    return arr.map(m => ({
                        id: m.id ?? m.machine_id ?? m.terminal_id ?? m.TerminalId ?? null,
                        name: m.name ?? m.text ?? m.terminal_id ?? m.TerminalId ?? '',
                        address: m.address ?? m.Address ?? ''
                    }));
                } catch (e) { console.error('normalizeMachines failed', e); return []; }
            }

            const cachedMachines = localStorage.getItem('machineListCache');
            let allMachines = [];
            if (cachedMachines) {
                try {
                    allMachines = normalizeMachines(JSON.parse(cachedMachines));
                } catch (e) { console.error('Failed to parse machine cache', e); }
            }
            let retriedRefresh = false;
            if (allMachines.length === 0) {
                try {
                    const result = await apiCall('machineList', { ItemsOnPage: 2000, ownerId: ownerId });
                    allMachines = normalizeMachines(result);
                    try { localStorage.setItem('machineListCache', JSON.stringify(allMachines)); } catch(_){ }
                } catch (e) {
                    console.error('machineList fetch failed', e);
                    try {
                        if (window.refreshTerminals && !retriedRefresh) {
                            retriedRefresh = true;
                            await new Promise((res)=>{ try{ window.refreshTerminals(); }catch(_){ } setTimeout(res, 300); });
                            const result2 = await apiCall('machineList', { ItemsOnPage: 2000 });
                            allMachines = normalizeMachines(result2);
                            try { localStorage.setItem('machineListCache', JSON.stringify(allMachines)); } catch(_){ }
                        }
                    } catch(_){ }
                }
            }
            try {
                if (window.MachineVisibility && window.MachineVisibility.filterMachines) {
                    allMachines = await window.MachineVisibility.filterMachines(allMachines);
                }
            } catch (_){}
            try { machineFilter.find('option').remove(); } catch(_){ }
            try { profitMachineFilter.find('option').remove(); } catch(_){ }
            try { serviceMachineFilter.find('option').remove(); } catch(_){ }
            try { incassationMachineFilter.find('option').remove(); } catch(_){ }

            const machinesCount = (allMachines || []).length;
            const defaultMachineOption = new Option(`Все автоматы${machinesCount?` (${machinesCount})`:''}`, '');
            machineFilter.append(defaultMachineOption.cloneNode(true));
            profitMachineFilter.append(defaultMachineOption.cloneNode(true));
            serviceMachineFilter.append(defaultMachineOption.cloneNode(true));
            incassationMachineFilter.append(defaultMachineOption.cloneNode(true));

            (allMachines || []).forEach(m => {
                const displayText = `${m.name || ''}${m.address ? ' | ' + m.address : ''}`.trim();
                if (m.id != null) {
                    const option = new Option(displayText || String(m.id), m.id);
                    machineFilter.append(option.cloneNode(true));
                    profitMachineFilter.append(option.cloneNode(true));
                    serviceMachineFilter.append(option.cloneNode(true));
                    incassationMachineFilter.append(option.cloneNode(true));
                }
            });

            const productsRes = await apiCall('getLocalProducts', { ownerId });
            let products = [];
            if (productsRes.success && Array.isArray(productsRes.items)) {
                products = productsRes.items;
            }

            const productFilter = $('#productFilter');
            const stockProductFilter = $('#stockProductFilter');
            const profitProductFilter = $('#profitProductFilter');

            try { productFilter.find('option').remove(); } catch(_){ }
            try { stockProductFilter.find('option').remove(); } catch(_){ }
            try { profitProductFilter.find('option').remove(); } catch(_){ }
            try { serviceProductFilter.find('option').remove(); } catch(_){ }

            const productsCount = (products || []).length;
            const defaultProductOption = new Option(`Все товары${productsCount?` (${productsCount})`:''}`, '');
            productFilter.append(defaultProductOption.cloneNode(true));
            stockProductFilter.append(defaultProductOption.cloneNode(true));
            profitProductFilter.append(defaultProductOption.cloneNode(true));
            serviceProductFilter.append(defaultProductOption.cloneNode(true));

            products.forEach(p => {
                const name = p.name || p.product_name || p.title || '';
                const id = p.id ?? p.product_id ?? null;
                if (id != null) {
                    const option = new Option(name || String(id), id);
                    productFilter.append(option.cloneNode(true));
                    stockProductFilter.append(option.cloneNode(true));
                    profitProductFilter.append(option.cloneNode(true));
                    serviceProductFilter.append(option.cloneNode(true));
                }
            });

            const $body = $(document.body);
            try { if (profitProductFilter.hasClass('select2-hidden-accessible')) profitProductFilter.select2('destroy'); } catch(_){ }
            try { if (profitMachineFilter.hasClass('select2-hidden-accessible')) profitMachineFilter.select2('destroy'); } catch(_){ }
            try { if (serviceProductFilter.hasClass('select2-hidden-accessible')) serviceProductFilter.select2('destroy'); } catch(_){ }
            try { if (serviceMachineFilter.hasClass('select2-hidden-accessible')) serviceMachineFilter.select2('destroy'); } catch(_){ }
            try { if (incassationMachineFilter.hasClass('select2-hidden-accessible')) incassationMachineFilter.select2('destroy'); } catch(_){ }

            function initInventorySelect2ForParent($parent) {
                machineFilter.select2({ width: '100%', placeholder: "Все автоматы", allowClear: true, dropdownParent: $parent });
                productFilter.select2({ width: '100%', placeholder: "Все товары", allowClear: true, dropdownParent: $parent });
                stockProductFilter.select2({ width: '100%', placeholder: "Все товары", allowClear: true, dropdownParent: $parent });
                profitProductFilter.select2({ width: '100%', placeholder: "Все товары", allowClear: true, dropdownParent: $parent });
                profitMachineFilter.select2({ width: '100%', placeholder: "Все автоматы", allowClear: true, dropdownParent: $parent });
                serviceProductFilter.select2({ width: '100%', placeholder: "Все товары", allowClear: true, dropdownParent: $parent });
                serviceMachineFilter.select2({ width: '100%', placeholder: "Все автоматы", allowClear: true, dropdownParent: $parent });
                incassationMachineFilter.select2({ width: '100%', placeholder: "Все автоматы", allowClear: true, dropdownParent: $parent });
            }

            function destroyInventorySelect2($el) {
                try { if ($el.hasClass('select2-hidden-accessible')) $el.select2('destroy'); } catch(_){ }
            }

            function getActiveMobileSelects() {
                const activePaneId = $('.tab-pane.active').attr('id');
                if (!activePaneId) return $();
                return $(`.controls[data-tab-id="${activePaneId}"]`).find('select');
            }

            setTimeout(function(){
                initInventorySelect2ForParent($body);

                // Sync machine filters
                machineFilter.on('change', function() {
                    const value = $(this).val();
                    if (profitMachineFilter.val() !== value) {
                        profitMachineFilter.val(value).trigger('change.select2');
                    }
                });

                profitMachineFilter.on('change', function() {
                    const value = $(this).val();
                    if (machineFilter.val() !== value) {
                        machineFilter.val(value).trigger('change.select2');
                    }
                });

                try {
                    if (machineFilter.hasClass('select2-hidden-accessible')) machineFilter.trigger('change.select2');
                    if (productFilter.hasClass('select2-hidden-accessible')) productFilter.trigger('change.select2');
                    if (stockProductFilter.hasClass('select2-hidden-accessible')) stockProductFilter.trigger('change.select2');
                    if (profitProductFilter.hasClass('select2-hidden-accessible')) profitProductFilter.trigger('change.select2');
                    if (profitMachineFilter.hasClass('select2-hidden-accessible')) profitMachineFilter.trigger('change.select2'); // Trigger change for profitMachineFilter
                    if (serviceProductFilter.hasClass('select2-hidden-accessible')) serviceProductFilter.trigger('change.select2');
                    if (serviceMachineFilter.hasClass('select2-hidden-accessible')) serviceMachineFilter.trigger('change.select2');
                    var $mC = machineFilter.next('.select2'); if ($mC.length) $mC.css('width','100%');
                    var $pC = productFilter.next('.select2'); if ($pC.length) $pC.css('width','100%');
                    var $sPC = stockProductFilter.next('.select2'); if ($sPC.length) $sPC.css('width','100%');
                    var $prPC = profitProductFilter.next('.select2'); if ($prPC.length) $prPC.css('width','100%');
                    var $prMC = profitMachineFilter.next('.select2'); if ($prMC.length) $prMC.css('width','100%'); // Adjust width for profitMachineFilter
                    var $srvPC = serviceProductFilter.next('.select2'); if ($srvPC.length) $srvPC.css('width','100%');
                    var $srvMC = serviceMachineFilter.next('.select2'); if ($srvMC.length) $srvMC.css('width','100%');
                    var $incMC = incassationMachineFilter.next('.select2'); if ($incMC.length) $incMC.css('width','100%');
                } catch(_){ }
            }, 0);

            function getActiveMobileControls() {
                const activePaneId = $('.tab-pane.active').attr('id');
                if (!activePaneId) return $();
                return $(`.controls[data-tab-id="${activePaneId}"]`).first();
            }

            function rebindSelect2ForActiveMobileControls() {
                if (!window.matchMedia('(max-width: 767.98px)').matches) return;
                const $activeControls = getActiveMobileControls();
                if (!$activeControls.length) return;
                const $offcanvas = $('#filtersOffcanvas');
                const $dropdownParent = $offcanvas.length ? $offcanvas : $activeControls;
                const $activeSelects = $activeControls.find('select');
                if (!$activeSelects.length) return;
                $activeSelects.each(function(){ destroyInventorySelect2($(this)); });
                $activeSelects.each(function(){
                    const $el = $(this);
                    const common = { width: '100%', allowClear: true, dropdownParent: $dropdownParent };
                    if ($el.is(machineFilter) || $el.is(profitMachineFilter) || $el.is(serviceMachineFilter) || $el.is(incassationMachineFilter)) {
                        $el.select2(Object.assign({}, common, { placeholder: "Все автоматы" }));
                    } else {
                        $el.select2(Object.assign({}, common, { placeholder: "Все товары" }));
                    }
                });
            }

            document.addEventListener('shown.bs.offcanvas', function(ev){
                if (ev.target && ev.target.id === 'filtersOffcanvas') rebindSelect2ForActiveMobileControls();
            });
            document.querySelectorAll('#reportTabs button').forEach(function(button){
                button.addEventListener('shown.bs.tab', function(){
                    var off = document.getElementById('filtersOffcanvas');
                    if (off && off.classList.contains('show')) rebindSelect2ForActiveMobileControls();
                });
            });

        } catch (error) {
            console.error("Failed to populate filters:", error);
            $('.card-body').first().prepend('<div class="alert alert-danger">Не удалось загрузить данные для фильтров.</div>');
        }
    }

    const summaryOnlyToggle = $('#summaryOnlyToggle');
    const byMachineToggle = $('#byMachineToggle');
    const errorsOnlyToggle = $('#errorsOnlyToggle');
    const enableDeleteModeToggle = $('#enableDeleteModeToggle');

    // New handler for the delete mode toggle
    enableDeleteModeToggle.on('change', function() {
        generateReport();
    });

    // New delegated handler for delete buttons in the inventory log
    displayArea.on('click', '.delete-log-btn', async function() {
        const entryId = $(this).data('id');
        if (confirm(`Вы уверены, что хотите удалить запись журнала ID ${entryId}? Это действие необратимо.`)) {
            try {
                const result = await apiCall('inventory/log/delete', { id: entryId, ownerId: parseInt(ownerId, 10) });
                if (result.success) {
                    showStatus(`Запись ID ${entryId} успешно удалена.`, 'success');
                    const currentPage = parseInt($('#logPagination .page-item.active a').data('page'), 10) || 1;
                    loadLog(currentPage);
                } else {
                    throw new Error(result.error || 'Неизвестная ошибка при удалении.');
                }
            } catch (error) {
                showStatus(`Ошибка удаления записи: ${error.message}`, 'error');
                console.error('Error deleting inventory log entry:', error);
            }
        }
    });

    function formatNumber(num) {
        return new Intl.NumberFormat('ru-RU').format(num);
    }

    function formatTimestampRaw(ts) {
        if (!ts) return 'N/A';
        let str = String(ts).trim();
        str = str.replace('T', ' ');
        str = str.replace(/([+-]\d{2}:?\d{2}|Z)$/i, '');
        str = str.replace(/(\.\d{3})\d+/, '$1');
        return str;
    }

    function formatDateOnly(dateString) {
        if (!dateString) return 'N/A';
        try {
            const date = new Date(dateString);
            const day = String(date.getDate()).padStart(2, '0');
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const year = date.getFullYear();
            return `${day}.${month}.${year}`;
        } catch (e) {
            return dateString; // Fallback
        }
    }

    function formatMoney(cents) {
        return (Number(cents || 0) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatServicePeriodLabel(dateFrom, dateTo) {
        if (dateFrom && dateTo) return `${formatDateOnly(dateFrom)} - ${formatDateOnly(dateTo)}`;
        if (dateFrom) return `с ${formatDateOnly(dateFrom)}`;
        if (dateTo) return `по ${formatDateOnly(dateTo)}`;
        return 'за весь период';
    }

    function isoTodayLocal() {
        const d = new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    function shiftIsoDays(iso, delta) {
        const [y, m, d] = String(iso).split('-').map(Number);
        const dt = new Date(y, (m || 1) - 1, d || 1);
        dt.setDate(dt.getDate() + delta);
        const yy = dt.getFullYear();
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const dd = String(dt.getDate()).padStart(2, '0');
        return `${yy}-${mm}-${dd}`;
    }

    function setServicePeriodPresetLabel(text) {
        if (servicePeriodPresetBtnLabel.length) servicePeriodPresetBtnLabel.text(text || 'Период');
    }

    function setIncassationPeriodPresetLabel(text) {
        if (incassationPeriodPresetBtnLabel.length) incassationPeriodPresetBtnLabel.text(text || 'Период');
    }

    function applyQuickPeriodToInputs(dateFromInput, dateToInput, labelTarget, presetKey) {
        const today = isoTodayLocal();
        let from = today;
        let to = today;
        let label = 'Сегодня';

        switch (String(presetKey || '').trim()) {
            case 'yesterday':
                from = shiftIsoDays(today, -1);
                to = from;
                label = 'Вчера';
                break;
            case 'week':
                from = shiftIsoDays(today, -6);
                label = 'Неделя';
                break;
            case 'month':
                from = shiftIsoDays(today, -29);
                label = 'Месяц';
                break;
            case 'quarter':
                from = shiftIsoDays(today, -89);
                label = 'Квартал';
                break;
            case 'year':
                from = shiftIsoDays(today, -364);
                label = 'Год';
                break;
            case 'today':
            default:
                label = 'Сегодня';
                break;
        }

        if (dateFromInput?.length) dateFromInput.val(from);
        if (dateToInput?.length) dateToInput.val(to);
        if (labelTarget?.length) labelTarget.text(label);
    }

    function applyServiceQuickPeriodPreset(presetKey, shouldReload = false) {
        applyQuickPeriodToInputs(serviceDateFromFilter, serviceDateToFilter, servicePeriodPresetBtnLabel, presetKey);
        if (shouldReload && $('#reportTabs button.active').attr('id') === 'service-report-tab') {
            loadServiceReport();
        }
    }

    function applyIncassationQuickPeriodPreset(presetKey, shouldReload = false) {
        applyQuickPeriodToInputs(incassationDateFromFilter, incassationDateToFilter, incassationPeriodPresetBtnLabel, presetKey);
        if (shouldReload && $('#reportTabs button.active').attr('id') === 'incassation-journal-tab') {
            loadIncassationJournal();
        }
    }

    function formatServiceTimeRange(session) {
        if (!session || !session.started_at) return 'Время не указано';
        const start = formatTimestampRaw(session.started_at);
        const end = formatTimestampRaw(session.ended_at);
        if (!session.ended_at || start === end) return start;
        return `${start} - ${end}`;
    }

    function serviceSummaryCards(summary, showCost, showRetail) {
        const cards = [
            ['Автоматы', formatNumber(summary.machinesServiced || 0)],
            ['Обслуживания', formatNumber(summary.visitsCount || 0)],
            ['Строк в отчёте', formatNumber(summary.rowsCount || 0)],
            ['Инкассаций', formatNumber(summary.incassationCount || 0)],
            ['Инкассировано', `${formatMoney(summary.incassatedAmountCents || 0)} ₽`],
            ['Загружено, шт.', formatNumber(summary.loadedQty || 0)],
            ['Изъято, шт.', formatNumber(summary.removedQty || 0)],
            ['Корректировка +, шт.', formatNumber(summary.adjustmentInQty || 0)],
            ['Корректировка -, шт.', formatNumber(summary.adjustmentOutQty || 0)]
        ];

        if (showCost) {
            cards.push(['Закупка загрузки', `${formatMoney(summary.loadedCostCents)} ₽`]);
            cards.push(['Закупка изъятого', `${formatMoney(summary.removedCostCents)} ₽`]);
        }
        if (showRetail) {
            cards.push(['Реализация загрузки', `${formatMoney(summary.loadedRetailCents)} ₽`]);
            cards.push(['Реализация изъятого', `${formatMoney(summary.removedRetailCents)} ₽`]);
        }

        return `<div class="service-summary-grid">${cards.map(([label, value]) => `
            <div class="service-summary-card">
                <span class="label">${escapeHtml(label)}</span>
                <span class="value">${escapeHtml(value)}</span>
            </div>
        `).join('')}</div>`;
    }

    function serviceAggregateTable(title, items, options = {}) {
        const showCost = options.showCost !== false;
        const showRetail = options.showRetail !== false;
        const includeDirection = !!options.includeDirection;
        if (!Array.isArray(items) || items.length === 0) return '';

        const headers = [
            'Товар',
            includeDirection ? 'Направление' : null,
            'Количество',
            showCost ? 'Сумма закупки' : null,
            showRetail ? 'Сумма реализации' : null,
            'Событий',
            'Автоматов'
        ].filter(Boolean);

        let html = `<div class="service-section"><h5 class="service-agg-title">${escapeHtml(title)}</h5>`;
        html += '<div class="table-responsive table-container table-mode-fit dash-table-wrap">';
        html += '<table class="table table-striped table-hover dash-fit-table">';
        html += `<thead><tr>${headers.map(header => `<th class="${/Количество|Сумма|Событий|Автоматов/.test(header) ? 'text-end' : ''}">${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>`;

        items.forEach(item => {
            const directionLabel = item.direction === 'in' ? 'Увеличение' : 'Уменьшение';
            html += '<tr>';
            html += `<td>${escapeHtml(item.product_name || 'Без названия')}</td>`;
            if (includeDirection) html += `<td>${escapeHtml(directionLabel)}</td>`;
            html += `<td class="text-end">${formatNumber(item.quantity || 0)}</td>`;
            if (showCost) html += `<td class="text-end">${formatMoney(item.cost_total_cents)} ₽</td>`;
            if (showRetail) html += `<td class="text-end">${formatMoney(item.retail_total_cents)} ₽</td>`;
            html += `<td class="text-end">${formatNumber(item.events_count || 0)}</td>`;
            html += `<td class="text-end">${formatNumber(item.machines_count || 0)}</td>`;
            html += '</tr>';
        });

        html += '</tbody></table></div></div>';
        return html;
    }

    function buildServiceSessionSummary(session, showCost, showRetail) {
        const summary = session.summary || {};
        const parts = [
            `Загружено: ${formatNumber(summary.loadedQty || 0)} шт.`,
            `Изъято: ${formatNumber(summary.removedQty || 0)} шт.`,
            `Корр. +: ${formatNumber(summary.adjustmentInQty || 0)} шт.`,
            `Корр. -: ${formatNumber(summary.adjustmentOutQty || 0)} шт.`
        ];
        if (Number(session.incassated_amount_cents || 0) > 0) parts.push(`Инкассировано: ${formatMoney(session.incassated_amount_cents)} ₽`);
        if (showCost) parts.push(`Закупка: ${formatMoney((summary.loadedCostCents || 0) + (summary.adjustmentInCostCents || 0))} ₽`);
        if (showRetail) parts.push(`Реализация: ${formatMoney((summary.loadedRetailCents || 0) + (summary.adjustmentInRetailCents || 0))} ₽`);
        return parts.join(' • ');
    }

    function buildServiceSessionTable(session, options = {}) {
        const showCost = options.showCost !== false;
        const showRetail = options.showRetail !== false;
        const compact = !!options.compact;
        const rows = Array.isArray(session.rows) ? session.rows : [];
        const notes = Array.isArray(session.notes) ? session.notes.filter(Boolean) : [];
        const title = `${session.machine_name || 'Автомат'}${session.machine_address ? ` | ${session.machine_address}` : ''}`;
        const operatorText = session.user_id ? `Пользователь #${session.user_id}` : 'Система';

        let html = `<div class="service-session-card${compact ? ' compact' : ''}" data-service-session-id="${escapeHtml(session.session_id || '')}">`;
        html += `<div class="service-session-head">
            <div>
                <h4 class="service-session-title">${escapeHtml(title)}</h4>
                <div class="service-session-meta">${escapeHtml(formatServiceTimeRange(session))}</div>
                ${Number(session.incassated_amount_cents || 0) > 0 ? `<div class="service-session-meta"><strong>Инкассировано:</strong> ${escapeHtml(formatMoney(session.incassated_amount_cents))} ₽</div>` : ''}
            </div>
            <div class="service-session-meta text-end">
                <div>${escapeHtml(operatorText)}</div>
                <div>Позиции: ${formatNumber(rows.length)}</div>
            </div>
            ${compact ? '<button type="button" class="service-session-toggle" data-service-toggle aria-expanded="false" title="Раскрыть">+</button>' : ''}
        </div>`;
        html += '<div class="service-session-body">';
        html += `<div class="service-inline-summary">${escapeHtml(buildServiceSessionSummary(session, showCost, showRetail))}</div>`;
        html += '<div class="service-session-badges">';
        html += `<span class="badge text-bg-success">Загрузка ${formatNumber(session.summary?.loadedQty || 0)}</span>`;
        html += `<span class="badge text-bg-secondary">Изъятие ${formatNumber(session.summary?.removedQty || 0)}</span>`;
        html += `<span class="badge text-bg-warning">Корр. + ${formatNumber(session.summary?.adjustmentInQty || 0)}</span>`;
        html += `<span class="badge text-bg-danger">Корр. - ${formatNumber(session.summary?.adjustmentOutQty || 0)}</span>`;
        if (Number(session.incassated_amount_cents || 0) > 0) {
            html += `<span class="badge text-bg-primary">Инкассация ${formatMoney(session.incassated_amount_cents)} ₽</span>`;
        }
        html += '</div>';
        if (notes.length) {
            html += `<div class="service-session-notes"><strong>Примечание:</strong> ${escapeHtml(notes.join('; '))}</div>`;
        }
        if (Array.isArray(session.incassations) && session.incassations.length) {
            const incText = session.incassations.map(item => `${formatTimestampRaw(item.incassation_time)}: ${formatMoney(item.incassated_amount_cents)} ₽`).join('; ');
            html += `<div class="service-session-notes"><strong>Инкассировано:</strong> ${escapeHtml(incText)}</div>`;
        }

        html += '<div class="table-responsive table-container table-mode-fit dash-table-wrap">';
        html += '<table class="table table-striped table-hover dash-fit-table service-session-table">';
        html += '<thead><tr>';
        html += '<th>Время</th><th>Отсек</th><th>Товар</th><th>Операция</th><th>Основание</th><th class="text-end">Кол-во</th>';
        if (showCost) html += '<th class="text-end">Сумма закупки</th>';
        if (showRetail) html += '<th class="text-end">Сумма реализации</th>';
        html += '<th>Причина</th></tr></thead><tbody>';

        rows.forEach(row => {
            const badgeClass =
                row.service_bucket === 'load' ? 'text-bg-success' :
                row.service_bucket === 'remove' ? 'text-bg-secondary' :
                row.service_direction === 'in' ? 'text-bg-warning' :
                'text-bg-danger';
            html += '<tr>';
            html += `<td>${escapeHtml(formatTimestampRaw(row.timestamp))}</td>`;
            html += `<td>${escapeHtml(row.slot || '—')}</td>`;
            html += `<td>${escapeHtml(row.product_name || 'Без названия')}</td>`;
            html += `<td><span class="badge ${badgeClass}">${escapeHtml(row.service_label || 'Действие')}</span></td>`;
            html += `<td>${escapeHtml(row.source_label || row.change_type || '')}</td>`;
            html += `<td class="text-end">${formatNumber(row.quantity_abs || 0)}</td>`;
            if (showCost) html += `<td class="text-end">${formatMoney(row.cost_total_cents)} ₽</td>`;
            if (showRetail) html += `<td class="text-end">${formatMoney(row.retail_total_cents)} ₽</td>`;
            html += `<td>${escapeHtml(row.reason || '')}</td>`;
            html += '</tr>';
        });

        html += '</tbody></table></div></div></div>';
        return html;
    }

    function buildStandaloneIncassationCard(inc, options = {}) {
        const compact = !!options.compact;
        const title = `${inc.machine_name || 'Автомат'}${inc.machine_address ? ` | ${inc.machine_address}` : ''}`;
        const operatorText = inc.user_id ? `Пользователь #${inc.user_id}` : 'Система';
        const correctionText = inc.is_time_corrected
            ? `Скорректировано: ${formatTimestampRaw(inc.effective_time)}`
            : `Инкассация: ${formatTimestampRaw(inc.effective_time || inc.incassation_time)}`;
        let html = `<div class="service-session-card${compact ? ' compact' : ''}" data-service-session-id="inc-${escapeHtml(inc.id || '')}">`;
        html += `<div class="service-session-head">
            <div>
                <h4 class="service-session-title">${escapeHtml(title)}</h4>
                <div class="service-session-meta">${escapeHtml(correctionText)}</div>
                <div class="service-session-meta"><strong>Инкассировано:</strong> ${escapeHtml(formatMoney(inc.incassated_amount_cents))} ₽</div>
            </div>
            <div class="service-session-meta text-end">
                <div>${escapeHtml(operatorText)}</div>
                <div>Без обслуживания</div>
            </div>
            ${compact ? '<button type="button" class="service-session-toggle" data-service-toggle aria-expanded="false" title="Раскрыть">+</button>' : ''}
        </div>`;
        html += '<div class="service-session-body">';
        html += `<div class="service-inline-summary">Инкассация проведена без связанных изменений матрицы или пополнения. Сумма: ${escapeHtml(formatMoney(inc.incassated_amount_cents))} ₽</div>`;
        html += '<div class="service-session-badges">';
        html += `<span class="badge text-bg-primary">Инкассация ${formatMoney(inc.incassated_amount_cents)} ₽</span>`;
        if (inc.is_time_corrected) html += '<span class="badge text-bg-warning">Время скорректировано</span>';
        html += '</div>';
        const notes = [];
        notes.push(`Фактическое нажатие: ${formatTimestampRaw(inc.incassation_time)}`);
        if (inc.effective_time && inc.effective_time !== inc.incassation_time) {
            notes.push(`Учитывается как: ${formatTimestampRaw(inc.effective_time)}`);
        }
        if (inc.correction_reason) notes.push(`Причина: ${inc.correction_reason}`);
        html += `<div class="service-session-notes">${escapeHtml(notes.join('; '))}</div>`;
        html += '</div></div>';
        return html;
    }

    function formatDateTimeLocalValue(raw) {
        if (!raw) return '';
        const ts = Date.parse(String(raw).replace(' ', 'T'));
        if (!Number.isFinite(ts)) return '';
        const dt = new Date(ts);
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        const d = String(dt.getDate()).padStart(2, '0');
        const hh = String(dt.getHours()).padStart(2, '0');
        const mm = String(dt.getMinutes()).padStart(2, '0');
        return `${y}-${m}-${d}T${hh}:${mm}`;
    }

    function incassationJournalCsv(result) {
        const rows = [];
        rows.push(['Период', result.periodLabel || '']);
        rows.push(['Инкассаций', result.summary?.count || 0]);
        rows.push(['Автоматов', result.summary?.machinesCount || 0]);
        rows.push(['Инкассировано, ₽', formatMoney(result.summary?.totalAmountCents || 0)]);
        rows.push([]);
        rows.push(['ID', 'Автомат', 'Адрес', 'Пользователь', 'Исходное время', 'Учитывать как', 'Сумма, ₽', 'Скорректировано', 'Причина']);
        (result.items || []).forEach(item => {
            rows.push([
                item.id || '',
                item.machine_name || '',
                item.machine_address || '',
                item.user_id || '',
                formatTimestampRaw(item.incassation_time),
                formatTimestampRaw(item.effective_time || item.incassation_time),
                formatMoney(item.incassated_amount_cents || 0),
                item.is_time_corrected ? 'Да' : 'Нет',
                item.correction_reason || ''
            ]);
        });
        return rows.map(cols => cols.map(val => {
            const str = String(val == null ? '' : val).replace(/"/g, '""');
            return /[;"\n,]/.test(str) ? `"${str}"` : str;
        }).join(';')).join('\r\n');
    }

    function exportIncassationJournalCsv() {
        if (!lastIncassationJournalResult) return;
        const csv = incassationJournalCsv(lastIncassationJournalResult);
        const blob = new Blob(["\uFEFF", csv], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `incassation_journal_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
    }

    function exportIncassationJournalXls() {
        const container = document.getElementById('incassationJournalDisplayArea');
        if (!container || !container.innerHTML.trim()) return;
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
            body{font-family:Arial,sans-serif;font-size:12px;color:#111}
            table{border-collapse:collapse;width:100%;margin:0 0 16px}
            th,td{border:1px solid #cbd5e1;padding:4px 6px;vertical-align:top}
            th{text-align:left;background:#f3f4f6}
            .service-report-toolbar{display:none}
        </style></head><body>${container.innerHTML}</body></html>`;
        const blob = new Blob(["\uFEFF", html], { type: 'application/vnd.ms-excel;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `incassation_journal_${new Date().toISOString().slice(0, 10)}.xls`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
    }

    function serviceReportCsv(result) {
        const showCost = serviceShowCostToggle.is(':checked');
        const showRetail = serviceShowRetailToggle.is(':checked');
        const rows = [];
        const summary = result.summary || {};
        rows.push(['Показатель', 'Значение']);
        rows.push(['Период', result.periodLabel || '']);
        rows.push(['Автоматы', summary.machinesServiced || 0]);
        rows.push(['Обслуживания', summary.visitsCount || 0]);
        rows.push(['Строк в отчёте', summary.rowsCount || 0]);
        rows.push(['Загружено, шт.', summary.loadedQty || 0]);
        rows.push(['Изъято, шт.', summary.removedQty || 0]);
        rows.push(['Корректировка +, шт.', summary.adjustmentInQty || 0]);
        rows.push(['Корректировка -, шт.', summary.adjustmentOutQty || 0]);
        rows.push(['Инкассаций', summary.incassationCount || 0]);
        rows.push(['Инкассировано, ₽', formatMoney(summary.incassatedAmountCents || 0)]);
        rows.push([]);

        const header = ['Сеанс', 'Время', 'Автомат', 'Адрес', 'Пользователь', 'Инкассировано, ₽', 'Отсек', 'Товар', 'Операция', 'Основание', 'Количество'];
        if (showCost) header.push('Сумма закупки');
        if (showRetail) header.push('Сумма реализации');
        header.push('Причина');
        rows.push(header);
        (result.sessions || []).forEach(session => {
            (session.rows || []).forEach(row => {
                const line = [
                    session.session_id || '',
                    formatTimestampRaw(row.timestamp),
                    session.machine_name || '',
                    session.machine_address || '',
                    session.user_id || 'Система',
                    formatMoney(session.incassated_amount_cents || 0),
                    row.slot || '',
                    row.product_name || '',
                    row.service_label || '',
                    row.source_label || '',
                    row.quantity_abs || 0
                ];
                if (showCost) line.push(formatMoney(row.cost_total_cents));
                if (showRetail) line.push(formatMoney(row.retail_total_cents));
                line.push(row.reason || '');
                rows.push(line);
            });
        });
        (result.orphanIncassations || []).forEach(inc => {
            const line = [
                `inc-${inc.id || ''}`,
                formatTimestampRaw(inc.effective_time || inc.incassation_time),
                inc.machine_name || '',
                inc.machine_address || '',
                inc.user_id || 'Система',
                formatMoney(inc.incassated_amount_cents || 0),
                '',
                '',
                'Инкассация',
                'Без обслуживания',
                ''
            ];
            if (showCost) line.push('');
            if (showRetail) line.push('');
            line.push(inc.correction_reason || '');
            rows.push(line);
        });

        return rows.map(cols => cols.map(val => {
            const str = String(val == null ? '' : val).replace(/"/g, '""');
            return /[;"\n,]/.test(str) ? `"${str}"` : str;
        }).join(';')).join('\r\n');
    }

    function exportServiceReportCsv() {
        if (!lastServiceReportResult) return;
        const csv = serviceReportCsv(lastServiceReportResult);
        const blob = new Blob(["\uFEFF", csv], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `service_report_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
    }

    function exportServiceReportXls() {
        const container = document.getElementById('serviceReportDisplayArea');
        if (!container || !container.innerHTML.trim()) return;
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
            body{font-family:Arial,sans-serif;font-size:12px;color:#111}
            table{border-collapse:collapse;width:100%;margin:0 0 16px}
            th,td{border:1px solid #cbd5e1;padding:4px 6px;vertical-align:top}
            th{text-align:left;background:#f3f4f6}
            h3,h4,h5{margin:8px 0 4px}
            .service-report-toolbar{display:none}
            .badge{padding:2px 4px;border:1px solid #999}
            .service-summary-grid{display:block}
            .service-summary-card{display:inline-block;width:180px;border:1px solid #ddd;padding:8px;margin:0 8px 8px 0}
            .service-summary-card .label{display:block;color:#555;font-size:11px}
            .service-summary-card .value{display:block;font-size:14px;font-weight:bold}
            .table-responsive{overflow:visible}
        </style></head><body>${container.innerHTML}</body></html>`;
        const blob = new Blob(["\uFEFF", html], { type: 'application/vnd.ms-excel;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `service_report_${new Date().toISOString().slice(0, 10)}.xls`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
    }

    function renderServiceReport(result) {
        const showCost = serviceShowCostToggle.is(':checked');
        const showRetail = serviceShowRetailToggle.is(':checked');
        const incassationOnly = serviceIncassationOnlyToggle.is(':checked');
        const compact = serviceCompactToggle.is(':checked') || incassationOnly;
        lastServiceReportResult = result;

        const sourceSessions = Array.isArray(result?.sessions) ? result.sessions : [];
        const orphanIncassations = Array.isArray(result?.orphanIncassations) ? result.orphanIncassations : [];
        const sessions = incassationOnly
            ? sourceSessions.filter(session => Number(session.incassated_amount_cents || 0) > 0)
            : sourceSessions;
        const hasVisibleData = sessions.length || (incassationOnly && orphanIncassations.length);

        if (!result || !hasVisibleData) {
            const periodLabel = formatServicePeriodLabel(serviceDateFromFilter.val(), serviceDateToFilter.val());
            const emptyLabel = incassationOnly ? 'инкассации' : 'обслуживания';
            serviceReportDisplayArea.html(`<div class="service-empty">За период ${escapeHtml(periodLabel)} ${emptyLabel} не найдены.</div>`);
            return;
        }

        const summary = result.summary || {};
        const periodLabel = formatServicePeriodLabel(serviceDateFromFilter.val(), serviceDateToFilter.val());
        result.periodLabel = periodLabel;

        let html = '<div class="service-report-toolbar">';
        html += '<button type="button" class="btn btn-sm btn-outline-secondary" id="serviceReportExportCsvBtn"><i class="bi bi-filetype-csv"></i> CSV</button>';
        html += '<button type="button" class="btn btn-sm btn-outline-secondary" id="serviceReportExportXlsBtn"><i class="bi bi-file-earmark-excel"></i> XLS</button>';
        html += '</div>';
        html += `<h3 class="mt-3 mb-2">Обслуживание автоматов</h3>`;
        html += `<p class="lead">За период ${escapeHtml(periodLabel)} обслужено <strong>${formatNumber(summary.machinesServiced || 0)}</strong> автоматов, выполнено <strong>${formatNumber(summary.visitsCount || 0)}</strong> обслуживаний, инкассировано <strong>${formatMoney(summary.incassatedAmountCents || 0)} ₽</strong>.</p>`;
        html += serviceSummaryCards(summary, showCost, showRetail);

        if (!incassationOnly) {
            html += serviceAggregateTable('Загружено в автоматы', result.loadedProducts || [], { showCost, showRetail });
            html += serviceAggregateTable('Изъято из автоматов', result.removedProducts || [], { showCost, showRetail });
            html += serviceAggregateTable('Корректировки', result.adjustmentProducts || [], { showCost, showRetail, includeDirection: true });
        }

        html += `<div class="service-section"><h4 class="mt-3">${incassationOnly ? 'Инкассации по точкам' : 'Сеансы обслуживания'}</h4>`;
        sessions.forEach(session => {
            html += buildServiceSessionTable(session, { showCost, showRetail, compact });
        });
        if (incassationOnly) {
            orphanIncassations.forEach(inc => {
                html += buildStandaloneIncassationCard(inc, { compact: true });
            });
        }
        html += '</div>';

        serviceReportDisplayArea.html(html);

        serviceReportDisplayArea.find('#serviceReportExportCsvBtn').on('click', exportServiceReportCsv);
        serviceReportDisplayArea.find('#serviceReportExportXlsBtn').on('click', exportServiceReportXls);
        serviceReportDisplayArea.find('[data-service-toggle]').on('click', function() {
            const $btn = $(this);
            const $card = $btn.closest('.service-session-card');
            const isOpen = $card.hasClass('is-open') || !$card.hasClass('compact');
            if ($card.hasClass('compact')) {
                $card.toggleClass('is-open', !isOpen);
            }
            const expanded = !isOpen;
            $btn.attr('aria-expanded', expanded ? 'true' : 'false');
            $btn.attr('title', expanded ? 'Свернуть' : 'Раскрыть');
            $btn.text(expanded ? '−' : '+');
        });

        try {
            serviceReportDisplayArea.find('.table-responsive').each(function() {
                if (window.enhanceTable) window.enhanceTable(this);
            });
        } catch (_){}
    }

    async function runSyncSales() {
        try {
            const ownerId = localStorage.getItem('owner_id');
            if (!ownerId) return;
            console.log('[InventoryLog] Синхронизация данных...');
            const token = getAuthValue('token');
            const memberSessionToken = getMemberSessionToken();
            const headers = {};
            if (token) headers['x-auth-token'] = token;
            if (memberSessionToken) headers['x-member-session-token'] = memberSessionToken;
            const timeRes = await fetch(`/api/db/sales/latest-timestamp?ownerId=${ownerId}${token ? `&token=${encodeURIComponent(token)}` : ''}`, { headers });
            if (!timeRes.ok) throw new Error('Не удалось получить время последней продажи');
            const { latest_time } = await timeRes.json();
            const body = {
                dateFrom: latest_time,
                token,
                ownerId: ownerId
            };
            const syncRes = await fetch('/api/sync/sales', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            });
            if (!syncRes.ok) throw new Error('Ошибка синхронизации продаж');
            const summary = await syncRes.json().catch(()=>({}));
            console.log(`[InventoryLog] Синхронизация завершена. Новых продаж: ${summary.new_sales_found ?? '—'}`);
        } catch (_) { } 
    }

    async function generateReportWithSync() {
        await runSyncSales();
        generateReport();
    }

    // Event listeners for buttons
    generateReportBtn.on('click', generateReportWithSync);
    generateServiceReportBtn.on('click', loadServiceReport);
    generateIncassationReportBtn.on('click', loadIncassationJournal);
    generateStockReportBtn.on('click', handleStockLogView);
    // Ensure sales are synced before generating profitability to avoid stale data
    generateProfitReportBtn.on('click', async () => { try { await runSyncSales(); } catch(_){} loadProfitabilityReport(1); });
    $('#profitIncludeLossesToggle').on('change', () => loadProfitabilityReport(1));
    generateExpensesReportBtn.on('click', () => loadExpensesReport(1)); // Added handler for expenses report button
    serviceShowCostToggle.on('change', () => { if (lastServiceReportResult) renderServiceReport(lastServiceReportResult); });
    serviceShowRetailToggle.on('change', () => { if (lastServiceReportResult) renderServiceReport(lastServiceReportResult); });
    serviceCompactToggle.on('change', () => { if (lastServiceReportResult) renderServiceReport(lastServiceReportResult); });
    serviceIncassationOnlyToggle.on('change', () => { if (lastServiceReportResult) renderServiceReport(lastServiceReportResult); });
    incassationCorrectedOnlyToggle.on('change', () => { if (lastIncassationJournalResult) renderIncassationJournal(lastIncassationJournalResult); });
    [serviceIncludeLoadedToggle, serviceIncludeRemovedToggle, serviceIncludeAdjustmentsToggle].forEach($el => {
        $el.on('change', function() {
            if ($('#reportTabs button.active').attr('id') === 'service-report-tab') loadServiceReport();
        });
    });
    serviceDateFromFilter.on('change', function(){ setServicePeriodPresetLabel('Период'); });
    serviceDateToFilter.on('change', function(){ setServicePeriodPresetLabel('Период'); });
    servicePeriodPresetMenu.on('click', 'button[data-period]', function() {
        applyServiceQuickPeriodPreset($(this).data('period'), true);
    });
    incassationDateFromFilter.on('change', function(){ setIncassationPeriodPresetLabel('Период'); });
    incassationDateToFilter.on('change', function(){ setIncassationPeriodPresetLabel('Период'); });
    incassationPeriodPresetMenu.on('click', 'button[data-period]', function() {
        applyIncassationQuickPeriodPreset($(this).data('period'), true);
    });
    inventoryDateFromFilter.on('change', function(){ if (inventoryPeriodPresetBtnLabel.length) inventoryPeriodPresetBtnLabel.text('Период'); });
    inventoryDateToFilter.on('change', function(){ if (inventoryPeriodPresetBtnLabel.length) inventoryPeriodPresetBtnLabel.text('Период'); });
    inventoryPeriodPresetMenu.on('click', 'button[data-period]', function() {
        applyQuickPeriodToInputs(inventoryDateFromFilter, inventoryDateToFilter, inventoryPeriodPresetBtnLabel, $(this).data('period'));
        if ($('#reportTabs button.active').attr('id') === 'inventory-log-tab') generateReport();
    });
    stockDateFromFilter.on('change', function(){ if (stockPeriodPresetBtnLabel.length) stockPeriodPresetBtnLabel.text('Период'); });
    stockDateToFilter.on('change', function(){ if (stockPeriodPresetBtnLabel.length) stockPeriodPresetBtnLabel.text('Период'); });
    stockPeriodPresetMenu.on('click', 'button[data-period]', function() {
        applyQuickPeriodToInputs(stockDateFromFilter, stockDateToFilter, stockPeriodPresetBtnLabel, $(this).data('period'));
        if ($('#reportTabs button.active').attr('id') === 'stock-log-tab') handleStockLogView();
    });
    profitDateFromFilter.on('change', function(){ if (profitPeriodPresetBtnLabel.length) profitPeriodPresetBtnLabel.text('Период'); });
    profitDateToFilter.on('change', function(){ if (profitPeriodPresetBtnLabel.length) profitPeriodPresetBtnLabel.text('Период'); });
    profitPeriodPresetMenu.on('click', 'button[data-period]', function() {
        applyQuickPeriodToInputs(profitDateFromFilter, profitDateToFilter, profitPeriodPresetBtnLabel, $(this).data('period'));
        if ($('#reportTabs button.active').attr('id') === 'profitability-tab') loadProfitabilityReport(1);
    });
    expenseDateFromFilter.on('change', function(){ if (expensesPeriodPresetBtnLabel.length) expensesPeriodPresetBtnLabel.text('Период'); });
    expenseDateToFilter.on('change', function(){ if (expensesPeriodPresetBtnLabel.length) expensesPeriodPresetBtnLabel.text('Период'); });
    expensesPeriodPresetMenu.on('click', 'button[data-period]', function() {
        applyQuickPeriodToInputs(expenseDateFromFilter, expenseDateToFilter, expensesPeriodPresetBtnLabel, $(this).data('period'));
        if ($('#reportTabs button.active').attr('id') === 'expenses-report-tab') loadExpensesReport(1);
    });

    // Interlocking checkbox logic for Inventory Log tab
    summaryOnlyToggle.on('change', function() {
        if (this.checked) {
            byMachineToggle.prop('checked', false);
            errorsOnlyToggle.prop('checked', false);
        }
        generateReport();
    });

    byMachineToggle.on('change', function() {
        if (this.checked) {
            summaryOnlyToggle.prop('checked', false);
        } else {
            errorsOnlyToggle.prop('checked', false);
        }
        generateReport();
    });

    errorsOnlyToggle.on('change', function() {
        if (this.checked) {
            summaryOnlyToggle.prop('checked', false);
            if (!byMachineToggle.is(':checked')) {
                byMachineToggle.prop('checked', true);
                generateReport();
                return; // generateReport will call applyErrorFilter
            }
        }
        applyErrorFilter();
    });

    // Tab switching logic
    $('#reportTabs button').on('shown.bs.tab', function (e) {
        const targetTabId = $(e.target).attr('id');

        if (window.matchMedia('(max-width: 767.98px)').matches) {
            const targetPaneId = $(e.target).data('bs-target');
            const targetPane = $(targetPaneId);
            const controls = targetPane.find('.controls');
            if (controls.length > 0 && typeof window.applyOffcanvasForControls === 'function') {
                window.applyOffcanvasForControls(controls[0]);
            }
        }

        if (targetTabId === 'inventory-log-tab') {
            generateReportWithSync();
        } else if (targetTabId === 'service-report-tab') {
            loadServiceReport();
        } else if (targetTabId === 'incassation-journal-tab') {
            loadIncassationJournal();
        } else if (targetTabId === 'stock-log-tab') {
            loadStockLog(1);
        } else if (targetTabId === 'profitability-tab') {
            loadProfitabilityReport();
        } else if (targetTabId === 'expenses-report-tab') {
            loadExpensesReport(1);
        }
    });

    function generateReport() {
        const activeTabId = $('#reportTabs button.active').attr('id');
        if (activeTabId === 'inventory-log-tab') {
            if (summaryOnlyToggle.is(':checked')) {
                loadSummaryReport();
            } else if (byMachineToggle.is(':checked')) {
                loadByMachineReport();
            } else {
                loadLog(1);
            }
        } else if (activeTabId === 'service-report-tab') {
            loadServiceReport();
        } else if (activeTabId === 'incassation-journal-tab') {
            loadIncassationJournal();
        } else if (activeTabId === 'stock-log-tab') {
            loadStockLog(1);
        } else if (activeTabId === 'profitability-tab') {
            loadProfitabilityReport();
        }
    }

    async function loadByMachineReport() {
        displayArea.html('<div class="text-center"><div class="spinner-border text-primary"></div><p>Загрузка остатков по автоматам...</p></div>');
        paginationArea.empty();
        try {
            const memberSessionToken = getMemberSessionToken();
            const selectedMachineData = machineFilter.select2('data');
            const machineId = (selectedMachineData && selectedMachineData.length > 0) ? selectedMachineData[0].id : null;
            const filters = {
                ownerId: ownerId,
                quantityLte: $('#quantityLteFilter').val(),
                machineId: machineId,
                memberSessionToken
            };
            const query = new URLSearchParams(Object.entries(filters).filter(([_, v]) => v != null && v !== '')).toString();
            const result = await fetchJsonWithMemberSession(`/api/inventory/by-machine?${query}`);
            if (!result.success) throw new Error(result.error);
            let items = result.items || [];
            try {
                if (window.MachineVisibility && window.MachineVisibility.filterMachines) {
                    items = await window.MachineVisibility.filterMachines(items);
                }
            } catch (_){}
            renderByMachineTable(items);
        } catch (error) {
            displayArea.html(`<div class="alert alert-danger">Ошибка загрузки отчета: ${error.message}</div>`);
        }
    }

    function renderByMachineTable(items) {
        if (items.length === 0) {
            displayArea.html('<p class="text-center text-muted">Нет данных по остаткам для указанных фильтров.</p>');
            return;
        }

        const totalMachineCount = items.length;
        let totalValueInRubles = 0;
        let totalCashInRubles = 0;
        items.forEach(machine => {
            if (machine.products && machine.products.length > 0) {
                machine.products.forEach(prod => {
                    const itemValue = (Number(prod.quantity) || 0) * (Number(prod.price) || 0);
                    totalValueInRubles += itemValue;
                });
            }
            totalCashInRubles += Number(machine?.cash_status?.totalCashInRubles || 0);
        });
        const formattedTotalValue = totalValueInRubles.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
        const formattedTotalCash = totalCashInRubles.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 0 });

        let html = `<h3 class="mt-3 mb-3">В ${totalMachineCount}шт автоматов товара на общую сумму ${formattedTotalValue}р. Всего в автоматах наличных: ${formattedTotalCash}р.</h3>`;

        items.forEach(machine => {
            html += '<div class="machine-report-block">';
            html += `<h4 class="mt-4">${machine.machine_name} (${machine.machine_address})</h4>`;
            html += '<div class="table-responsive table-container table-mode-fit dash-table-wrap">';
            html += '<table class="table table-striped table-hover dash-fit-table by-machine-table">'; // Added class for easier selection
            html += '<thead><tr><th>Отсек</th><th>Наименование</th><th class="text-end">Остаток</th><th class="text-end">Цена</th><th class="text-center">Ошибка</th></tr></thead>';
            html += '<tbody>';
            if (machine.products && machine.products.length > 0) {
                machine.products.forEach(prod => {
                    const priceFormatted = (prod.price != null)
                        ? Number(prod.price).toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 0 })
                        : '0';
                    const errorCode = prod.error_code != null ? prod.error_code : '';
                    html += `<tr data-error-code="${errorCode}">\n                                <td>${prod.slot || ''}</td>\n                                <td>${prod.product_name}</td>\n                                <td class="text-end">${formatNumber(prod.quantity)}</td>\n                                <td class="text-end">${priceFormatted}</td>\n                                <td class="text-center error-cell">${errorCode}</td>\n                             </tr>`;
                });
            } else {
                html += '<tr><td colspan="5" class="text-center">Нет товаров в наличии для этого автомата.</td></tr>';
            }
            html += '</tbody></table></div>';

            // Add footer with machine status
            const packetTime = machine.last_packet_time ? formatTimestampRaw(machine.last_packet_time) : 'N/A';
            const cashStatus = machine.cash_status;
            let cashHtml = 'Наличные: сбор не проводился';
            if (cashStatus) {
                const formattedCash = cashStatus.totalCashInRubles.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB' });
                const formattedTime = cashStatus.lastIncassationTime ? new Date(cashStatus.lastIncassationTime).toLocaleString('ru-RU') : 'начала времен';
                cashHtml = `Наличных в автомате с ${formattedTime}: <span class="badge bg-success">${formattedCash}</span>`;
            }

            html += `<div class="d-flex justify-content-between align-items-center text-muted small p-2">
                <div class="cash-status">${cashHtml}</div>
                <div class="packet-status" style="text-align: right;">
                    Доп.ошибок: ${machine.allowed_errors != null ? machine.allowed_errors : 'N/A'} | UART: ${machine.uart_speed != null ? machine.uart_speed : 'N/A'} | Время: ${packetTime}
                </div>
            </div>`;
            html += '</div>'; // Close machine-report-block
        });
        displayArea.html(html);
        applyErrorFilter(); // Apply filter after rendering
    }

    function applyErrorFilter() {
        const errorsOnly = $('#errorsOnlyToggle').is(':checked');
        if (!byMachineToggle.is(':checked')) {
            // If not in by-machine mode, do nothing.
            return;
        }

        $('.machine-report-block').each(function() {
            const block = $(this);
            let visibleRows = 0;
            block.find('tbody tr').each(function() {
                const row = $(this);
                const errorCode = parseInt(row.data('error-code'), 10) || 0;
                if (errorsOnly) {
                    if (errorCode > 0) {
                        row.show();
                        visibleRows++;
                    } else {
                        row.hide();
                    }
                } else {
                    row.show();
                    visibleRows++;
                }
            });

            if (errorsOnly && visibleRows === 0) {
                block.hide();
            } else {
                block.show();
            }
        });
    }
    async function loadSummaryReport() {
        displayArea.html('<div class="text-center"><div class="spinner-border text-primary"></div><p>Загрузка сводки...</p></div>');
        paginationArea.empty();
        try {
            const memberSessionToken = getMemberSessionToken();
            const filters = {
                ownerId: ownerId,
                machineId: machineFilter.val(),
                productId: productFilter.val(),
                memberSessionToken
            };
            const query = new URLSearchParams(Object.entries(filters).filter(([_, v]) => v != null && v !== '')).toString();
            const result = await fetchJsonWithMemberSession(`/api/inventory/summary?${query}`);
            if (!result.success) throw new Error(result.error);
            renderSummaryTable(result.items || []);
        } catch (error) {
            displayArea.html(`<div class="alert alert-danger">Ошибка загрузки сводки: ${error.message}</div>`);
        }
    }

    function ensureServiceDateDefaults() {
        if (serviceDateFromFilter.val() && serviceDateToFilter.val()) return;
        applyServiceQuickPeriodPreset('today', false);
    }

    function ensureIncassationDateDefaults() {
        if (incassationDateFromFilter.val() && incassationDateToFilter.val()) return;
        applyIncassationQuickPeriodPreset('today', false);
    }

    async function loadServiceReport() {
        serviceReportDisplayArea.html('<div class="text-center"><div class="spinner-border text-primary"></div><p>Загрузка обслуживания...</p></div>');
        lastServiceReportResult = null;

        if (!serviceIncludeLoadedToggle.is(':checked') && !serviceIncludeRemovedToggle.is(':checked') && !serviceIncludeAdjustmentsToggle.is(':checked')) {
            serviceReportDisplayArea.html('<div class="alert alert-warning">Выберите хотя бы один тип действий: загружено, изъято или корректировки.</div>');
            return;
        }

        ensureServiceDateDefaults();

        try {
            const memberSessionToken = getMemberSessionToken();
            const filters = {
                ownerId,
                machineId: serviceMachineFilter.val(),
                productId: serviceProductFilter.val(),
                dateFrom: serviceDateFromFilter.val(),
                dateTo: serviceDateToFilter.val(),
                includeLoaded: serviceIncludeLoadedToggle.is(':checked') ? 1 : 0,
                includeRemoved: serviceIncludeRemovedToggle.is(':checked') ? 1 : 0,
                includeAdjustments: serviceIncludeAdjustmentsToggle.is(':checked') ? 1 : 0,
                sessionGapMinutes: serviceSessionGapFilter.val() || 20,
                memberSessionToken
            };

            const query = new URLSearchParams(Object.entries(filters).filter(([_, v]) => v != null && v !== '')).toString();
            const result = await fetchJsonWithMemberSession(`/api/inventory/service-report?${query}`);
            if (!result.success) throw new Error(result.error || 'Не удалось сформировать отчёт.');
            renderServiceReport(result);
        } catch (error) {
            serviceReportDisplayArea.html(`<div class="alert alert-danger">Ошибка загрузки отчёта по обслуживанию: ${escapeHtml(error.message || error)}</div>`);
        }
    }

    function renderIncassationJournal(result) {
        lastIncassationJournalResult = result;
        const items = Array.isArray(result?.items) ? result.items : [];
        const correctedOnly = incassationCorrectedOnlyToggle.is(':checked');
        const visibleItems = correctedOnly ? items.filter(item => item.is_time_corrected) : items;
        const periodLabel = formatServicePeriodLabel(incassationDateFromFilter.val(), incassationDateToFilter.val());
        result.periodLabel = periodLabel;

        if (!visibleItems.length) {
            incassationJournalDisplayArea.html(`<div class="service-empty">За период ${escapeHtml(periodLabel)} инкассации не найдены.</div>`);
            return;
        }

        const summary = visibleItems.reduce((acc, item) => {
            acc.count += 1;
            acc.totalAmountCents += Number(item.incassated_amount_cents) || 0;
            acc.machines.add(Number(item.machine_id) || 0);
            return acc;
        }, { count: 0, totalAmountCents: 0, machines: new Set() });

        let html = '<div class="service-report-toolbar">';
        html += '<button type="button" class="btn btn-sm btn-outline-secondary" id="incassationJournalExportCsvBtn"><i class="bi bi-filetype-csv"></i> CSV</button>';
        html += '<button type="button" class="btn btn-sm btn-outline-secondary" id="incassationJournalExportXlsBtn"><i class="bi bi-file-earmark-excel"></i> XLS</button>';
        html += '</div>';
        html += `<h3 class="mt-3 mb-2">Журнал инкассаций</h3>`;
        html += `<p class="lead">За период ${escapeHtml(periodLabel)} проведено <strong>${formatNumber(summary.count)}</strong> инкассаций по <strong>${formatNumber(Array.from(summary.machines).filter(Boolean).length)}</strong> автоматам на сумму <strong>${formatMoney(summary.totalAmountCents)} ₽</strong>.</p>`;
        html += serviceSummaryCards({
            machinesServiced: Array.from(summary.machines).filter(Boolean).length,
            visitsCount: summary.count,
            rowsCount: summary.count,
            loadedQty: 0,
            removedQty: 0,
            adjustmentInQty: 0,
            adjustmentOutQty: 0,
            incassationCount: summary.count,
            incassatedAmountCents: summary.totalAmountCents
        }, false, false);
        html += '<div class="service-section"><h4 class="mt-3">Инкассации</h4>';

        visibleItems.forEach(item => {
            const title = `${item.machine_name || 'Автомат'}${item.machine_address ? ` | ${item.machine_address}` : ''}`;
            const correctedBadge = item.is_time_corrected ? '<span class="badge text-bg-warning">Время скорректировано</span>' : '';
            const editBtn = canManageIncassations()
                ? `<button type="button" class="btn btn-sm btn-outline-primary ms-2" data-edit-incassation="${escapeHtml(item.id)}">Изменить время</button>`
                : '';
            html += `<div class="service-session-card compact is-open" data-service-session-id="journal-inc-${escapeHtml(item.id)}">
                <div class="service-session-head">
                    <div>
                        <h4 class="service-session-title">${escapeHtml(title)}</h4>
                        <div class="service-session-meta">Учитывается как: ${escapeHtml(formatTimestampRaw(item.effective_time || item.incassation_time))}</div>
                        <div class="service-session-meta">Нажато: ${escapeHtml(formatTimestampRaw(item.incassation_time))}</div>
                    </div>
                    <div class="service-session-meta text-end">
                        <div>${item.user_id ? `Пользователь #${escapeHtml(String(item.user_id))}` : 'Система'}</div>
                        <div><strong>${escapeHtml(formatMoney(item.incassated_amount_cents))} ₽</strong></div>
                    </div>
                </div>
                <div class="service-session-body">
                    <div class="service-session-badges">
                        <span class="badge text-bg-primary">Инкассация ${formatMoney(item.incassated_amount_cents)} ₽</span>
                        ${correctedBadge}
                    </div>
                    <div class="service-session-notes">
                        ${item.correction_reason ? `<strong>Причина:</strong> ${escapeHtml(item.correction_reason)}<br>` : ''}
                        <strong>Предыдущая граница:</strong> ${escapeHtml(formatTimestampRaw(item.prev_effective_time || '—'))}
                    </div>
                    <div class="mt-2">${editBtn}</div>
                </div>
            </div>`;
        });
        html += '</div>';

        incassationJournalDisplayArea.html(html);
        incassationJournalDisplayArea.find('#incassationJournalExportCsvBtn').on('click', exportIncassationJournalCsv);
        incassationJournalDisplayArea.find('#incassationJournalExportXlsBtn').on('click', exportIncassationJournalXls);
        incassationJournalDisplayArea.find('[data-edit-incassation]').on('click', function() {
            if (!canManageIncassations()) return;
            const id = Number($(this).data('edit-incassation')) || 0;
            const item = items.find(entry => Number(entry.id) === id);
            if (!item) return;
            currentIncassationEditItem = item;
            incassationEditModalMeta.text(`${item.machine_name || 'Автомат'}${item.machine_address ? ` | ${item.machine_address}` : ''}`);
            incassationEffectiveTimeInput.val(formatDateTimeLocalValue(item.effective_time || item.incassation_time));
            incassationCorrectionReasonInput.val(item.correction_reason || '');
            const modal = bootstrap.Modal.getOrCreateInstance(incassationEditModalEl);
            modal.show();
        });
    }

    async function loadIncassationJournal() {
        incassationJournalDisplayArea.html('<div class="text-center"><div class="spinner-border text-primary"></div><p>Загрузка журнала инкассаций...</p></div>');
        lastIncassationJournalResult = null;
        ensureIncassationDateDefaults();

        try {
            const memberSessionToken = getMemberSessionToken();
            const filters = {
                ownerId,
                machineId: incassationMachineFilter.val(),
                dateFrom: incassationDateFromFilter.val(),
                dateTo: incassationDateToFilter.val(),
                memberSessionToken
            };
            const query = new URLSearchParams(Object.entries(filters).filter(([_, v]) => v != null && v !== '')).toString();
            const result = await fetchJsonWithMemberSession(`/api/incassation/journal?${query}`);
            if (!result.success) throw new Error(result.error || 'Не удалось загрузить журнал.');
            renderIncassationJournal(result);
        } catch (error) {
            incassationJournalDisplayArea.html(`<div class="alert alert-danger">Ошибка загрузки журнала инкассаций: ${escapeHtml(error.message || error)}</div>`);
        }
    }

    function renderSummaryTable(items) {
        if (items.length === 0) {
            displayArea.html('<p class="text-center text-muted">Нет данных по остаткам.</p>');
            return;
        }
        const headers = ['Товар', 'Общее количество'];
        const data = items.map(item => [item.product_name, formatNumber(item.total_quantity)]);
        const result = { headers, data, rowClasses: new Array(data.length).fill('') };
        renderVendistaTable('logDisplayArea', result, 'Сводка по остаткам', 'fit');
    }

    // ---- Unified pagination helpers ----
    const __PAGE_SIZES = [50,100,200,500];
    function __getPageSize(key, def){ try{ const v=parseInt(localStorage.getItem(key)||String(def),10); return (__PAGE_SIZES.indexOf(v)>=0)?v:def; }catch(_){ return def; } }
    function __setPageSize(key, val){ try{ localStorage.setItem(key, String(val)); }catch(_){ } }
    function __renderStandardPagination($container, page, totalPages, storageKey, onPageChange){
      if (!totalPages || totalPages<=1){ try{$container.empty();}catch(_){ } return; }
      function btn(p, text, disabled, active){ return `<li class="page-item ${disabled?'disabled':''} ${active?'active':''}"><a class="page-link" href="#" data-page="${p}">${text}</a></li>`; }
      const items=[];
      // First/Prev
      items.push(btn(1,'«', page===1, false));
      items.push(btn(Math.max(1,page-1),'‹', page===1, false));
      // Window
      const w=2; const start=Math.max(1,page-w); const end=Math.min(totalPages,page+w);
      if (start>1) items.push(btn(1,'1', false, page===1));
      if (start>2) items.push('<li class="page-item disabled"><span class="page-link">…</span></li>');
      for(let i=start;i<=end;i++){ items.push(btn(i,String(i),false,i===page)); }
      if (end<totalPages-1) items.push('<li class="page-item disabled"><span class="page-link">…</span></li>');
      if (end<totalPages) items.push(btn(totalPages,String(totalPages),false,page===totalPages));
      // Next/Last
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
      try{ $container.html(html); }catch(_){ $container[0].innerHTML = html; }
      // events
      try{
        $container.find('a.page-link').on('click', function(e){ e.preventDefault(); const newPage = parseInt($(this).data('page'),10); if(newPage && newPage!==page) onPageChange(newPage); });
        $container.find(`#pg-size-${storageKey}`).on('change', function(){ __setPageSize(storageKey, parseInt(this.value,10)); onPageChange(1); });
      }catch(_){ }
    }

    async function loadLog(page = 1) {
        displayArea.html('<div class="text-center"><div class="spinner-border text-primary"></div><p>Загрузка журнала...</p></div>');
        paginationArea.empty();

        const filters = {
            ownerId: ownerId,
            pageNumber: page,
            itemsPerPage: __getPageSize('invLogPageSize', 100),
            dateFrom: $('#dateFromFilter').val(),
            dateTo: $('#dateToFilter').val(),
            machineId: machineFilter.val(),
            productId: productFilter.val(),
            changeType: $('#changeTypeFilter').val(),
            memberSessionToken: localStorage.getItem('member_session_token') || sessionStorage.getItem('member_session_token') || ''
        };
        
        Object.keys(filters).forEach(key => (filters[key] == null || filters[key] === '') && delete filters[key]);

        try {
            const query = new URLSearchParams(filters).toString();
            const result = await fetchJsonWithMemberSession(`/api/inventory/log?${query}`);

            if (!result.success) throw new Error(result.error);

            renderLogTable(result.items || [], result.totalChange);
            // Пагинация
            __renderStandardPagination(paginationArea, filters.pageNumber, result.totalPages, 'invLogPageSize', loadLog);

        } catch (error) {
            displayArea.html(`<div class="alert alert-danger">Ошибка загрузки журнала: ${error.message}</div>`);
        }
    }

    // --- Stock Log Functions ---
    async function loadStockLog(page = 1) {
        stockLogDisplayArea.html('<div class="text-center"><div class="spinner-border text-primary"></div><p>Загрузка журнала склада...</p></div>');
        stockLogPagination.empty();

        const filters = {
            ownerId: ownerId,
            pageNumber: page,
            itemsPerPage: __getPageSize('stockLogPageSize', 100),
            dateFrom: stockDateFromFilter.val(),
            dateTo: stockDateToFilter.val(),
            productId: stockProductFilter.val(),
            movementType: stockMovementTypeFilter.val()
        };

        Object.keys(filters).forEach(key => (filters[key] == null || filters[key] === '') && delete filters[key]);

        try {
            const result = await apiCall('warehouse/stock-log', filters);
            if (!result.success) throw new Error(result.error);

            renderStockLogTable(result.items || []);
            const totalPages = result.totalPages || Math.ceil((result.totalItems || 0) / filters.itemsPerPage);
            __renderStandardPagination(stockLogPagination, filters.pageNumber, totalPages, 'stockLogPageSize', loadStockLog);

        } catch (error) {
            stockLogDisplayArea.html(`<div class="alert alert-danger">Ошибка загрузки журнала склада: ${error.message}</div>`);
        }
    }

        const profitGroupByFilter = $('#profitGroupByFilter');

    // --- Profitability Report Functions ---
    async function loadProfitabilityReport(page = 1) {
        profitabilityDisplayArea.html('<div class="text-center"><div class="spinner-border text-primary"></div><p>Загрузка отчета по прибыльности...</p></div>');
        profitabilityPagination.empty();

        // Read fresh values directly to avoid any stale references
        const dfEl = document.getElementById('profitDateFromFilter');
        const dtEl = document.getElementById('profitDateToFilter');
        const dateFromVal = (dfEl && dfEl.value) || profitDateFromFilter.val();
        const dateToVal = (dtEl && dtEl.value) || profitDateToFilter.val();
        const machineVal = (document.getElementById('profitMachineFilter') && $('#profitMachineFilter').val()) || profitMachineFilter.val();
        const productVal = (document.getElementById('profitProductFilter') && $('#profitProductFilter').val()) || profitProductFilter.val();

        const filters = {
            ownerId: ownerId,
            pageNumber: page,
            itemsPerPage: 1000, // Increase limit for grouped reports
            dateFrom: dateFromVal,
            dateTo: dateToVal,
            productId: productVal,
            machineId: machineVal,
            groupBy: profitGroupByFilter.val(), // Add group by filter
            includeLosses: $('#profitIncludeLossesToggle').is(':checked') ? 1 : 0,
            _ts: Date.now() // bust any intermediary caches just in case
        };

        Object.keys(filters).forEach(key => (filters[key] == null || filters[key] === '') && delete filters[key]);

        try {
            console.log('[Profitability] Request filters:', JSON.stringify(filters));
            const result = await apiCall('profitability', filters);
            if (!result.success) throw new Error(result.error);
            renderProfitabilityTable(result.items || [], filters.groupBy);
            // Pagination might not be needed for grouped reports if we fetch all data
            // renderProfitabilityPagination(result);
        } catch (error) {
            profitabilityDisplayArea.html(`<div class="alert alert-danger">Ошибка загрузки отчета по прибыльности: ${error.message}</div>`);
        }
    }

    function renderProfitabilityTable(items, groupBy) {
        if (items.length === 0) {
            profitabilityDisplayArea.html('<p class="text-center text-muted">Данные по прибыльности не найдены для указанных фильтров.</p>');
            return;
        }

        let totalRow = null;
        const individualItems = [];
        items.forEach(item => {
            if (item.is_total_row) {
                totalRow = item;
            } else {
                individualItems.push(item);
            }
        });

        let headers;
        let data = [];

        switch (groupBy) {
            case 'product':
                headers = ['Товар', 'Продажи (руб.)', 'Себестоимость (руб.)', 'Прибыль (руб.)', 'Кол-во продано'];
                break;
            case 'address':
                headers = ['Адрес', 'Продажи (руб.)', 'Себестоимость (руб.)', 'Прибыль (руб.)', 'Кол-во продано'];
                break;
            default: // 'detailed'
                headers = ['Автомат', 'Товар', 'Продажи (руб.)', 'Себестоимость (руб.)', 'Прибыль (руб.)', 'Кол-во продано'];
                break;
        }

        if (groupBy === 'detailed') {
            individualItems.forEach(item => {
                const totalRevenueRubles = (item.total_revenue_cents / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                const totalCostRubles = (item.total_cost_cents / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                const totalProfitRubles = (item.total_profit_cents / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                data.push([
                    item.machine_name || 'N/A',
                    item.product_name || 'N/A',
                    totalRevenueRubles,
                    totalCostRubles,
                    totalProfitRubles,
                    formatNumber(item.total_quantity_sold)
                ]);
            });
        } else {
            const groupedData = new Map();
            const groupByKey = groupBy === 'product' ? 'product_name' : 'machine_name';

            individualItems.forEach(item => {
                const key = item[groupByKey] || 'N/A';
                if (!groupedData.has(key)) {
                    groupedData.set(key, {
                        total_revenue_cents: 0,
                        total_cost_cents: 0,
                        total_profit_cents: 0,
                        total_quantity_sold: 0,
                    });
                }
                const group = groupedData.get(key);
                group.total_revenue_cents += parseFloat(item.total_revenue_cents || 0);
                group.total_cost_cents += parseFloat(item.total_cost_cents || 0);
                group.total_profit_cents += parseFloat(item.total_profit_cents || 0);
                group.total_quantity_sold += parseFloat(item.total_quantity_sold || 0);
            });

            for (const [key, group] of groupedData.entries()) {
                const totalRevenueRubles = (group.total_revenue_cents / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                const totalCostRubles = (group.total_cost_cents / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                const totalProfitRubles = (group.total_profit_cents / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                data.push([
                    key,
                    totalRevenueRubles,
                    totalCostRubles,
                    totalProfitRubles,
                    formatNumber(group.total_quantity_sold)
                ]);
            }
        }

        const rowClasses = new Array(data.length).fill('');
        if (totalRow) {
            const totalRevenueRubles = (totalRow.total_revenue_cents / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const totalCostRubles = (totalRow.total_cost_cents / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const totalProfitRubles = (totalRow.total_profit_cents / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const totalWriteOffRubles = (Number(totalRow.total_writeoff_cents||0) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const totalExpensesRubles = (Number(totalRow.total_expenses_cents||0) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

            let totalRowData = [];
            if (groupBy === 'product') {
                totalRowData = ['Итого по всем товарам', totalRevenueRubles, totalCostRubles, totalProfitRubles, formatNumber(totalRow.total_quantity_sold)];
            } else if (groupBy === 'address') {
                totalRowData = ['Итого по всем адресам', totalRevenueRubles, totalCostRubles, totalProfitRubles, formatNumber(totalRow.total_quantity_sold)];
            } else { // detailed
                totalRowData = ['Все автоматы', 'Итого', totalRevenueRubles, totalCostRubles, totalProfitRubles, formatNumber(totalRow.total_quantity_sold)];
            }
            data.unshift(totalRowData);
            rowClasses.unshift('table-primary fw-bold');
        }

        const result = { headers, data, rowClasses };
        renderVendistaTable('profitabilityDisplayArea', result, 'Отчет по прибыльности', 'fit');
        // If includeLosses, show summary of write-offs and expenses near totals
        try{
          var includeLosses = $('#profitIncludeLossesToggle').is(':checked');
          if (includeLosses && totalRow){
            var w = Number(totalRow.total_writeoff_cents||0);
            var e = Number(totalRow.total_expenses_cents||0);
            if (w>0 || e>0){
              var $wrap = $('#profitabilityDisplayArea');
              var p = $('<div class="alert alert-light py-1 my-2" role="alert"></div>');
              var html = '<small>Списания за период: <strong>'+ (w/100).toLocaleString('ru-RU', {minimumFractionDigits:2, maximumFractionDigits:2}) +' ₽</strong>';
              html += ' • Расходы: <strong>'+ (e/100).toLocaleString('ru-RU', {minimumFractionDigits:2, maximumFractionDigits:2}) +' ₽</strong></small>';
              p.html(html);
              $wrap.prepend(p);
            }
          }
        }catch(_){ }
    }

    function renderProfitabilityPagination(result) {
        const { page, totalPages } = result;
        if (!totalPages || totalPages <= 1) { profitabilityPagination.empty(); return; }

        const btn = (p, text, active=false, disabled=false) => `\
<li class="page-item ${active?'active':''} ${disabled?'disabled':''}">\
  <a class="page-link" href="#" data-page="${p}">${text}</a>\
</li>`;

        const items = [];
        items.push(btn(Math.max(1, page-1), '‹', false, page===1));
        if (page > 3) items.push(`<li class="page-item disabled"><span class="page-link">…</span></li>`);
        const middle = [page-1, page, page+1].filter(p=>p>1 && p<totalPages-1);
        if (page <= 3) for(let i=1; i<=Math.min(totalPages, 5); i++) if(!items.find(it=>it.includes(`data-page="${i}"`))) items.push(btn(i,String(i),i===page));
        else middle.forEach(pn => items.push(btn(pn, String(pn), pn===page)));
        if (page < totalPages-2) items.push(`<li class="page-item disabled"><span class="page-link">…</span></li>`);
        if (totalPages > 1) items.push(btn(totalPages, String(totalPages), page===totalPages));
        items.push(btn(Math.min(totalPages, page+1), '›', false, page===totalPages));

        const html = `<ul class="pagination pagination-sm justify-content-center">${[...new Set(items)].join('')}</ul>`;
        profitabilityPagination.html(html);

        profitabilityPagination.find('a.page-link').on('click', function(e){
          e.preventDefault();
          const newPage = $(this).data('page');
          if (newPage && newPage !== page) loadProfitabilityReport(newPage);
        });
    }

    // --- Expenses Report Functions ---
    async function loadExpensesReport(page = 1) {
        expensesDisplayArea.html('<div class="text-center"><div class="spinner-border text-primary"></div><p>Загрузка отчета по расходам...</p></div>');
        expensesPagination.empty();

        const filters = {
            ownerId: ownerId,
            pageNumber: page,
            itemsPerPage: __getPageSize('expensesPageSize', 100),
            dateFrom: expenseDateFromFilter.val(),
            dateTo: expenseDateToFilter.val(),
            category: expenseCategoryFilter.val(),
            description: expenseDescriptionFilter.val()
        };

        Object.keys(filters).forEach(key => (filters[key] == null || filters[key] === '') && delete filters[key]);

        try {
            const result = await apiCall('warehouse/expenses-log', filters);
            if (!result.success) throw new Error(result.error);
            renderExpensesTable(result.items || []);
            const totalPages = result.totalPages || Math.ceil((result.totalItems || 0) / filters.itemsPerPage);
            __renderStandardPagination(expensesPagination, filters.pageNumber, totalPages, 'expensesPageSize', loadExpensesReport);
        } catch (error) {
            expensesDisplayArea.html(`<div class="alert alert-danger">Ошибка загрузки отчета по расходам: ${error.message}</div>`);
        }
    }

    function renderLogTable(items, totalChange) {
        if (items.length === 0) {
            displayArea.html('<p class="text-center text-muted">Записи не найдены для указанных фильтров.</p>');
            return;
        }

        const deleteMode = $('#enableDeleteModeToggle').is(':checked');

        const typeMap = {
            'SALE': 'Продажа',
            'REPLENISHMENT': 'Пополнение',
            'ADJUSTMENT': 'Корректировка',
            'SWAP_IN': 'Смена (приход)',
            'SWAP_OUT': 'Смена (уход)'
        };

        const headers = ['Время', 'Автомат', 'ID Терминала', 'Товар', 'Тип операции', 'Изменение', 'Причина / ID Продажи', 'User ID'];
        if (deleteMode) {
            headers.push('Действия');
        }

        const data = items.map(item => {
            const sign = item.quantity_change > 0 ? '+' : (item.quantity_change < 0 ? '-' : '');
            const quantity = formatNumber(Math.abs(item.quantity_change));
            const rowData = [
                formatTimestampRaw(item.timestamp),
                item.machine_address || item.machine_name || 'N/A',
                item.terminal_id || 'N/A',
                item.product_name || 'N/A',
                typeMap[item.change_type] || item.change_type,
                `${sign}${quantity}`,
                item.reason || (item.related_sale_id ? `Продажа #${item.related_sale_id}` : ''),
                item.user_id || 'Система'
            ];

            if (deleteMode) {
                const isSale = item.change_type === 'SALE';
                const deleteButton = isSale
                    ? '' // No button for sales
                    : `<button class="btn btn-sm btn-danger delete-log-btn" data-id="${item.id}"><i class="bi bi-trash"></i></button>`;
                rowData.push(deleteButton);
            }
            return rowData;
        });

        const htmlColumns = deleteMode ? [headers.length - 1] : [];
        const result = { headers, data, rowClasses: new Array(data.length).fill('') };
        renderVendistaTable('logDisplayArea', result, 'Журнал движений', 'fit', htmlColumns);
    }

    function renderStockLogTable(items) {
        if (items.length === 0) {
            stockLogDisplayArea.html('<p class="text-center text-muted">Записи журнала склада не найдены для указанных фильтров.</p>');
            return;
        }

        const typeMap = {
            'STOCK_IN': 'Поступление на склад',
            'LOAD_TO_MACHINE': 'Загрузка в автомат',
            'RETURN_FROM_MACHINE': 'Возврат из автомата',
            'MANUAL_ADJUSTMENT': 'Ручная корректировка',
            'WRITE_OFF': 'Списание'
        };

        const headers = ['Дата', 'Товар', 'Тип движения', 'Изменение', 'Себестоимость', 'Комментарий', 'Действия'];
        const data = items.map(item => {
            const sign = item.quantity_change > 0 ? '+' : (item.quantity_change < 0 ? '-' : '');
            const quantity = formatNumber(Math.abs(item.quantity_change));
            const costPrice = (item.cost_price_per_item / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const deleteButton = `<button class="btn btn-sm btn-danger delete-stock-log-btn" data-id="${item.id}"><i class="bi bi-trash"></i></button>`;
            return [
                formatDateOnly(item.operation_date),
                item.product_name || 'N/A',
                typeMap[item.movement_type] || item.movement_type,
                `${sign}${quantity}`,
                costPrice,
                item.comment || '',
                deleteButton
            ];
        });
        const result = { headers, data, rowClasses: new Array(data.length).fill('') };
        renderVendistaTable('stockLogDisplayArea', result, 'Журнал склада', 'fit', [6]); // Pass index 6 for 'Действия' column

        // Attach event listeners for delete buttons
        stockLogDisplayArea.find('.delete-stock-log-btn').on('click', async function() {
            const entryId = $(this).data('id');
            if (confirm(`Вы уверены, что хотите удалить запись журнала склада ID ${entryId}? Это действие необратимо.`)) {
                try {
                    const ownerId = localStorage.getItem('owner_id');
                    const result = await apiCall('warehouse/stock-log/delete', { id: entryId, ownerId: parseInt(ownerId, 10) });
                    if (result.success) {
                        showStatus(`Запись ID ${entryId} успешно удалена.`, 'success');
                        // Find current page and reload
                    // Перезагружаем текущую страницу
                    const current = parseInt($('#stockLogPagination .page-item.active a').data('page'), 10) || 1;
                    loadStockLog(current);
                    } else {
                        throw new Error(result.error || 'Неизвестная ошибка при удалении.');
                    }
                } catch (error) {
                    showStatus(`Ошибка удаления записи: ${error.message}`, 'error');
                    console.error('Error deleting stock log entry:', error);
                }
            }
        });
    }

    function renderExpensesTable(items) {
        if (items.length === 0) {
            expensesDisplayArea.html('<p class="text-center text-muted">Записи о расходах не найдены для указанных фильтров.</p>');
            return;
        }

        const headers = ['Время', 'Описание', 'Категория', 'Сумма (руб.)', 'User ID', 'Действия'];
        let totalCents = 0;
        const data = items.map(item => {
            totalCents += Number(item.amount||0);
            const amountRubles = (item.amount / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const deleteButton = `<button class="btn btn-sm btn-danger delete-expense-btn" data-id="${item.id}"><i class="bi bi-trash"></i></button>`;
            return [
                formatDateOnly(item.operation_date),
                item.description || '',
                item.category || '',
                amountRubles,
                item.user_id || 'N/A',
                deleteButton
            ];
        });
        const result = { headers, data, rowClasses: new Array(data.length).fill('') };
        renderVendistaTable('expensesDisplayArea', result, 'Отчет по расходам', 'fit', [5]); // Pass index 5 for 'Действия' column
        // Place total summary on the same line with export icons
        try{
          const totalRub = (totalCents/100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          const wrap = document.getElementById('expensesDisplayArea');
          const hdrLeft = wrap && wrap.querySelector('.table-header-row .header-left');
          if (hdrLeft){ hdrLeft.innerHTML = '<small>Итого расходов за период: <strong>'+totalRub+' ₽</strong></small>'; }
          else {
            const info = document.createElement('div'); info.className='alert alert-light py-1 my-2'; info.innerHTML='<small>Итого расходов за период: <strong>'+totalRub+' ₽</strong></small>';
            wrap && wrap.prepend(info);
          }
        }catch(_){ }

        // Attach event listeners for delete buttons
        expensesDisplayArea.find('.delete-expense-btn').on('click', async function() {
            const expenseId = $(this).data('id');
            if (confirm(`Вы уверены, что хотите удалить расход ID ${expenseId}?`)) {
                try {
                    const ownerId = localStorage.getItem('owner_id');
                    const result = await apiCall('warehouse/expense/delete', { id: expenseId, ownerId: parseInt(ownerId, 10) });
                    if (result.success) {
                        showStatus(`Расход ID ${expenseId} успешно удален.`, 'success');
                        loadExpensesReport(1); // Reload report after deletion
                    } else {
                        throw new Error(result.error || 'Неизвестная ошибка при удалении.');
                    }
                } catch (error) {
                    showStatus(`Ошибка удаления расхода: ${error.message}`, 'error');
                    console.error('Error deleting expense:', error);
                }
            }
        });
    }

    saveIncassationCorrectionBtn.on('click', async function() {
        if (!currentIncassationEditItem || !canManageIncassations()) return;
        const effectiveTime = String(incassationEffectiveTimeInput.val() || '').trim();
        const reason = String(incassationCorrectionReasonInput.val() || '').trim();
        if (!effectiveTime) {
            showStatus('Укажите новое время инкассации.', 'warning');
            return;
        }
        if (!reason) {
            showStatus('Укажите причину корректировки.', 'warning');
            return;
        }
        try {
            saveIncassationCorrectionBtn.prop('disabled', true);
            const result = await apiCall('incassation/update-time', {
                ownerId: ownerId,
                userId: getAuthValue('user_id'),
                incassationId: currentIncassationEditItem.id,
                effectiveTime,
                reason
            });
            if (!result.success) throw new Error(result.error || 'Не удалось сохранить корректировку.');
            bootstrap.Modal.getOrCreateInstance(incassationEditModalEl).hide();
            showStatus('Время инкассации скорректировано.', 'success');
            currentIncassationEditItem = null;
            await loadIncassationJournal();
            if (lastServiceReportResult || $('#reportTabs button.active').attr('id') === 'service-report-tab') {
                loadServiceReport();
            }
        } catch (error) {
            showStatus(`Ошибка сохранения: ${error.message}`, 'error');
        } finally {
            saveIncassationCorrectionBtn.prop('disabled', false);
        }
    });

    // --- Initialization logic ---
    const initLoad = () => {
        populateFilters().then(() => {
            // Set the correct mobile filter on initial load
            if (window.matchMedia('(max-width: 767.98px)').matches) {
                const activeTabPane = $('.tab-content .tab-pane.active');
                const controls = activeTabPane.find('.controls');
                if (controls.length > 0 && typeof window.applyOffcanvasForControls === 'function') {
                    window.applyOffcanvasForControls(controls[0]);
                }
            }

            const activeTabId = $('#reportTabs button.active').attr('id');
            if (activeTabId === 'inventory-log-tab') {
                generateReportWithSync();
        } else if (activeTabId === 'service-report-tab') {
            loadServiceReport();
        } else if (activeTabId === 'incassation-journal-tab') {
            loadIncassationJournal();
        } else if (activeTabId === 'stock-log-tab') {
            loadStockLog(1);
            } else if (activeTabId === 'profitability-tab') {
                loadProfitabilityReport();
            } else if (activeTabId === 'expenses-report-tab') {
                loadExpensesReport(1);
            }
        }).catch(() => {
            // Fallback if populateFilters fails, still try to generate report
            const activeTabId = $('#reportTabs button.active').attr('id');
            if (activeTabId === 'inventory-log-tab') {
                generateReportWithSync();
        } else if (activeTabId === 'service-report-tab') {
            loadServiceReport();
        } else if (activeTabId === 'incassation-journal-tab') {
            loadIncassationJournal();
        } else if (activeTabId === 'stock-log-tab') {
            loadStockLog(1);
            } else if (activeTabId === 'profitability-tab') {
                loadProfitabilityReport();
            } else if (activeTabId === 'expenses-report-tab') {
                loadExpensesReport(1);
            }
        });
    };

    // On desktop, load immediately.
    // On mobile, wait for the off-canvas filters to be ready.
    if (window.matchMedia('(min-width: 767.99px)').matches) {
        initLoad();
    } else {
        document.addEventListener('mobileFiltersReady', initLoad, { once: true });
    }
});
