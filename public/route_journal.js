document.addEventListener('DOMContentLoaded', function () {
    const refs = {
        routeSummaryGrid: document.getElementById('routeSummaryGrid'),
        routeFiltersSection: document.getElementById('routeFiltersSection'),
        routeMapSection: document.getElementById('routeMapSection'),
        routePlanSection: document.getElementById('routePlanSection'),
        routeMobileFiltersBtn: document.getElementById('routeMobileFiltersBtn'),
        routeMobileMapBtn: document.getElementById('routeMobileMapBtn'),
        routeMobilePlanBtn: document.getElementById('routeMobilePlanBtn'),
        routeMobilePlanCount: document.getElementById('routeMobilePlanCount'),
        routeMapSelectionSub: document.getElementById('routeMapSelectionSub'),
        routeMachineFilter: $('#routeMachineFilter'),
        routeSearchInput: document.getElementById('routeSearchInput'),
        routeDateFrom: document.getElementById('routeDateFrom'),
        routeDateTo: document.getElementById('routeDateTo'),
        routePeriodPresetBtnLabel: document.getElementById('routePeriodPresetBtnLabel'),
        routePeriodPresetMenu: document.getElementById('routePeriodPresetMenu'),
        lowStockThresholdInput: document.getElementById('lowStockThresholdInput'),
        cashMinInput: document.getElementById('cashMinInput'),
        errorThresholdInput: document.getElementById('errorThresholdInput'),
        hideServicedToggle: document.getElementById('hideServicedToggle'),
        dimServicedToggle: document.getElementById('dimServicedToggle'),
        includeIncassationToggle: document.getElementById('includeIncassationToggle'),
        onlyCashToggle: document.getElementById('onlyCashToggle'),
        onlyLowStockToggle: document.getElementById('onlyLowStockToggle'),
        onlyErrorsToggle: document.getElementById('onlyErrorsToggle'),
        applyRouteFiltersBtn: document.getElementById('applyRouteFiltersBtn'),
        refreshRoutePointsBtn: document.getElementById('refreshRoutePointsBtn'),
        geocodeMissingBtn: document.getElementById('geocodeMissingBtn'),
        selectAllPointsBtn: document.getElementById('selectAllPointsBtn'),
        clearAllPointsBtn: document.getElementById('clearAllPointsBtn'),
        routeSyncStatus: document.getElementById('routeSyncStatus'),
        routePointList: document.getElementById('routePointList'),
        fitPointsBtn: document.getElementById('fitPointsBtn'),
        selectVisibleAreaBtn: document.getElementById('selectVisibleAreaBtn'),
        clearSelectionBtn: document.getElementById('clearSelectionBtn'),
        groupSelectToggle: document.getElementById('groupSelectToggle'),
        routeStartAddressInput: document.getElementById('routeStartAddressInput'),
        routePlanTitleInput: document.getElementById('routePlanTitleInput'),
        routePlanDateInput: document.getElementById('routePlanDateInput'),
        routePlanNotesInput: document.getElementById('routePlanNotesInput'),
        buildRouteBtn: document.getElementById('buildRouteBtn'),
        optimizeRouteBtn: document.getElementById('optimizeRouteBtn'),
        saveRoutePlanBtn: document.getElementById('saveRoutePlanBtn'),
        openRouteInYandexBtn: document.getElementById('openRouteInYandexBtn'),
        copyRouteLinkBtn: document.getElementById('copyRouteLinkBtn'),
        shareRouteLinkBtn: document.getElementById('shareRouteLinkBtn'),
        selectedRoutePointsCount: document.getElementById('selectedRoutePointsCount'),
        routeDistanceValue: document.getElementById('routeDistanceValue'),
        routeDurationValue: document.getElementById('routeDurationValue'),
        routeSelectionList: document.getElementById('routeSelectionList'),
        refreshRoutePlansBtn: document.getElementById('refreshRoutePlansBtn'),
        savedRoutePlansList: document.getElementById('savedRoutePlansList'),
        routeAddressModalEl: document.getElementById('routeAddressModal'),
        routeAddressModalMeta: document.getElementById('routeAddressModalMeta'),
        routeAddressInput: document.getElementById('routeAddressInput'),
        saveRouteAddressBtn: document.getElementById('saveRouteAddressBtn'),
        routeLinkModalEl: document.getElementById('routeLinkModal'),
        routeLinkOutput: document.getElementById('routeLinkOutput'),
        routeLinkModalCopyBtn: document.getElementById('routeLinkModalCopyBtn')
    };

    const state = {
        points: [],
        pointsByMachineId: new Map(),
        selectedMachineIds: [],
        plans: [],
        currentPlanId: null,
        mapReady: false,
        map: null,
        clusterer: null,
        placemarks: new Map(),
        multiRoute: null,
        editingPoint: null,
        geocodeInFlight: new Map(),
        startPointCoords: null,
        activeMobileSection: 'filters'
    };
    let ymapsLoadPromise = null;

    function setMapPlaceholder(message, kind = 'muted') {
        const mapEl = document.getElementById('routeMap');
        if (!mapEl) return;
        if (state.mapReady && !message) return;
        if (!message) {
            mapEl.innerHTML = '';
            return;
        }
        const color = kind === 'error' ? '#991b1b' : '#475569';
        mapEl.innerHTML = `
            <div style="height:100%;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;color:${color};font-size:14px;line-height:1.45;">
                <div>
                    <div style="font-weight:700;margin-bottom:8px;">Карта маршрутов</div>
                    <div>${escapeHtml(message || 'Подготовка карты...')}</div>
                </div>
            </div>
        `;
    }

    function fitMapViewport() {
        if (!state.mapReady || !state.map || !state.map.container || typeof state.map.container.fitToViewport !== 'function') return;
        try {
            state.map.container.fitToViewport();
        } catch (_) {}
    }

    function isMobileLayout() {
        return window.matchMedia('(max-width: 991.98px)').matches;
    }

    function activateMobileSection(section) {
        state.activeMobileSection = section || state.activeMobileSection || 'filters';
        if (!refs.routeFiltersSection || !refs.routeMapSection || !refs.routePlanSection) return;
        if (!isMobileLayout()) {
            document.body.classList.remove('mobile-map-fullscreen');
            refs.routeFiltersSection.classList.remove('mobile-hidden');
            refs.routeMapSection.classList.remove('mobile-hidden');
            refs.routePlanSection.classList.remove('mobile-hidden');
            if (refs.routeMobileFiltersBtn) refs.routeMobileFiltersBtn.className = 'btn btn-outline-primary';
            if (refs.routeMobileMapBtn) refs.routeMobileMapBtn.className = 'btn btn-outline-primary';
            if (refs.routeMobilePlanBtn) refs.routeMobilePlanBtn.className = 'btn btn-outline-primary';
            return;
        }
        refs.routeFiltersSection.classList.toggle('mobile-hidden', state.activeMobileSection !== 'filters');
        refs.routeMapSection.classList.toggle('mobile-hidden', state.activeMobileSection !== 'map');
        refs.routePlanSection.classList.toggle('mobile-hidden', state.activeMobileSection !== 'plan');
        document.body.classList.toggle('mobile-map-fullscreen', state.activeMobileSection === 'map');
        if (refs.routeMobileFiltersBtn) refs.routeMobileFiltersBtn.className = `btn ${state.activeMobileSection === 'filters' ? 'btn-primary' : 'btn-outline-primary'}`;
        if (refs.routeMobileMapBtn) refs.routeMobileMapBtn.className = `btn ${state.activeMobileSection === 'map' ? 'btn-primary' : 'btn-outline-primary'}`;
        if (refs.routeMobilePlanBtn) refs.routeMobilePlanBtn.className = `btn ${state.activeMobileSection === 'plan' ? 'btn-primary' : 'btn-outline-primary'}`;
        if (state.activeMobileSection === 'map') {
            window.setTimeout(fitMapViewport, 80);
            window.setTimeout(fitMapViewport, 220);
        }
    }

    function loadYandexMapsApi() {
        if (window.ymaps && typeof window.ymaps.ready === 'function') {
            return Promise.resolve(window.ymaps);
        }
        if (ymapsLoadPromise) return ymapsLoadPromise;

        ymapsLoadPromise = new Promise((resolve, reject) => {
            const existing = document.querySelector('script[data-yandex-maps-api="1"]');
            const finishWhenReady = () => {
                if (window.ymaps && typeof window.ymaps.ready === 'function') {
                    resolve(window.ymaps);
                    return true;
                }
                return false;
            };
            if (finishWhenReady()) return;

            const timeout = window.setTimeout(() => {
                reject(new Error('API Яндекс.Карт не ответил вовремя'));
            }, 15000);

            const handleLoad = () => {
                if (finishWhenReady()) {
                    window.clearTimeout(timeout);
                    return;
                }
                window.setTimeout(() => {
                    if (finishWhenReady()) {
                        window.clearTimeout(timeout);
                        return;
                    }
                    reject(new Error('API Яндекс.Карт загрузился некорректно'));
                }, 400);
            };

            if (existing) {
                existing.addEventListener('load', handleLoad, { once: true });
                existing.addEventListener('error', () => {
                    window.clearTimeout(timeout);
                    reject(new Error('Не удалось загрузить API Яндекс.Карт'));
                }, { once: true });
                return;
            }

            const script = document.createElement('script');
            script.src = 'https://api-maps.yandex.ru/2.1/?apikey=e812ff72-637b-43d9-bb29-f5b9e95dc487&lang=ru_RU&csp=true';
            script.async = true;
            script.defer = true;
            script.dataset.yandexMapsApi = '1';
            script.addEventListener('load', handleLoad, { once: true });
            script.addEventListener('error', () => {
                window.clearTimeout(timeout);
                reject(new Error('Не удалось загрузить API Яндекс.Карт'));
            }, { once: true });
            document.head.appendChild(script);
        });

        return ymapsLoadPromise;
    }

    function getToken() {
        return localStorage.getItem('token') || sessionStorage.getItem('token') || '';
    }

    function getOwnerId() {
        return localStorage.getItem('owner_id') || sessionStorage.getItem('owner_id') || '';
    }

    function getUserId() {
        return localStorage.getItem('user_id') || sessionStorage.getItem('user_id') || '';
    }

    function getMemberSessionToken() {
        return localStorage.getItem('member_session_token') || sessionStorage.getItem('member_session_token') || '';
    }

    function isAdmin() {
        const memberSessionToken = getMemberSessionToken();
        if (!memberSessionToken) return true;
        return String(localStorage.getItem('member_is_admin') || sessionStorage.getItem('member_is_admin') || '') === '1';
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function formatMoney(value) {
        return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Number(value || 0));
    }

    function formatNumber(value) {
        return new Intl.NumberFormat('ru-RU').format(Number(value || 0));
    }

    function formatDateTime(value) {
        if (!value) return '—';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return String(value);
        return date.toLocaleString('ru-RU');
    }

    function formatDate(value) {
        if (!value) return '';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return String(value);
        return date.toLocaleDateString('ru-RU');
    }

    function pluralizePoints(value) {
        const n = Math.abs(Number(value) || 0) % 100;
        const n1 = n % 10;
        if (n > 10 && n < 20) return 'точек';
        if (n1 > 1 && n1 < 5) return 'точки';
        if (n1 === 1) return 'точка';
        return 'точек';
    }

    function isoToday() {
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

    function applyPeriodPreset(presetKey, reload = false) {
        const today = isoToday();
        let from = today;
        let to = today;
        let label = 'Сегодня';
        switch (String(presetKey || 'month')) {
            case 'today':
                label = 'Сегодня';
                break;
            case 'week':
                from = shiftIsoDays(today, -6);
                label = 'Неделя';
                break;
            case 'quarter':
                from = shiftIsoDays(today, -89);
                label = 'Квартал';
                break;
            case 'year':
                from = shiftIsoDays(today, -364);
                label = 'Год';
                break;
            case 'month':
            default:
                from = shiftIsoDays(today, -29);
                label = 'Месяц';
                break;
        }
        refs.routeDateFrom.value = from;
        refs.routeDateTo.value = to;
        refs.routePeriodPresetBtnLabel.textContent = label;
        if (reload) loadRoutePoints(false);
    }

    function setStatus(message, kind) {
        if (!refs.routeSyncStatus) return;
        refs.routeSyncStatus.className = 'status-line';
        if (kind === 'error') refs.routeSyncStatus.classList.add('text-danger');
        else if (kind === 'success') refs.routeSyncStatus.classList.add('text-success');
        else if (kind === 'warning') refs.routeSyncStatus.classList.add('text-warning');
        refs.routeSyncStatus.textContent = message || '';
    }

    function buildUrl(path, params) {
        const url = new URL(path, window.location.origin);
        Object.entries(params || {}).forEach(([key, value]) => {
            if (value != null && value !== '') url.searchParams.set(key, value);
        });
        return url.toString();
    }

    async function fetchJson(url, options = {}) {
        const token = getToken();
        if (!token) {
            throw new Error('Token not found');
        }
        const memberSessionToken = getMemberSessionToken();
        const headers = Object.assign({}, options.headers || {}, { 'x-auth-token': token });
        if (memberSessionToken) headers['x-member-session-token'] = memberSessionToken;

        let requestUrl = url;
        if (typeof url === 'string' && !/[?&]token=/.test(url)) {
            requestUrl += (url.includes('?') ? '&' : '?') + `token=${encodeURIComponent(token)}`;
        }

        const response = await fetch(requestUrl, Object.assign({}, options, { headers }));
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success === false) {
            throw new Error(result.error || `Ошибка запроса (${response.status})`);
        }
        return result;
    }

    async function postJson(path, payload) {
        const token = getToken();
        if (!token) throw new Error('Token not found');
        const memberSessionToken = getMemberSessionToken();
        const body = Object.assign({}, payload || {}, { token });
        if (memberSessionToken) body.memberSessionToken = memberSessionToken;
        const response = await fetch(path, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-auth-token': token
            },
            body: JSON.stringify(body)
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success === false) {
            throw new Error(result.error || `Ошибка запроса (${response.status})`);
        }
        return result;
    }

    function plannerFilters(syncFromVendista) {
        return {
            ownerId: getOwnerId(),
            syncFromVendista: syncFromVendista ? 1 : 0,
            machineId: refs.routeMachineFilter.val(),
            search: refs.routeSearchInput.value.trim(),
            dateFrom: refs.routeDateFrom.value,
            dateTo: refs.routeDateTo.value,
            lowStockThreshold: refs.lowStockThresholdInput.value,
            cashMin: refs.cashMinInput.value,
            errorThreshold: refs.errorThresholdInput.value,
            hideServiced: refs.hideServicedToggle.checked ? 1 : 0,
            dimServiced: refs.dimServicedToggle.checked ? 1 : 0,
            includeIncassationAsService: refs.includeIncassationToggle.checked ? 1 : 0,
            onlyWithCash: refs.onlyCashToggle.checked ? 1 : 0,
            onlyLowStock: refs.onlyLowStockToggle.checked ? 1 : 0,
            onlyErrors: refs.onlyErrorsToggle.checked ? 1 : 0
        };
    }

    function pointDisplayLabel(point) {
        return `${point.machine_name || ''}${point.effective_address ? ` | ${point.effective_address}` : ''} (ID: ${point.machine_id})`;
    }

    function updateSummary(summary) {
        const cards = [
            ['Точки', formatNumber(summary.totalPoints || 0)],
            ['К обслуживанию', formatNumber(summary.pendingService || 0)],
            ['Обслужены за период', formatNumber(summary.selectedPeriodServiced || 0)],
            ['Без геокода', formatNumber(summary.missingGeocode || 0)],
            ['Наличные', `${formatMoney(summary.totalCashRub || 0)} ₽`],
            ['Дефицит', formatNumber(summary.lowStockPoints || 0)],
            ['Ошибки', formatNumber(summary.errorPoints || 0)],
            ['Видимых точек', formatNumber(summary.visiblePoints || 0)]
        ];
        refs.routeSummaryGrid.innerHTML = cards.map(([label, value]) => `
            <div class="route-summary-card">
                <span class="label">${escapeHtml(label)}</span>
                <span class="value">${escapeHtml(value)}</span>
            </div>
        `).join('');
    }

    function selectedPoints() {
        return state.selectedMachineIds
            .map(machineId => state.pointsByMachineId.get(Number(machineId)))
            .filter(Boolean);
    }

    function pointBadges(point) {
        const badges = [];
        if (point.serviced_in_period) badges.push('<span class="route-pill muted"><i class="bi bi-check2-circle"></i> обслужен</span>');
        else badges.push('<span class="route-pill success"><i class="bi bi-flag"></i> к выезду</span>');
        if ((point.cash_rub || 0) > 0) badges.push(`<span class="route-pill"><i class="bi bi-cash-coin"></i> ${formatMoney(point.cash_rub)} ₽</span>`);
        if (point.low_stock_slots > 0) badges.push(`<span class="route-pill warning"><i class="bi bi-box-seam"></i> дефицит: ${formatNumber(point.low_stock_slots)}</span>`);
        if (point.error_slots > 0) badges.push(`<span class="route-pill danger"><i class="bi bi-exclamation-octagon"></i> ошибки: ${formatNumber(point.error_slots)}</span>`);
        if (point.needs_geocode) badges.push('<span class="route-pill muted"><i class="bi bi-geo-alt"></i> нужен геокод</span>');
        return badges.join('');
    }

    function renderPointList() {
        if (!state.points.length) {
            refs.routePointList.innerHTML = '<div class="route-empty">Точки не найдены по текущим фильтрам.</div>';
            return;
        }
        refs.routePointList.innerHTML = state.points.map(point => {
            const selected = state.selectedMachineIds.includes(Number(point.machine_id));
            const dimClass = point.serviced_in_period && refs.dimServicedToggle.checked ? ' serviced-dim' : '';
            const actionLabel = selected ? 'Убрать' : 'В маршрут';
            const routeAddressBtn = isAdmin() ? `<button type="button" class="btn btn-outline-secondary btn-sm" data-action="route-address" data-machine-id="${point.machine_id}"><i class="bi bi-geo me-1"></i>Адрес</button>` : '';
            return `
                <div class="point-card${selected ? ' selected' : ''}${dimClass}" data-machine-id="${point.machine_id}">
                    <div class="point-title">${escapeHtml(point.machine_name || 'Автомат')}</div>
                    <div class="point-address">${escapeHtml(point.effective_address || 'Адрес не указан')}</div>
                    <div class="route-badges">${pointBadges(point)}</div>
                    <div class="point-meta">
                        <label class="form-check mb-2">
                            <input type="checkbox" class="form-check-input" data-action="toggle-checkbox" data-machine-id="${point.machine_id}" ${selected ? 'checked' : ''}>
                            <span class="form-check-label">Включить в маршрут</span>
                        </label>
                        Терминал: ${escapeHtml(point.terminal_id || '—')}<br>
                        Последнее обслуживание: ${escapeHtml(formatDateTime(point.last_service_at))}<br>
                        Последняя инкассация: ${escapeHtml(formatDateTime(point.last_incassation_at))}
                    </div>
                    <div class="point-actions">
                        <button type="button" class="btn btn-primary btn-sm" data-action="toggle" data-machine-id="${point.machine_id}">${actionLabel}</button>
                        <button type="button" class="btn btn-outline-primary btn-sm" data-action="focus" data-machine-id="${point.machine_id}">На карте</button>
                        ${routeAddressBtn}
                    </div>
                </div>
            `;
        }).join('');
    }

    function renderSelectionList() {
        const items = selectedPoints();
        const countText = formatNumber(items.length);
        refs.selectedRoutePointsCount.textContent = countText;
        if (refs.routeMobilePlanCount) refs.routeMobilePlanCount.textContent = countText;
        if (refs.routeMapSelectionSub) {
            refs.routeMapSelectionSub.textContent = `В маршруте: ${countText} ${pluralizePoints(items.length)}`;
        }
        if (!items.length) {
            refs.routeSelectionList.innerHTML = '<div class="route-empty">Маршрут ещё не собран. Выберите точки из списка или на карте.</div>';
            refs.routeDistanceValue.textContent = '—';
            refs.routeDurationValue.textContent = '—';
            return;
        }
        refs.routeSelectionList.innerHTML = items.map((point, index) => `
            <div class="route-selection-card${state.currentPlanId ? ' active' : ''}" data-machine-id="${point.machine_id}">
                <div class="title">${index + 1}. ${escapeHtml(point.machine_name || 'Автомат')}</div>
                <div class="meta">${escapeHtml(point.effective_address || '')}</div>
                <div class="route-selection-actions">
                    <button type="button" class="btn btn-outline-primary btn-sm" data-action="focus-selection" data-machine-id="${point.machine_id}">На карте</button>
                    <button type="button" class="btn btn-outline-secondary btn-sm" data-action="move-up" data-machine-id="${point.machine_id}" ${index === 0 ? 'disabled' : ''}>↑</button>
                    <button type="button" class="btn btn-outline-secondary btn-sm" data-action="move-down" data-machine-id="${point.machine_id}" ${index === items.length - 1 ? 'disabled' : ''}>↓</button>
                    <button type="button" class="btn btn-outline-danger btn-sm" data-action="remove-selection" data-machine-id="${point.machine_id}">Убрать</button>
                </div>
            </div>
        `).join('');
    }

    function renderPlansList() {
        if (!state.plans.length) {
            refs.savedRoutePlansList.innerHTML = '<div class="route-empty">Сохранённых маршрутов пока нет.</div>';
            return;
        }
        refs.savedRoutePlansList.innerHTML = state.plans.map(plan => `
            <div class="route-plan-card" data-plan-id="${plan.id}">
                <div class="title">${escapeHtml(plan.title || `Маршрут #${plan.id}`)}</div>
                <div class="meta">
                    Дата: ${escapeHtml(plan.route_date ? formatDate(plan.route_date) : 'не указана')}<br>
                    Точек: ${escapeHtml(formatNumber(plan.points_count || 0))}<br>
                    Обновлён: ${escapeHtml(formatDateTime(plan.updated_at))}
                </div>
                <div class="route-plan-actions">
                    <button type="button" class="btn btn-outline-primary btn-sm" data-action="load-plan" data-plan-id="${plan.id}">Открыть</button>
                    <button type="button" class="btn btn-outline-danger btn-sm" data-action="delete-plan" data-plan-id="${plan.id}">Удалить</button>
                </div>
            </div>
        `).join('');
    }

    function placemarkColor(point) {
        if (state.selectedMachineIds.includes(Number(point.machine_id))) return '#2563eb';
        if (point.error_slots > 0) return '#dc2626';
        if (point.low_stock_slots > 0 || (point.cash_rub || 0) >= 5000) return '#ea580c';
        if (point.serviced_in_period && refs.dimServicedToggle.checked) return '#94a3b8';
        return '#16a34a';
    }

    function selectClusterPoints(cluster) {
        if (!cluster || typeof cluster.getGeoObjects !== 'function') return;
        const machineIds = cluster.getGeoObjects()
            .map(obj => Number(obj.properties.get('machineId')))
            .filter(value => Number.isFinite(value));
        if (!machineIds.length) return;
        state.selectedMachineIds = Array.from(new Set([
            ...state.selectedMachineIds.map(Number),
            ...machineIds
        ]));
        try { cluster.options.set('preset', 'islands#blueClusterIcons'); } catch (_) {}
        refreshUi();
        setStatus(`Добавлено из кластера: ${formatNumber(machineIds.length)} точек.`, 'success');
    }

    function ensureMap() {
        if (state.mapReady) return Promise.resolve();
        return new Promise((resolve, reject) => {
            loadYandexMapsApi().then(() => {
                window.ymaps.ready(() => {
                try {
                    setMapPlaceholder('');
                    state.map = new ymaps.Map('routeMap', {
                        center: [45.0428, 41.9734],
                        zoom: 9,
                        controls: ['zoomControl', 'fullscreenControl']
                    });
                    state.clusterer = new ymaps.Clusterer({
                        preset: 'islands#invertedBlueClusterIcons',
                        groupByCoordinates: false,
                        clusterDisableClickZoom: true,
                        clusterOpenBalloonOnClick: false
                    });
                    state.clusterer.events.add('click', function (event) {
                        if (!refs.groupSelectToggle || !refs.groupSelectToggle.checked) return;
                        const target = event.get('target');
                        if (!target || typeof target.getGeoObjects !== 'function') return;
                        try { event.preventDefault(); } catch (_) {}
                        try { event.stopPropagation(); } catch (_) {}
                        selectClusterPoints(target);
                    });
                    state.map.geoObjects.add(state.clusterer);
                    state.mapReady = true;
                    window.requestAnimationFrame(() => {
                        fitMapViewport();
                        window.setTimeout(fitMapViewport, 180);
                    });
                    resolve();
                } catch (error) {
                    setMapPlaceholder(`Ошибка инициализации карты: ${error.message || error}`, 'error');
                    reject(error);
                }
            });
            }).catch((error) => {
                setMapPlaceholder(`Не удалось загрузить API Яндекс.Карт: ${error.message || error}`, 'error');
                reject(error);
            });
        });
    }

    function buildBalloonContent(point) {
        return `
            <div style="min-width:220px">
                <strong>${escapeHtml(point.machine_name || 'Автомат')}</strong><br>
                <span>${escapeHtml(point.effective_address || '')}</span><br>
                <small>Терминал: ${escapeHtml(point.terminal_id || '—')}</small><br>
                <small>Наличные: ${escapeHtml(formatMoney(point.cash_rub || 0))} ₽</small><br>
                <small>Дефицит: ${escapeHtml(formatNumber(point.low_stock_slots || 0))} • Ошибки: ${escapeHtml(formatNumber(point.error_slots || 0))}</small>
            </div>
        `;
    }

    function updateMapMarkers() {
        if (!state.mapReady || !state.clusterer) return;
        state.clusterer.removeAll();
        state.placemarks.clear();

        const objects = [];
        state.points.forEach(point => {
            if (!point.latitude || !point.longitude) return;
            const placemark = new ymaps.Placemark(
                [point.latitude, point.longitude],
                {
                    balloonContent: buildBalloonContent(point),
                    iconCaption: point.machine_name || ''
                },
                {
                    preset: 'islands#circleDotIcon',
                    iconColor: placemarkColor(point),
                    hideIconOnBalloonOpen: false
                }
            );
            placemark.events.add('click', () => {
                togglePointSelection(point.machine_id);
            });
            placemark.properties.set('machineId', Number(point.machine_id));
            state.placemarks.set(Number(point.machine_id), placemark);
            objects.push(placemark);
        });
        state.clusterer.add(objects);
    }

    function fitVisiblePoints() {
        if (!state.mapReady || !state.map) return;
        const coords = state.points
            .filter(point => point.latitude && point.longitude)
            .map(point => [point.latitude, point.longitude]);
        if (!coords.length) return;
        state.map.setBounds(ymaps.util.bounds.fromPoints(coords), { checkZoomRange: true, zoomMargin: 30 });
    }

    function focusPoint(machineId) {
        const numericMachineId = Number(machineId);
        const point = state.pointsByMachineId.get(numericMachineId);
        if (!point) return;
        if (point.latitude && point.longitude && state.mapReady) {
            state.map.setCenter([point.latitude, point.longitude], 15, { duration: 250 });
            const placemark = state.placemarks.get(numericMachineId);
            if (placemark) placemark.balloon.open();
        }
        const card = refs.routePointList.querySelector(`.point-card[data-machine-id="${numericMachineId}"]`);
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    function selectPointsInVisibleArea() {
        if (!state.mapReady || !state.map || typeof state.map.getBounds !== 'function') {
            setStatus('Карта ещё не готова.', 'warning');
            return;
        }
        const bounds = state.map.getBounds();
        if (!Array.isArray(bounds) || bounds.length < 2) {
            setStatus('Не удалось определить границы видимой области.', 'error');
            return;
        }
        const southWest = bounds[0] || [];
        const northEast = bounds[1] || [];
        const minLat = Math.min(Number(southWest[0]) || 0, Number(northEast[0]) || 0);
        const maxLat = Math.max(Number(southWest[0]) || 0, Number(northEast[0]) || 0);
        const minLon = Math.min(Number(southWest[1]) || 0, Number(northEast[1]) || 0);
        const maxLon = Math.max(Number(southWest[1]) || 0, Number(northEast[1]) || 0);
        const visibleMachineIds = state.points
            .filter(point => {
                const lat = Number(point.latitude);
                const lon = Number(point.longitude);
                if (!Number.isFinite(lat) || !Number.isFinite(lon) || !lat || !lon) return false;
                return lat >= minLat && lat <= maxLat && lon >= minLon && lon <= maxLon;
            })
            .map(point => Number(point.machine_id));

        if (!visibleMachineIds.length) {
            setStatus('В текущей области карты нет точек с координатами.', 'warning');
            return;
        }

        state.selectedMachineIds = Array.from(new Set([
            ...state.selectedMachineIds.map(Number),
            ...visibleMachineIds
        ]));
        refreshUi();
        setStatus(`Добавлено из области карты: ${formatNumber(visibleMachineIds.length)} точек.`, 'success');
    }

    function refreshUi() {
        renderPointList();
        renderSelectionList();
        updateMapMarkers();
    }

    function normalizeSelectedOrder() {
        state.selectedMachineIds = state.selectedMachineIds.filter(machineId => state.pointsByMachineId.has(Number(machineId)));
    }

    function togglePointSelection(machineId) {
        const numericMachineId = Number(machineId);
        const idx = state.selectedMachineIds.indexOf(numericMachineId);
        if (idx >= 0) state.selectedMachineIds.splice(idx, 1);
        else state.selectedMachineIds.push(numericMachineId);
        refreshUi();
    }

    function selectAllVisiblePoints() {
        state.selectedMachineIds = state.points.map(point => Number(point.machine_id));
        refreshUi();
        setStatus(`Выбрано точек: ${formatNumber(state.selectedMachineIds.length)}.`, 'success');
    }

    function clearAllVisiblePoints() {
        state.selectedMachineIds = [];
        refreshUi();
        setStatus('Выбор точек очищен.', 'success');
    }

    function moveSelected(machineId, direction) {
        const numericMachineId = Number(machineId);
        const idx = state.selectedMachineIds.indexOf(numericMachineId);
        if (idx < 0) return;
        const nextIdx = idx + direction;
        if (nextIdx < 0 || nextIdx >= state.selectedMachineIds.length) return;
        const clone = state.selectedMachineIds.slice();
        const [item] = clone.splice(idx, 1);
        clone.splice(nextIdx, 0, item);
        state.selectedMachineIds = clone;
        renderSelectionList();
    }

    async function geocodeAddress(address) {
        const normalizedAddress = String(address || '').trim();
        if (!normalizedAddress) throw new Error('Адрес не указан');
        if (!window.ymaps) throw new Error('Яндекс.Карта не готова');
        return new Promise((resolve, reject) => {
            ymaps.geocode(normalizedAddress, { results: 1 }).then(result => {
                const first = result.geoObjects.get(0);
                if (!first) {
                    reject(new Error('Адрес не найден'));
                    return;
                }
                const coordinates = first.geometry.getCoordinates();
                const resolvedAddress = first.getAddressLine ? first.getAddressLine() : first.properties.get('text');
                resolve({
                    latitude: coordinates[0],
                    longitude: coordinates[1],
                    geocodedAddress: resolvedAddress || normalizedAddress
                });
            }).catch(reject);
        });
    }

    async function ensurePointCoordinates(point) {
        if (point.latitude && point.longitude && !point.needs_geocode) return point;
        const machineId = Number(point.machine_id);
        if (state.geocodeInFlight.has(machineId)) return state.geocodeInFlight.get(machineId);
        const promise = (async () => {
            try {
                const result = await geocodeAddress(point.effective_address);
                await postJson('/api/route-planner/point/geocode', {
                    ownerId: getOwnerId(),
                    machineId,
                    latitude: result.latitude,
                    longitude: result.longitude,
                    geocodedAddress: result.geocodedAddress,
                    status: 'ok',
                    message: null
                });
                point.latitude = result.latitude;
                point.longitude = result.longitude;
                point.geocoded_address = result.geocodedAddress;
                point.geocode_status = 'ok';
                point.needs_geocode = false;
                state.pointsByMachineId.set(machineId, point);
                return point;
            } catch (error) {
                await postJson('/api/route-planner/point/geocode', {
                    ownerId: getOwnerId(),
                    machineId,
                    latitude: null,
                    longitude: null,
                    geocodedAddress: point.effective_address,
                    status: 'failed',
                    message: error.message
                }).catch(() => {});
                point.geocode_status = 'failed';
                point.geocode_message = error.message;
                point.needs_geocode = true;
                state.pointsByMachineId.set(machineId, point);
                throw error;
            } finally {
                state.geocodeInFlight.delete(machineId);
                refreshUi();
            }
        })();
        state.geocodeInFlight.set(machineId, promise);
        return promise;
    }

    async function geocodeMissingPoints() {
        if (!state.points.length) return;
        const queue = state.points.filter(point => point.needs_geocode);
        if (!queue.length) {
            setStatus('Все точки уже имеют координаты.', 'success');
            return;
        }
        setStatus(`Геокодирование: ${queue.length} точек.`, 'warning');
        let processed = 0;
        for (const point of queue) {
            try {
                await ensurePointCoordinates(point);
            } catch (_) {}
            processed += 1;
            setStatus(`Геокодирование: ${processed} из ${queue.length}`, 'warning');
        }
        setStatus('Геокодирование завершено.', 'success');
        fitVisiblePoints();
    }

    async function autoGeocodeVisiblePoints() {
        if (!state.points.length) return;
        const queue = state.points.filter(point => point.needs_geocode);
        if (!queue.length) return;
        if (queue.length > 40) {
            setStatus(`Точек без координат: ${formatNumber(queue.length)}. Для массовой загрузки используйте кнопку «Геокодировать отсутствующие».`, 'warning');
            return;
        }
        setStatus(`Подготовка карты: геокодирование ${formatNumber(queue.length)} точек...`, 'warning');
        for (const point of queue) {
            try {
                await ensurePointCoordinates(point);
            } catch (_) {}
        }
        updateMapMarkers();
        fitVisiblePoints();
        setStatus(`На карту загружено точек: ${formatNumber(state.points.filter(point => point.latitude && point.longitude).length)}.`, 'success');
    }

    function routeReferenceText() {
        const refsList = [];
        const startAddress = refs.routeStartAddressInput.value.trim();
        if (startAddress) refsList.push(startAddress);
        selectedPoints().forEach(point => refsList.push(point.effective_address));
        return refsList;
    }

    function isMobileDevice() {
        const ua = navigator.userAgent || '';
        return /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua);
    }

    function formatRouteCoord(value) {
        const num = Number(value);
        if (!Number.isFinite(num)) return '';
        return num.toFixed(6);
    }

    async function buildRouteCoordinateChain() {
        const chain = [];
        const startAddress = refs.routeStartAddressInput.value.trim();
        if (startAddress) {
            if (!state.startPointCoords || state.startPointCoords.address !== startAddress) {
                await ensureMap();
                const geocodedStart = await geocodeAddress(startAddress);
                state.startPointCoords = {
                    address: startAddress,
                    latitude: geocodedStart.latitude,
                    longitude: geocodedStart.longitude
                };
            }
            chain.push(`${formatRouteCoord(state.startPointCoords.latitude)},${formatRouteCoord(state.startPointCoords.longitude)}`);
        }

        const items = selectedPoints();
        for (const point of items) {
            const readyPoint = await ensurePointCoordinates(point);
            const lat = formatRouteCoord(readyPoint.latitude);
            const lon = formatRouteCoord(readyPoint.longitude);
            if (!lat || !lon) continue;
            chain.push(`${lat},${lon}`);
        }

        return chain.filter(Boolean);
    }

    async function buildYandexWebRouteUrl() {
        const chain = await buildRouteCoordinateChain().catch(() => []);
        if (!chain.length) return '';
        return `https://yandex.ru/maps?rtext=${chain.map(value => encodeURIComponent(value)).join('~')}&rtt=auto`;
    }

    async function copyTextToClipboard(text) {
        if (!text) return false;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (_) {}
        try {
            const input = document.createElement('textarea');
            input.value = text;
            input.setAttribute('readonly', 'readonly');
            input.style.position = 'fixed';
            input.style.left = '-9999px';
            document.body.appendChild(input);
            input.select();
            input.setSelectionRange(0, input.value.length);
            const success = document.execCommand('copy');
            document.body.removeChild(input);
            return !!success;
        } catch (_) {
            return false;
        }
    }

    function showRouteLinkModal(url) {
        if (!refs.routeLinkModalEl || !refs.routeLinkOutput) return;
        refs.routeLinkOutput.value = url || '';
        const modal = bootstrap.Modal.getOrCreateInstance(refs.routeLinkModalEl);
        modal.show();
        window.setTimeout(() => {
            try {
                refs.routeLinkOutput.focus();
                refs.routeLinkOutput.select();
                refs.routeLinkOutput.setSelectionRange(0, refs.routeLinkOutput.value.length);
            } catch (_) {}
        }, 120);
    }

    async function buildRoute() {
        const items = selectedPoints();
        if (!items.length) {
            setStatus('Сначала выберите точки для маршрута.', 'warning');
            return;
        }
        await ensureMap();
        const referencePoints = [];
        const startAddress = refs.routeStartAddressInput.value.trim();
        if (startAddress) {
            if (!state.startPointCoords || state.startPointCoords.address !== startAddress) {
                try {
                    const geocodedStart = await geocodeAddress(startAddress);
                    state.startPointCoords = {
                        address: startAddress,
                        latitude: geocodedStart.latitude,
                        longitude: geocodedStart.longitude
                    };
                } catch (error) {
                    setStatus(`Стартовый адрес не найден: ${error.message}`, 'error');
                    return;
                }
            }
            referencePoints.push([state.startPointCoords.latitude, state.startPointCoords.longitude]);
        }

        for (const point of items) {
            try {
                const readyPoint = await ensurePointCoordinates(point);
                referencePoints.push([readyPoint.latitude, readyPoint.longitude]);
            } catch (error) {
                setStatus(`Не удалось геокодировать точку ${point.machine_name}: ${error.message}`, 'error');
                return;
            }
        }

        if (state.multiRoute) {
            try { state.map.geoObjects.remove(state.multiRoute); } catch (_) {}
            state.multiRoute = null;
        }

        state.multiRoute = new ymaps.multiRouter.MultiRoute({
            referencePoints,
            params: { routingMode: 'auto' }
        }, {
            boundsAutoApply: true,
            wayPointVisible: true,
            viaPointVisible: false,
            routeActiveStrokeWidth: 5,
            routeActiveStrokeColor: '#2563eb'
        });
        state.map.geoObjects.add(state.multiRoute);
        state.multiRoute.model.events.add('requestsuccess', function () {
            const activeRoute = state.multiRoute.getActiveRoute();
            if (!activeRoute) return;
            const distance = activeRoute.properties.get('distance');
            const duration = activeRoute.properties.get('duration');
            refs.routeDistanceValue.textContent = distance?.text || '—';
            refs.routeDurationValue.textContent = duration?.text || '—';
            setStatus('Маршрут построен.', 'success');
        });
        state.multiRoute.model.events.add('requestfail', function () {
            refs.routeDistanceValue.textContent = '—';
            refs.routeDurationValue.textContent = '—';
            setStatus('Не удалось построить маршрут.', 'error');
        });
    }

    function distanceBetween(a, b) {
        const toRad = deg => deg * Math.PI / 180;
        const lat1 = toRad(a.latitude);
        const lon1 = toRad(a.longitude);
        const lat2 = toRad(b.latitude);
        const lon2 = toRad(b.longitude);
        const dLat = lat2 - lat1;
        const dLon = lon2 - lon1;
        const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
        return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
    }

    async function optimizeRouteOrder() {
        const points = selectedPoints();
        if (points.length < 3) {
            setStatus('Для оптимизации выберите минимум 3 точки.', 'warning');
            return;
        }
        for (const point of points) {
            try { await ensurePointCoordinates(point); } catch (_) {}
        }

        let currentPoint = null;
        const startAddress = refs.routeStartAddressInput.value.trim();
        if (startAddress) {
            try {
                const geocodedStart = await geocodeAddress(startAddress);
                currentPoint = { latitude: geocodedStart.latitude, longitude: geocodedStart.longitude };
            } catch (_) {}
        }

        const remaining = points.slice();
        const ordered = [];
        if (!currentPoint && remaining.length) {
            currentPoint = remaining.shift();
            ordered.push(Number(currentPoint.machine_id));
        }
        while (remaining.length) {
            let nearestIndex = 0;
            let nearestDistance = Number.POSITIVE_INFINITY;
            remaining.forEach((point, index) => {
                const dist = distanceBetween(currentPoint, point);
                if (dist < nearestDistance) {
                    nearestDistance = dist;
                    nearestIndex = index;
                }
            });
            const [nearest] = remaining.splice(nearestIndex, 1);
            ordered.push(Number(nearest.machine_id));
            currentPoint = nearest;
        }

        state.selectedMachineIds = ordered;
        renderSelectionList();
        setStatus('Порядок точек оптимизирован.', 'success');
    }

    async function loadRoutePoints(syncFromVendista) {
        try {
            const ownerId = getOwnerId();
            if (!ownerId) throw new Error('owner_id not found');
            setStatus(syncFromVendista ? 'Обновляем автоматы и точки маршрута...' : 'Загружаем точки маршрута...', 'warning');
            const result = await fetchJson(buildUrl('/api/route-planner/points', plannerFilters(syncFromVendista)));
            state.points = Array.isArray(result.points) ? result.points : [];
            state.pointsByMachineId = new Map(state.points.map(point => [Number(point.machine_id), point]));
            normalizeSelectedOrder();
            updateSummary(result.summary || {});
            renderPointList();
            renderSelectionList();

            const currentValue = refs.routeMachineFilter.val();
            refs.routeMachineFilter.empty();
            refs.routeMachineFilter.append(new Option(`Все автоматы (${state.points.length})`, ''));
            state.points.forEach(point => {
                refs.routeMachineFilter.append(new Option(pointDisplayLabel(point), point.machine_id));
            });
            refs.routeMachineFilter.val(currentValue || '').trigger('change.select2');

            await ensureMap();
            updateMapMarkers();
            fitVisiblePoints();

            if (state.points.some(point => point.needs_geocode)) {
                window.setTimeout(() => {
                    autoGeocodeVisiblePoints().catch((error) => {
                        setStatus(error.message || 'Не удалось подготовить точки на карте.', 'error');
                    });
                }, 120);
            }

            const syncInfo = result.syncInfo || {};
            setStatus(`Точек: ${formatNumber(result.summary?.visiblePoints || 0)}. Добавлено ${formatNumber(syncInfo.addedCount || 0)}, обновлено ${formatNumber(syncInfo.updatedCount || 0)}.`, 'success');
        } catch (error) {
            setStatus(error.message || 'Ошибка загрузки точек маршрута', 'error');
            refs.routePointList.innerHTML = `<div class="route-empty text-danger">${escapeHtml(error.message || 'Ошибка загрузки точек маршрута')}</div>`;
        }
    }

    async function loadPlans() {
        try {
            const ownerId = getOwnerId();
            if (!ownerId) throw new Error('owner_id not found');
            const result = await fetchJson(buildUrl('/api/route-planner/plans', { ownerId }));
            state.plans = Array.isArray(result.plans) ? result.plans : [];
            renderPlansList();
        } catch (error) {
            refs.savedRoutePlansList.innerHTML = `<div class="route-empty text-danger">${escapeHtml(error.message || 'Ошибка загрузки маршрутов')}</div>`;
        }
    }

    async function loadPlan(planId) {
        try {
            const result = await fetchJson(buildUrl(`/api/route-planner/plans/${planId}`, { ownerId: getOwnerId() }));
            state.currentPlanId = Number(result.plan?.id) || null;
            refs.routePlanTitleInput.value = result.plan?.title || '';
            refs.routePlanDateInput.value = result.plan?.route_date ? String(result.plan.route_date).slice(0, 10) : '';
            refs.routeStartAddressInput.value = result.plan?.start_address || '';
            refs.routePlanNotesInput.value = result.plan?.notes || '';
            state.selectedMachineIds = (result.points || []).map(point => Number(point.machine_id)).filter(value => !Number.isNaN(value));
            renderSelectionList();
            refreshUi();
            setStatus('Маршрут загружен.', 'success');
        } catch (error) {
            setStatus(error.message || 'Не удалось загрузить маршрут', 'error');
        }
    }

    async function savePlan() {
        const items = selectedPoints();
        if (!items.length) {
            setStatus('Выберите точки для сохранения маршрута.', 'warning');
            return;
        }
        try {
            const result = await postJson('/api/route-planner/plans/save', {
                ownerId: getOwnerId(),
                userId: getUserId(),
                planId: state.currentPlanId,
                title: refs.routePlanTitleInput.value.trim(),
                routeDate: refs.routePlanDateInput.value,
                startAddress: refs.routeStartAddressInput.value.trim(),
                startLatitude: state.startPointCoords?.latitude || null,
                startLongitude: state.startPointCoords?.longitude || null,
                notes: refs.routePlanNotesInput.value.trim(),
                routeMode: 'auto',
                points: items.map(point => ({
                    machine_id: point.machine_id,
                    terminal_id: point.terminal_id,
                    machine_name: point.machine_name,
                    route_address: point.effective_address,
                    latitude: point.latitude,
                    longitude: point.longitude
                }))
            });
            state.currentPlanId = Number(result.plan?.id) || null;
            await loadPlans();
            setStatus('Маршрут сохранён.', 'success');
        } catch (error) {
            setStatus(error.message || 'Не удалось сохранить маршрут', 'error');
        }
    }

    async function deletePlan(planId) {
        if (!window.confirm('Удалить сохранённый маршрут?')) return;
        try {
            await postJson('/api/route-planner/plans/delete', {
                ownerId: getOwnerId(),
                planId
            });
            if (state.currentPlanId === Number(planId)) {
                state.currentPlanId = null;
            }
            await loadPlans();
            setStatus('Маршрут удалён.', 'success');
        } catch (error) {
            setStatus(error.message || 'Не удалось удалить маршрут', 'error');
        }
    }

    async function openInYandex() {
        const webUrl = await buildYandexWebRouteUrl();
        if (!webUrl) {
            setStatus('Нет точек для открытия в Яндекс.Картах.', 'warning');
            return;
        }
        if (!isMobileDevice()) {
            window.open(webUrl, '_blank', 'noopener');
            return;
        }
        try {
            const link = document.createElement('a');
            link.href = webUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            link.remove();
        } catch (_) {}
    }

    async function copyRouteLink() {
        const webUrl = await buildYandexWebRouteUrl();
        if (!webUrl) {
            setStatus('Нет точек для копирования ссылки маршрута.', 'warning');
            return;
        }
        const success = await copyTextToClipboard(webUrl);
        if (success) {
            setStatus('Ссылка маршрута скопирована.', 'success');
            return;
        }
        showRouteLinkModal(webUrl);
        setStatus('Открыто окно со ссылкой маршрута для ручного копирования.', 'warning');
    }

    async function shareRouteLink() {
        const webUrl = await buildYandexWebRouteUrl();
        if (!webUrl) {
            setStatus('Нет точек для отправки ссылки маршрута.', 'warning');
            return;
        }
        try {
            if (navigator.share) {
                await navigator.share({
                    title: 'Маршрут Vendroom',
                    text: 'Маршрут для открытия в Яндекс.Картах',
                    url: webUrl
                });
                setStatus('Ссылка маршрута отправлена.', 'success');
                return;
            }
        } catch (error) {
            if (error && error.name === 'AbortError') return;
        }
        showRouteLinkModal(webUrl);
        setStatus('Открыто окно со ссылкой маршрута для отправки вручную.', 'warning');
    }

    async function saveRouteAddressOverride() {
        if (!state.editingPoint) return;
        try {
            await postJson('/api/route-planner/point/address', {
                ownerId: getOwnerId(),
                userId: getUserId(),
                machineId: state.editingPoint.machine_id,
                routeAddress: refs.routeAddressInput.value.trim()
            });
            bootstrap.Modal.getOrCreateInstance(refs.routeAddressModalEl).hide();
            setStatus('Маршрутный адрес сохранён.', 'success');
            await loadRoutePoints(false);
        } catch (error) {
            setStatus(error.message || 'Не удалось сохранить адрес', 'error');
        }
    }

    refs.routePointList.addEventListener('click', function (event) {
        const actionBtn = event.target.closest('[data-action]');
        if (!actionBtn) return;
        const machineId = Number(actionBtn.getAttribute('data-machine-id'));
        const action = actionBtn.getAttribute('data-action');
        if (action === 'toggle' || action === 'toggle-checkbox') togglePointSelection(machineId);
        else if (action === 'focus') focusPoint(machineId);
        else if (action === 'route-address' && isAdmin()) {
            const point = state.pointsByMachineId.get(machineId);
            if (!point) return;
            state.editingPoint = point;
            refs.routeAddressModalMeta.textContent = pointDisplayLabel(point);
            refs.routeAddressInput.value = point.route_address || '';
            bootstrap.Modal.getOrCreateInstance(refs.routeAddressModalEl).show();
        }
    });

    refs.routeSelectionList.addEventListener('click', function (event) {
        const actionBtn = event.target.closest('[data-action]');
        if (!actionBtn) return;
        const machineId = Number(actionBtn.getAttribute('data-machine-id'));
        const action = actionBtn.getAttribute('data-action');
        if (action === 'focus-selection') focusPoint(machineId);
        else if (action === 'move-up') moveSelected(machineId, -1);
        else if (action === 'move-down') moveSelected(machineId, 1);
        else if (action === 'remove-selection') togglePointSelection(machineId);
    });

    refs.savedRoutePlansList.addEventListener('click', function (event) {
        const actionBtn = event.target.closest('[data-action]');
        if (!actionBtn) return;
        const planId = Number(actionBtn.getAttribute('data-plan-id'));
        const action = actionBtn.getAttribute('data-action');
        if (action === 'load-plan') loadPlan(planId);
        else if (action === 'delete-plan') deletePlan(planId);
    });

    refs.applyRouteFiltersBtn.addEventListener('click', () => loadRoutePoints(false));
    refs.refreshRoutePointsBtn.addEventListener('click', () => loadRoutePoints(true));
    refs.geocodeMissingBtn.addEventListener('click', geocodeMissingPoints);
    refs.selectAllPointsBtn.addEventListener('click', selectAllVisiblePoints);
    refs.clearAllPointsBtn.addEventListener('click', clearAllVisiblePoints);
    refs.fitPointsBtn.addEventListener('click', fitVisiblePoints);
    refs.selectVisibleAreaBtn.addEventListener('click', selectPointsInVisibleArea);
    refs.clearSelectionBtn.addEventListener('click', function () {
        state.selectedMachineIds = [];
        refreshUi();
        refs.routeDistanceValue.textContent = '—';
        refs.routeDurationValue.textContent = '—';
        if (state.multiRoute && state.map) {
            try { state.map.geoObjects.remove(state.multiRoute); } catch (_) {}
            state.multiRoute = null;
        }
    });
    refs.buildRouteBtn.addEventListener('click', buildRoute);
    refs.optimizeRouteBtn.addEventListener('click', optimizeRouteOrder);
    refs.saveRoutePlanBtn.addEventListener('click', savePlan);
    refs.openRouteInYandexBtn.addEventListener('click', openInYandex);
    if (refs.copyRouteLinkBtn) refs.copyRouteLinkBtn.addEventListener('click', copyRouteLink);
    if (refs.shareRouteLinkBtn) refs.shareRouteLinkBtn.addEventListener('click', shareRouteLink);
    if (refs.routeLinkModalCopyBtn) {
        refs.routeLinkModalCopyBtn.addEventListener('click', async function () {
            const success = await copyTextToClipboard(refs.routeLinkOutput?.value || '');
            setStatus(success ? 'Ссылка маршрута скопирована.' : 'Не удалось скопировать ссылку из окна.', success ? 'success' : 'error');
        });
    }
    refs.refreshRoutePlansBtn.addEventListener('click', loadPlans);
    refs.saveRouteAddressBtn.addEventListener('click', saveRouteAddressOverride);
    refs.routeSearchInput.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
            event.preventDefault();
            loadRoutePoints(false);
        }
    });

    refs.routePeriodPresetMenu.addEventListener('click', function (event) {
        const btn = event.target.closest('[data-period]');
        if (!btn) return;
        applyPeriodPreset(btn.getAttribute('data-period'), true);
    });
    if (refs.routeMobileFiltersBtn) refs.routeMobileFiltersBtn.addEventListener('click', () => activateMobileSection('filters'));
    if (refs.routeMobileMapBtn) refs.routeMobileMapBtn.addEventListener('click', () => activateMobileSection('map'));
    if (refs.routeMobilePlanBtn) refs.routeMobilePlanBtn.addEventListener('click', () => activateMobileSection('plan'));

    window.addEventListener('load', function () {
        window.setTimeout(fitMapViewport, 220);
    });
    window.addEventListener('resize', function () {
        activateMobileSection(state.activeMobileSection || 'filters');
        fitMapViewport();
    });

    async function init() {
        const token = getToken();
        if (!token) {
            setStatus('Сессия не найдена. Выполните вход заново.', 'error');
            setMapPlaceholder('Для загрузки карты требуется активная авторизация.', 'error');
            refs.routePointList.innerHTML = '<div class="route-empty text-danger">Требуется авторизация.</div>';
            return;
        }

        refs.routePlanDateInput.value = isoToday();
        refs.routePlanTitleInput.value = `Маршрут ${new Date().toLocaleDateString('ru-RU')}`;
        applyPeriodPreset('month', false);
        activateMobileSection('filters');

        refs.routeMachineFilter.select2({
            width: '100%',
            placeholder: 'Все автоматы',
            allowClear: true,
            theme: 'bootstrap-5'
        });

        try {
            await ensureMap();
        } catch (error) {
            setStatus(`Карта не загрузилась: ${error.message}`, 'error');
        }

        await loadRoutePoints(true);
        await loadPlans();
    }

    init();
});
