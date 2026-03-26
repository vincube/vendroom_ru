
// Find machine by sel.id / sel.terminal_id / parsed label
function findMachineBySelection(sel, list){
  if(!sel || !Array.isArray(list)) return null;
  try{
    var id = sel.id!=null ? String(sel.id) : null;
    var tid = sel.terminal_id!=null ? String(sel.terminal_id) : null;
    if(id){ var f=list.find(m=> String(m.id)===String(id)); if(f) return f; }
    if(tid){ var g=list.find(m=> String(m.terminal_id)===String(tid)); if(g) return g; }
    if(sel.text){ try{ var m = (sel.text.match(/ID\s*:\s*(\d+)/i)||[])[1]; var t=(sel.text.match(/TID\s*:\s*(\w+)/i)||[])[1]; return list.find(x=> (m && String(x.id)===String(m)) || (t && String(x.terminal_id)===String(t)) )||null; }catch(e){} }
  }catch(e){}
  return null;
}

// SelectedMachine session persistence (clear only on dashboard reload or from index)
(function(){
  function pageId(){ try{ var id=(document.body&&document.body.getAttribute('data-page'))||''; if(id) return id.toLowerCase(); var p=(location.pathname||'').split('/').pop().toLowerCase(); return (p&&p.replace('.html',''))||'index'; }catch(_){ return 'index'; } }
  function smClear(){ try{ sessionStorage.removeItem('selectedMachine'); }catch(_){ } try{ localStorage.removeItem('selectedMachine'); }catch(_){ } }
  function smMaybeClearOnEntry(){
    try{
      if (pageId()!=='dashboard') return;
      var nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || null;
      var isReload = nav ? (nav.type==='reload') : (performance.navigation && performance.navigation.type===1);
      var ref = document.referrer || ''; var refPath=''; try{ refPath = new URL(ref, location.href).pathname || ''; }catch(_){}
      var cameFromIndex = /(^|\/)index(\.html)?$/i.test(refPath);
      if (isReload || cameFromIndex){ smClear(); }
    }catch(_){}
  }
  if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', smMaybeClearOnEntry);
} else {
  smMaybeClearOnEntry();
}
window.__sm = {
    get: function(){ try{ var t=sessionStorage.getItem('selectedMachine'); return t?JSON.parse(t):null; }catch(_){ return null; } },
    set: function(obj){ try{ sessionStorage.setItem('selectedMachine', JSON.stringify(obj)); }catch(_){ } try{ localStorage.removeItem('selectedMachine'); }catch(_){ } },
    clear: smClear
  };
})();


document.addEventListener('DOMContentLoaded', () => {
  // Keep track of what is currently rendered in "Управление всеми товарами"
  let __allProductsRendered = [];
  (function(){
    var saved = localStorage.getItem('compactTables') === '1';
    document.body.classList.toggle('compact-tables', saved);
    var sw = document.getElementById('compactTablesSwitch_cr');
    if (sw) {
      sw.checked = saved;
      sw.addEventListener('change', function(e){
        var v = e.target.checked;
        document.body.classList.toggle('compact-tables', v);
        localStorage.setItem('compactTables', v ? '1' : '0');
      });
    }
  })();

    const globalStatusMessage = document.getElementById('globalStatusMessage');
    const mainDisplayArea = document.getElementById('mainDisplayArea');
    const machineSelectDropdownInput = document.getElementById('machineSelectDropdownInput');
    const machineSelectDropdownBtn = document.getElementById('machineSelectDropdownBtn');
    const machineSelectClearBtn = document.getElementById('machineSelectClearBtn');
    const machineSelectDropdownMenu = document.getElementById('machineSelectDropdownMenu');
    const viewSelectedMachineBtn = document.getElementById('viewSelectedMachineBtn');
    const editSelectedMachineBtn = document.getElementById('editSelectedMachineBtn');
    const createNewMachineBtn = document.getElementById('createNewMachineBtn');
    const deleteSelectedMachineBtn = document.getElementById('deleteSelectedMachineBtn');
    
    const addNewProductModal = document.getElementById('addNewProductModal');
    // Unified inventory actions state
    let __localInventoryMapByName = new Map();
    let __localInventoryMapById = new Map();
    let __localInventoryMapBySlot = new Map();
    let __activeProductIdForInv = null;
    let __currentInvPopAnchor = null;
  function __closeInvModals(){ try{ document.querySelectorAll('.closeInvModalBtn').forEach(btn=>btn.onclick = () => { document.getElementById('replenishModal').style.display='none'; document.getElementById('adjustModal').style.display='none'; }); }catch(_){ } }
  __closeInvModals();
  function __setupReplenishInline(){
    try{
      var modal = document.getElementById('replenishModal'); if (!modal) return;
      var body = modal.querySelector('.modal-body'); var foot = modal.querySelector('.modal-footer'); if (!foot) return;
      if (!foot.classList.contains('inv-inline')) foot.classList.add('inv-inline');
      if (body){ try{ body.style.display='none'; }catch(_){ } }
      var input = document.getElementById('replenishQuantity');
      if (input){ input.classList.add('inv-input-narrow'); input.setAttribute('inputmode','numeric'); if (!input.getAttribute('placeholder')) input.setAttribute('placeholder','0'); if (input.parentElement===body){ foot.insertBefore(input, foot.firstChild); } }
      var lab = body && body.querySelector('label[for="replenishQuantity"]'); if (lab) lab.style.display='none';
      // Compact buttons
      foot.querySelectorAll('button').forEach(function(b){ b.classList.add('btn-sm'); });
    }catch(_){ }
  }
    async function __loadLocalInventoryForMachine(machineId){
      try{
        const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
        const token = localStorage.getItem('token');
        const r = await fetch(`/api/inventory/view/${machineId}?ownerId=${ownerId}&token=${encodeURIComponent(token||'')}`);
        const data = await r.json();
        const localInventory = data && data.localInventory || [];
        __localInventoryMapByName = new Map(localInventory.map(it => [String(it.product_name||'').toLowerCase(), it]));
        __localInventoryMapById = new Map(localInventory.map(it => [Number(it.product_id)||0, it]));
        __localInventoryMapBySlot = new Map(localInventory.map(it => [Number(it.slot)||0, it]));
      }catch(e){ __localInventoryMapByName = new Map(); __localInventoryMapById = new Map(); __localInventoryMapBySlot = new Map(); }
    }
    const newProductNameModalInput = document.getElementById('newProductNameModal');
    const saveNewProductModalBtn = document.getElementById('saveNewProductModalBtn');
    
    const selectExistingProductModal = document.getElementById('selectExistingProductModal');
    const existingProductSearchInput = document.getElementById('existingProductSearchInput');
    const existingProductListContainer = document.getElementById('existingProductListContainer');

    const editProductNameModal = document.getElementById('editProductNameModal');
    const editingProductIdModalInput = document.getElementById('editingProductIdModal');
    const editProductNameModalInput = document.getElementById('editProductNameModalInput');
    const saveEditedProductNameBtn = document.getElementById('saveEditedProductNameBtn');

    // State holder for returning from Manage Products back to create/edit form
    let __creationFormState = null;

    if (machineSelectClearBtn) {
        machineSelectClearBtn.addEventListener('click', () => {
            const wasOpen = machineSelectDropdownMenu && machineSelectDropdownMenu.style.display === 'block';
            clearMachineSelection({ skipDropdownHide: true, resetMessage: true });
            populateMachineSelectDropdown();
            if (wasOpen) {
                machineSelectDropdownMenu.style.display = 'block';
            }
            machineSelectDropdownInput.focus();
        });
    }

    
let __formDataLoading = false;

let allMachinesForDropdown = []; 
    let allProductsCache = null; 
    let allProductsCacheOwnerId = null;
    let allProductsIndexById = new Map();
    let localProductsCache = null; // For Warehouse (Stock-In/Write-Off) operations: local products with valid DB IDs
    let warehouseStockCache = new Map();
    let warehouseStockOwnerId = null;
    let localProductsCacheOwnerId = null;
    let localProductsIndexById = new Map();
    let localProductsIndexByVendistaId = new Map();
    let allTerminalsCache = []; 
    let allMachineModelsCache = []; 
    let allTidsCacheMasterList = []; 
    let availableTidsList = [];      
    let currentSelectedMachineFullData = null; 
    let isIngredientsEditMode = false; 
    let currentFormMode = 'view'; 
    let createdMachineIdForIngredients = null; 
    let isProductTableModified = false; // New flag to track changes in product table
    let machineDetailsRequestSeq = 0;
    let machineDetailsLoadingForId = null;
    let formRenderSeq = 0;
    function updateMachineSelectionUI(){
        if (!machineSelectClearBtn) return;
        const hasSelection = Boolean(machineSelectDropdownInput.dataset.selectedMachineId);
        if (hasSelection){
            machineSelectClearBtn.classList.add('visible');
            machineSelectClearBtn.disabled = false;
        } else {
            machineSelectClearBtn.classList.remove('visible');
            machineSelectClearBtn.disabled = true;
        }
    }
    function clearMachineSelection(options = {}){
        const { keepValue = false, skipDropdownHide = false, resetMessage = false } = options;
        if (!keepValue){
            machineSelectDropdownInput.value = '';
        }
        machineDetailsRequestSeq += 1;
        delete machineSelectDropdownInput.dataset.selectedMachineId;
        try{ localStorage.removeItem('selectedMachine'); }catch(_){}
        currentSelectedMachineFullData = null;
        currentFormMode = 'view';
        machineDetailsLoadingForId = null;
        editSelectedMachineBtn.style.display = 'none';
        deleteSelectedMachineBtn.style.display = 'none';
            viewSelectedMachineBtn.textContent = 'Поступление/Расходы';
        if (resetMessage && mainDisplayArea){
            mainDisplayArea.innerHTML = '<p>Выберите автомат для просмотра или нажмите "Создать".</p>';
        }
        if (!skipDropdownHide){
            hideDropdown(machineSelectDropdownMenu, machineSelectDropdownBtn);
        }
        updateMachineSelectionUI();
    }

    function hasCurrentMachineDetailsForSelectedMachine() {
        const selectedId = String(machineSelectDropdownInput?.dataset?.selectedMachineId || '');
        const currentId = String(currentSelectedMachineFullData?.machine?.id || '');
        return Boolean(selectedId && currentId && selectedId === currentId);
    }

    function invalidatePendingFormLoads() {
        formRenderSeq += 1;
        __formDataLoading = false;
    }

    function isActiveFormRender(renderSeq) {
        const formEl = document.getElementById('genericMachineForm');
        return Boolean(
            formEl &&
            renderSeq === formRenderSeq &&
            (currentFormMode === 'edit' || currentFormMode === 'create' || currentFormMode === 'cloneAndCreate')
        );
    }

    function resetSelectedMachineDetailsState() {
        invalidatePendingFormLoads();
        currentSelectedMachineFullData = null;
        machineDetailsLoadingForId = null;
        editSelectedMachineBtn.style.display = 'none';
        deleteSelectedMachineBtn.style.display = machineSelectDropdownInput.dataset.selectedMachineId ? 'inline-block' : 'none';
        if (currentFormMode === 'editMachine' || currentFormMode === 'viewMachine') {
            mainDisplayArea.innerHTML = '<p>Загрузка данных автомата...</p>';
        }
    }

    function rebuildAllProductsIndex(list) {
        allProductsIndexById = new Map();
        (Array.isArray(list) ? list : []).forEach(item => {
            const vendistaId = Number(item?.id);
            if (Number.isFinite(vendistaId)) {
                allProductsIndexById.set(vendistaId, item);
            }
        });
    }

    function rebuildLocalProductsIndex(list) {
        localProductsIndexById = new Map();
        localProductsIndexByVendistaId = new Map();
        (Array.isArray(list) ? list : []).forEach(item => {
            const localId = Number(item?.id);
            if (Number.isFinite(localId)) {
                localProductsIndexById.set(localId, item);
            }
            const vendistaId = Number(item?.vendista_item_id);
            if (Number.isFinite(vendistaId)) {
                localProductsIndexByVendistaId.set(vendistaId, item);
            }
        });
    }

    function normalizeMachineForCreation(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const out = Object.assign({}, raw);
        const machineId = out.id != null ? out.id : (out.machine_id != null ? out.machine_id : '');
        const machineName = String(out.name || out.machine_name || '').trim();
        const machineAddress = String(out.address || '').trim();
        const terminalId = out.terminal_id != null
            ? out.terminal_id
            : (out.tid != null ? out.tid : (machineName || ''));
        let text = String(out.text || '').trim();
        if (!text) {
            text = [machineName, machineAddress].filter(Boolean).join(' | ');
            if (!text && terminalId) text = String(terminalId);
            if (machineId !== '' && !/\(ID:\s*.+\)$/i.test(text)) {
                text = `${text}${text ? ' ' : ''}(ID: ${machineId})`;
            }
        }
        return {
            id: machineId,
            text: text,
            name: text,
            address: machineAddress,
            product_matrix_id: out.product_matrix_id || '',
            terminal_id: terminalId
        };
    }

    function formatMachineSelectionLabel(machineLike) {
        if (!machineLike || typeof machineLike !== 'object') return '';
        const machineId = machineLike.id != null ? machineLike.id : (machineLike.machine_id != null ? machineLike.machine_id : '');
        const machineName = String(machineLike.name || machineLike.machine_name || '').trim();
        const machineAddress = String(machineLike.address || machineLike.machine_address || '').trim();
        const main = machineName || machineAddress || '';
        const withAddress = machineName && machineAddress ? `${machineName} | ${machineAddress}` : main;
        if (machineId !== '' && !/\(ID:\s*.+\)$/i.test(withAddress)) {
            return `${withAddress}${withAddress ? ' ' : ''}(ID: ${machineId})`;
        }
        return withAddress;
    }

    function formatMachineViewHeading(machineLike, prefix) {
        if (!machineLike || typeof machineLike !== 'object') return prefix || '';
        const machineName = String(machineLike.name || machineLike.machine_name || '').trim();
        const machineAddress = String(machineLike.address || machineLike.machine_address || '').trim();
        const main = machineName || machineAddress || 'N/A';
        const suffix = machineAddress ? ` (${machineAddress})` : '';
        return `${prefix || ''}${main}${suffix}`;
    }

    function normalizeMachineListForCreation(raw) {
        const arr = Array.isArray(raw)
            ? raw
            : (raw && (raw.items || raw.results || raw.data || raw.Items)) || [];
        return arr.map(normalizeMachineForCreation).filter(Boolean);
    }

    function filterProductsByQuery(source, query, { searchFields = ['name'], idFields = [] } = {}) {
        const list = Array.isArray(source) ? source : [];
        const trimmed = String(query ?? '').trim();
        if (!trimmed) return list.slice();
        const lowered = trimmed.toLowerCase();
        const numeric = Number(trimmed);
        return list.filter(item => {
            const textMatch = searchFields.some(field => {
                const value = item?.[field];
                return value && String(value).toLowerCase().includes(lowered);
            });
            const idMatch = idFields.some(field => {
                const raw = item?.[field];
                if (raw === null || raw === undefined) return false;
                return String(raw).includes(trimmed);
            });
            const exactNumericMatch = Number.isFinite(numeric) && idFields.some(field => Number(item?.[field]) === numeric);
            return textMatch || idMatch || exactNumericMatch;
        });
    }

    function formatVendistaProductLabel(product) {
        if (!product) return 'Без названия';
        const name = product.name || 'Без названия';
        const vendistaId = product.id ?? product.vendista_item_id;
        return `${name}${vendistaId !== undefined ? ` · Vendista #${vendistaId}` : ''}`;
    }

    function formatLocalProductLabel(product) {
        if (!product) return 'Без названия';
        const name = product.name || 'Без названия';
        const vendistaId = Number(product.vendista_item_id);
        const localId = Number(product.id);
        const idPart = Number.isFinite(vendistaId) ? vendistaId : (Number.isFinite(localId) ? localId : null);
        return idPart != null ? `${name} | ${idPart}` : name;
    }

    async function loadWarehouseStockSummary(force = false) {
        const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
        if (!ownerId) {
            warehouseStockCache = new Map();
            warehouseStockOwnerId = null;
            return;
        }
        if (!force && warehouseStockOwnerId === ownerId && warehouseStockCache.size > 0) {
            return;
        }
        try {
            const res = await apiCall('warehouse/summary', { ownerId });
            if (res && res.success && Array.isArray(res.items)) {
                warehouseStockCache = new Map(
                    res.items.map(item => [parseInt(item.product_id, 10), Number(item.on_hand_quantity) || 0])
                );
                warehouseStockOwnerId = ownerId;
            } else {
                warehouseStockCache = new Map();
            }
        } catch (error) {
            console.warn('Не удалось загрузить остатки склада:', error.message || error);
            warehouseStockCache = new Map();
        }
    }

    function getWarehouseStockForProduct(productId) {
        const pid = Number(productId);
        if (!Number.isFinite(pid)) return null;
        return warehouseStockCache.get(pid) ?? null;
    }

    function refreshWarehouseStockDisplayForRow(row) {
        if (!row) return;
        const cell = row.querySelector('.stock-qty-cell');
        if (!cell) return;
        const productId = Number(row.dataset.productId);
        if (Number.isFinite(productId)) {
            const qty = getWarehouseStockForProduct(productId);
            cell.textContent = qty != null ? qty : '—';
        } else {
            cell.textContent = '—';
        }
    }

    function refreshAllWarehouseStockDisplays() {
        document.querySelectorAll('#stockInTable tbody tr.stock-in-row').forEach(refreshWarehouseStockDisplayForRow);
        document.querySelectorAll('#writeOffTable tbody tr.write-off-row').forEach(refreshWarehouseStockDisplayForRow);
    }

    function hideGlobalStatus() { if (globalStatusMessage.timeoutId) clearTimeout(globalStatusMessage.timeoutId); globalStatusMessage.classList.add('hidden'); }
    function getRequiredOwnerIdForTerminalRequests() {
        const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
        if (!Number.isFinite(ownerId)) {
            throw new Error('Owner ID не найден. Войдите заново.');
        }
        return ownerId;
    }
    // Ensure form dropdown caches (terminals, TIDs, models) are loaded — improves mobile reliability
    let __formCachesLoadingPromise = null;
    async function ensureFormCachesLoaded(){
        const haveTerminals = Array.isArray(allTerminalsCache) && allTerminalsCache.length>0;
        const haveTids = Array.isArray(allTidsCacheMasterList) && allTidsCacheMasterList.length>0;
        const haveModels = Array.isArray(allMachineModelsCache) && allMachineModelsCache.length>0;
        if (haveTerminals && haveTids && haveModels) return;
        if (__formCachesLoadingPromise) { try{ await __formCachesLoadingPromise; } catch(_){} return; }
        const token = localStorage.getItem('token');
        if (!token) return;
        const ownerId = getRequiredOwnerIdForTerminalRequests();
        __formCachesLoadingPromise = (async () => {
            try{
                const [terminalsResult, modelsResult, allTidsResult] = await Promise.all([
                    apiCall('getTerminals', { ItemsOnPage: 2000, OwnerId: ownerId }),
                    apiCall('getMachineModels', { ItemsOnPage: 1000 }),
                    apiCall('getAvailableTIDs', {
                        ItemsOnPage: 2000,
                        OwnerId: ownerId,
                        NotUsedAsPrimary: true,
                        NotUsedAsReserve: true
                    })
                ]);
                if (terminalsResult && terminalsResult.success && Array.isArray(terminalsResult.items)) allTerminalsCache = terminalsResult.items;
                if (allTidsResult && allTidsResult.success && Array.isArray(allTidsResult.items)) {
                    allTidsCacheMasterList = allTidsResult.items;
                    availableTidsList = allTidsCacheMasterList.filter(t => t.terminal_ids.length === 0 && t.terminal_ids_reserve.length === 0);
                }
                if (modelsResult && modelsResult.success && Array.isArray(modelsResult.items)) allMachineModelsCache = modelsResult.items;
            } finally { __formCachesLoadingPromise = null; }
        })();
        try{ await __formCachesLoadingPromise; }catch(_){ }
    }


    // New function to mark product table as modified
    function markProductTableModified() {
        if (!isProductTableModified) {
            isProductTableModified = true;
            console.log("Табличная часть изменена.");
            showStatus("Табличная часть изменена. Не забудьте сохранить изменения.", "info", 5000);
        }
    }

    async function syncInventoryStateToLocalDb({ ownerId, userId, machineId, terminalId, inventoryState }) {
        try {
            const validOwner = Number.isFinite(ownerId) ? ownerId : parseInt(ownerId, 10);
            const validUser = Number.isFinite(userId) ? userId : parseInt(userId, 10);
            const filteredState = Array.isArray(inventoryState) ? inventoryState.filter(item => {
                const productIdValid = Number.isFinite(item?.product_id) || Number.isFinite(parseInt(item?.product_id, 10));
                const slotValid = Number.isFinite(item?.slot) || Number.isFinite(parseInt(item?.slot, 10));
                return productIdValid && slotValid;
            }).map(item => ({
                product_id: parseInt(item.product_id, 10),
                product_name: item.product_name || '',
                slot: parseInt(item.slot, 10),
                loading: Number.isFinite(item.loading) ? item.loading : parseInt(item.loading, 10) || 0
            })) : [];

            if (!filteredState.length || !Number.isFinite(validOwner) || !Number.isFinite(validUser) || !Number.isFinite(parseInt(machineId, 10))) {
                return;
            }

            await apiCall('inventory/set-state', {
                ownerId: validOwner,
                userId: validUser,
                machineId: parseInt(machineId, 10),
                terminalId: Number.isFinite(terminalId) ? terminalId : parseInt(terminalId, 10) || null,
                inventoryState: filteredState
            });
        } catch (error) {
            console.error('Failed to sync inventory state to local DB:', error);
            showStatus(`Предупреждение: не удалось сохранить остатки в локальную базу. ${error.message || error}`, 'warning', 10000, true);
        }
    }
    async function refreshTerminalsCache(){
        try{
            const ownerId = getRequiredOwnerIdForTerminalRequests();
            const res = await apiCall('getTerminals', { ItemsOnPage: 2000, OwnerId: ownerId });
            if (res && res.success && Array.isArray(res.items)) {
                allTerminalsCache = res.items;
            }
        }catch(_){ /* ignore */ }
    }

    async function loadAllMachinesForDropdown(forceNetwork = false) {
        const token = localStorage.getItem('token'); 
        if (!token) {
            showStatus('Ошибка: токен авторизации не найден. Пожалуйста, войдите снова.', 'error');
            allMachinesForDropdown = []; 
            populateMachineSelectDropdown(); 
            return; 
        }

        const cachedList = !forceNetwork ? localStorage.getItem('machineListCache') : null;
        if (cachedList) {
            try {
                allMachinesForDropdown = normalizeMachineListForCreation(JSON.parse(cachedList));
                if (window.MachineVisibility && window.MachineVisibility.filterMachines) {
                    allMachinesForDropdown = await window.MachineVisibility.filterMachines(allMachinesForDropdown);
                }
                showStatus(`Загружено ${allMachinesForDropdown.length} автоматов из кэша.`, 'success', 2000);
            } catch (e) {
                console.error('Failed to parse machineListCache', e);
                localStorage.removeItem('machineListCache'); // Clear invalid cache
            }

            if (Array.isArray(allMachinesForDropdown) && allMachinesForDropdown.length > 0) {
                populateMachineSelectDropdown();
                const selectedMachine = JSON.parse(localStorage.getItem('selectedMachine'));
                if (selectedMachine && (selectedMachine.id || selectedMachine.terminal_id || selectedMachine.text)) {
                    let machine = null;
                    try {
                        const id = selectedMachine.id != null ? String(selectedMachine.id) : null;
                        const tid = selectedMachine.terminal_id != null ? String(selectedMachine.terminal_id) : null;
                        if (id) machine = allMachinesForDropdown.find(m => String(m.id) === id) || machine;
                        if (!machine && tid) machine = allMachinesForDropdown.find(m => String(m.terminal_id) === tid) || machine;
                        if (!machine && selectedMachine.text) {
                            const m = (selectedMachine.text.match(/ID\s*:\s*(\d+)/i)||[])[1];
                            const t = (selectedMachine.text.match(/^(\d+)/)||[])[1];
                            if (m) machine = allMachinesForDropdown.find(x => String(x.id) === String(m)) || machine;
                            if (!machine && t) machine = allMachinesForDropdown.find(x => String(x.terminal_id) === String(t)) || machine;
                        }
                    } catch(e) {}
                    if (machine) {
                        machineSelectDropdownInput.value = formatMachineSelectionLabel(machine);
                        machineSelectDropdownInput.dataset.selectedMachineId = machine.id;
                        updateMachineSelectionUI();
                        editSelectedMachineBtn.style.display = 'inline-block';
                        deleteSelectedMachineBtn.style.display = 'inline-block';
                        showForm('viewMachine');
                    viewSelectedMachineBtn.textContent = 'Поступление/Расходы';
                    mainDisplayArea.innerHTML = '<p style="text-align:center; color: var(--secondary-color);">Выберите автомат для просмотра или нажмите "Создать".</p>';
                    }
                } else {
                    viewSelectedMachineBtn.textContent = 'Поступление/Расходы';
                }
                updateMachineSelectionUI();
                if (!forceNetwork) return;
            }
        }

        setLoadingState(true);
        try {
            const response = await fetch('/api/machineList', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: token, ownerId: localStorage.getItem('owner_id') })
            });
            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.error || `Ошибка сервера: ${response.status}`);
            }

            if (result) {
                const baseMachineList = normalizeMachineListForCreation(result);
                allMachinesForDropdown = baseMachineList;
                if (window.MachineVisibility && window.MachineVisibility.filterMachines) {
                    allMachinesForDropdown = await window.MachineVisibility.filterMachines(allMachinesForDropdown);
                }
                localStorage.setItem('machineListCache', JSON.stringify(baseMachineList)); // Save full cache
            } else { 
                allMachinesForDropdown = []; 
                showStatus(`Не удалось загрузить список автоматов: ${result.error || 'нет данных'}`, "warning");
            }
        } catch (error) { 
            allMachinesForDropdown = []; 
            showStatus(`Сбой загрузки автоматов: ${error.message || error}`, "error");
        }
        setLoadingState(false);
        populateMachineSelectDropdown();
        const selectedMachine = JSON.parse(localStorage.getItem('selectedMachine'));
        if (selectedMachine && (selectedMachine.id || selectedMachine.terminal_id || selectedMachine.text)) {
            let machine = null;
            try {
                const id = selectedMachine.id != null ? String(selectedMachine.id) : null;
                const tid = selectedMachine.terminal_id != null ? String(selectedMachine.terminal_id) : null;
                if (id) machine = allMachinesForDropdown.find(m => String(m.id) === id) || machine;
                if (!machine && tid) machine = allMachinesForDropdown.find(m => String(m.terminal_id) === tid) || machine;
                if (!machine && selectedMachine.text) {
                    const m = (selectedMachine.text.match(/ID\s*:\s*(\d+)/i)||[])[1];
                    const t = (selectedMachine.text.match(/^(\d+)/)||[])[1];
                    if (m) machine = allMachinesForDropdown.find(x => String(x.id) === String(m)) || machine;
                    if (!machine && t) machine = allMachinesForDropdown.find(x => String(x.terminal_id) === String(t)) || machine;
                }
            } catch(e) {}
            if (machine) {
                machineSelectDropdownInput.value = formatMachineSelectionLabel(machine);
                machineSelectDropdownInput.dataset.selectedMachineId = machine.id;
                updateMachineSelectionUI();
                editSelectedMachineBtn.style.display = 'inline-block';
                deleteSelectedMachineBtn.style.display = 'inline-block';
                showForm('viewMachine');
            } else {
                            viewSelectedMachineBtn.textContent = 'Поступление/Расходы';
                            createNewMachineBtn.style.display = 'inline-block';
                            mainDisplayArea.innerHTML = '<p style="text-align:center; color: var(--secondary-color);">Выберите автомат для просмотра или нажмите "Создать".</p>'; // Show create button
            }
        } else {
        viewSelectedMachineBtn.textContent = 'Поступление/Расходы';
            createNewMachineBtn.style.display = 'inline-block'; // Show create button on initial load if no machine selected
        }
        updateMachineSelectionUI();
    }

    function populateMachineSelectDropdown(filterText = "") {
        machineSelectDropdownMenu.innerHTML = "";
        const clearDiv = Object.assign(document.createElement('div'), { className: 'dropdown-item clear-selection', textContent: '--- Очистить ---' });
        clearDiv.onclick = () => {
            clearMachineSelection({ skipDropdownHide: true, resetMessage: true });
            populateMachineSelectDropdown();
            machineSelectDropdownMenu.style.display = 'block'; // Show the dropdown after clearing
        };
        machineSelectDropdownMenu.appendChild(clearDiv);

        const filtered = allMachinesForDropdown.filter(m => 
            (m.text && m.text.toLowerCase().includes(filterText.toLowerCase()))
        );

        if (filtered.length === 0) { 
            machineSelectDropdownMenu.insertAdjacentHTML('beforeend', `<div class="dropdown-item no-results">${allMachinesForDropdown.length > 0 ? 'Не найдено.' : 'Список пуст.'}</div>`); 
        } else {
            filtered.forEach(m => {
                const div = Object.assign(document.createElement('div'), { className: 'dropdown-item', textContent: m.text});
                div.dataset.machineId = m.id;
                div.onclick = () => {
                    machineSelectDropdownInput.value = m.text; 
                    machineSelectDropdownInput.dataset.selectedMachineId = m.id;
                    resetSelectedMachineDetailsState();
                    updateMachineSelectionUI();
                    localStorage.setItem('selectedMachine', JSON.stringify({id: m.id, text: m.text, terminal_id: m.terminal_id}));
                    hideDropdown(machineSelectDropdownMenu, machineSelectDropdownBtn);
                    deleteSelectedMachineBtn.style.display = 'inline-block';
                    viewSelectedMachineBtn.textContent = 'Просмотр'; // Change button text back
                    showForm('viewMachine');
                };
                machineSelectDropdownMenu.appendChild(div);
            });
        }
        requestAnimationFrame(() => {
            try {
                if (machineSelectDropdownMenu.style.display === 'block') {
                    ensurePageScrollForDropdown(true, machineSelectDropdownMenu.scrollHeight + 120);
                }
            } catch (_) {}
        });
    }
    
    function showForm(formType) {
        if (formType !== 'editMachine' && formType !== 'createMachine') {
            invalidatePendingFormLoads();
        }
        mainDisplayArea.innerHTML = ''; 
        currentFormMode = formType; 
        isIngredientsEditMode = false; 

        // Hide all action buttons by default
        viewSelectedMachineBtn.style.display = 'none';
        editSelectedMachineBtn.style.display = 'none';
        createNewMachineBtn.style.display = 'none';
        deleteSelectedMachineBtn.style.display = 'none';

        if (formType === 'viewMachine') {
            loadAndDisplaySelectedMachineData();
            viewSelectedMachineBtn.style.display = 'inline-block'; // Always show view button
            editSelectedMachineBtn.style.display = hasCurrentMachineDetailsForSelectedMachine() ? 'inline-block' : 'none';
            deleteSelectedMachineBtn.style.display = 'inline-block';
        } else if (formType === 'createMachine') {
            renderCreateEditMachineForm(null); 
            createNewMachineBtn.style.display = 'inline-block'; // Show create button
        } else if (formType === 'editMachine') {
            if (hasCurrentMachineDetailsForSelectedMachine()) renderCreateEditMachineForm(currentSelectedMachineFullData);
            else { showStatus("Данные для редактирования не загружены. Сначала выберите и просмотрите автомат.", "warning"); mainDisplayArea.innerHTML = '<p>Сначала выберите и просмотрите автомат.</p>';}
            viewSelectedMachineBtn.style.display = 'inline-block'; // Always show view button
            editSelectedMachineBtn.style.display = hasCurrentMachineDetailsForSelectedMachine() ? 'inline-block' : 'none';
            deleteSelectedMachineBtn.style.display = machineSelectDropdownInput.dataset.selectedMachineId ? 'inline-block' : 'none';
        } else if (formType === 'manageProducts') {
            showAllProductsManagementUI();
        }
    }

    // Capture and restore state for create/edit form when navigating to Manage Products
    function captureCreateEditFormState() {
        try {
            const state = { mode: currentFormMode, fields: {}, rows: [] };
            const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
            const txt = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
            // Hidden/internals
            state.fields.editingMachineId = val('editingMachineId');
            state.fields.editingProductMatrixId = val('editingProductMatrixId');
            state.fields.editingOldMachineAddress = val('editingOldMachineAddress');
            state.fields.currentTerminalPrimaryTidValue = val('currentTerminalPrimaryTidValue');
            state.fields.currentTerminalReserveTidIdValue = val('currentTerminalReserveTidIdValue');
            // Main fields
            state.fields.address = val('formMachineAddress');
            state.fields.terminalId = val('formMachineTerminal');
            state.fields.terminalSearchText = txt('formMachineTerminalSearch');
            state.fields.machineName = val('formMachineName');
            state.fields.modelId = val('formMachineModel');
            state.fields.modelSearchText = txt('formMachineModelSearch');
            state.fields.isMicromarket = val('formMachineMicromarket');
            state.fields.micromarketSearchText = txt('formMachineMicromarketSearch');
            state.fields.primaryTidId = val('primaryTidId');
            state.fields.primaryTidSearchText = txt('primaryTidSearch');
            state.fields.reserveTidId = val('reserveTidId');
            state.fields.reserveTidSearchText = txt('reserveTidSearch');
            // Table rows
            const tbody = document.getElementById('formMatrixProductsTableBody');
            if (tbody) {
                Array.from(tbody.querySelectorAll('tr')).forEach(row => {
                    const productId = row.dataset.productId || '';
                    const productName = (row.cells[0]?.querySelector('input[type="text"]').value || '').trim();
                    const slot = row.cells[2]?.querySelector('input[type="number"]').value || '';
                    const loading = row.cells[3]?.querySelector('input[type="number"]').value || '';
                    state.rows.push({ productId, productName, slot, loading });
                });
            }
            return state;
        } catch (e) { console.warn('captureCreateEditFormState failed', e); return null; }
    }

    async function restoreCreateEditFormState(state) {
        if (!state) { showForm('createMachine'); return; }
        try {
            // Render appropriate form
            if (state.mode === 'edit' || state.mode === 'cloneAndCreate') {
                if (state.mode === 'cloneAndCreate') { currentFormMode = 'cloneAndCreate'; }
                renderCreateEditMachineForm(currentSelectedMachineFullData || null);
            } else {
                renderCreateEditMachineForm(null);
            }
            // Wait until form data (dropdowns) is ready
            await new Promise((resolve) => {
                const check = () => { if (!__formDataLoading) resolve(); else setTimeout(check, 40); };
                check();
            });

            const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
            const setText = (id, t) => { const el = document.getElementById(id); if (el) el.value = t || ''; };

            // Hidden/internals
            setVal('editingMachineId', state.fields.editingMachineId);
            setVal('editingProductMatrixId', state.fields.editingProductMatrixId);
            setVal('editingOldMachineAddress', state.fields.editingOldMachineAddress);
            setVal('currentTerminalPrimaryTidValue', state.fields.currentTerminalPrimaryTidValue);
            setVal('currentTerminalReserveTidIdValue', state.fields.currentTerminalReserveTidIdValue);

            // Main fields
            setVal('formMachineAddress', state.fields.address);
            const addrDisp = document.getElementById('formMatrixNameDisplay');
            if (addrDisp) addrDisp.textContent = state.fields.address || 'Введите адрес';
            setVal('formMachineTerminal', state.fields.terminalId);
            setText('formMachineTerminalSearch', state.fields.terminalSearchText || (state.fields.terminalId ? `ID: ${state.fields.terminalId}` : ''));
            setVal('formMachineName', state.fields.machineName);
            setVal('formMachineModel', state.fields.modelId);
            try {
                const model = allMachineModelsCache.find(m => String(m.id) === String(state.fields.modelId));
                setText('formMachineModelSearch', model ? (model.name || state.fields.modelSearchText) : state.fields.modelSearchText);
            } catch (_) { setText('formMachineModelSearch', state.fields.modelSearchText); }
            setVal('formMachineMicromarket', state.fields.isMicromarket);
            setText('formMachineMicromarketSearch', state.fields.micromarketSearchText || (state.fields.isMicromarket === 'true' ? 'Да' : 'Нет'));

            setVal('primaryTidId', state.fields.primaryTidId);
            setText('primaryTidSearch', state.fields.primaryTidSearchText || '');
            setVal('reserveTidId', state.fields.reserveTidId);
            setText('reserveTidSearch', state.fields.reserveTidSearchText || '');

            // Rebuild matrix rows
            const tbody = document.getElementById('formMatrixProductsTableBody');
            if (tbody) {
                tbody.innerHTML = '';
                (state.rows || []).forEach(r => {
                    if (!r.productId || !r.productName) return;
                    addProductToTable(tbody, parseInt(r.productId, 10), r.productName, r.slot || '', parseInt(r.loading || '0', 10) || 0, 0);
                });
                if (state.rows && state.rows.length) markProductTableModified();
            }
        } catch (e) {
            console.warn('restoreCreateEditFormState failed', e);
            if (machineSelectDropdownInput.dataset.selectedMachineId) showForm('editMachine'); else showForm('createMachine');
        }
    }

    async function loadAndDisplaySelectedMachineData(statusType = null) {
        const token = localStorage.getItem('token'); 
        const machineId = machineSelectDropdownInput.dataset.selectedMachineId;
        if (!token || !machineId) { showStatus("Токен или ID автомата не выбраны.", "error"); return; }
        const requestSeq = ++machineDetailsRequestSeq;
        machineDetailsLoadingForId = String(machineId);
        setLoadingState(true, viewSelectedMachineBtn, "Загрузка...");
        mainDisplayArea.innerHTML = "<p>Загрузка данных автомата...</p>";
        try {
            const result = await apiCall('getMachineDetailsForView', { machineId });
            const selectedMachineId = String(machineSelectDropdownInput.dataset.selectedMachineId || '');
            if (requestSeq !== machineDetailsRequestSeq || selectedMachineId !== String(machineId)) {
                return;
            }
            setLoadingState(false, viewSelectedMachineBtn);
            if (result.success) {
                currentSelectedMachineFullData = result; 
                machineDetailsLoadingForId = null;
                renderMachineDataForViewUI(statusType);
                if (!statusType) showStatus("Данные автомата загружены.", "success");
                editSelectedMachineBtn.style.display = 'inline-block';
                deleteSelectedMachineBtn.style.display = 'inline-block';
            } else {
                machineDetailsLoadingForId = null;
                showStatus(`Ошибка загрузки: ${result.error || 'Неизвестно'}`, "error");
                mainDisplayArea.innerHTML = `<p style="color:red;">Ошибка: ${result.error || 'Не удалось загрузить данные.'}</p>`;
                editSelectedMachineBtn.style.display = 'none';
                deleteSelectedMachineBtn.style.display = 'none';
            }
        } catch (error) { 
            const selectedMachineId = String(machineSelectDropdownInput.dataset.selectedMachineId || '');
            if (requestSeq !== machineDetailsRequestSeq || selectedMachineId !== String(machineId)) {
                return;
            }
            machineDetailsLoadingForId = null;
            setLoadingState(false, viewSelectedMachineBtn); 
            showStatus(`Сбой загрузки: ${error.message || error}`, "error"); 
            mainDisplayArea.innerHTML = `<p style="color:red;">Сбой: ${error.message || error}</p>`; 
            editSelectedMachineBtn.style.display = 'none'; 
            deleteSelectedMachineBtn.style.display = 'none';
        }
    }
    
    function renderMachineDataForViewUI(statusType = null) {
        mainDisplayArea.innerHTML = '';
        if (!currentSelectedMachineFullData || !currentSelectedMachineFullData.machine) { mainDisplayArea.innerHTML = "<p>Нет данных для отображения.</p>"; return; }
        const { machine, productMatrix, ingredients, matrixError, ingredientsError } = currentSelectedMachineFullData;

        // Define all headers from the start
        const tableHeaders = ['Отсек', 'Наименование', 'ОСТАТОК', 'Действия'];

        let html = `<div class="text-center"><h2>Просмотр: ${machine.name} (${machine.address || 'N/A'})</h2></div><div id="cashStatusDisplay" class="text-end mt-1" style="font-size: 0.8rem;"></div>`;
        if (statusType === "ingredients-saved") html += `<div class="status-message-bar success">✅ Остатки сохранены.</div>`;
        if (matrixError) html += `<div class="status-message-bar warning">Матрица: ${matrixError}</div>`;
        if (ingredientsError) html += `<div class="status-message-bar warning">Ингредиенты: ${ingredientsError}</div>`;
        
        // Generate colgroup and table structure with all headers at once
        html += `<div class="table-responsive"><table id="machineDisplayTable" class="table table-sm table-hover table-bordered w-100 align-middle table-pending" style="table-layout:fixed">`;
        html += __colgroupHtml('#machineDisplayTable', tableHeaders);
        html += `<thead><tr>${tableHeaders.map(h => `<th class="${h === 'Действия' || h === 'ОСТАТОК' ? 'text-end' : ''}">${h}</th>`).join('')}</tr></thead><tbody>`;

        const matrixProducts = (productMatrix && Array.isArray(productMatrix.products)) ? productMatrix.products : [];
        const machineIngredients = Array.isArray(ingredients) ? ingredients : [];
        const displaySlotCount = Math.max(matrixProducts.length, 12);

        for (let i = 0; i < displaySlotCount; i++) {
            const slotNumber = i + 1;
            const matrixItem = matrixProducts.find(p => p.item_id === slotNumber);
            const productNameFromMatrix = matrixItem ? matrixItem.product_name : `Отсек ${slotNumber} (пусто)`;
        let ingredientData = null, loadingVal = '', capacityVal = '', ingredientIdForSave = null, criticalVal = 0;
            if (matrixItem && machineIngredients.length > 0) {
                ingredientData = machineIngredients.find(ing => ing.ingredient_name && ing.ingredient_name.trim().toLowerCase() === productNameFromMatrix.trim().toLowerCase());
            }
            if(ingredientData){ 
                loadingVal = ingredientData.loading ?? ''; 
                capacityVal = ingredientData.capacity ?? ''; 
                ingredientIdForSave = ingredientData.ingredient_id; 
                criticalVal = ingredientData.critical || 0;
            }
            const matrixProductId = (matrixItem && typeof matrixItem.product_id !== 'undefined') ? matrixItem.product_id : '';
            const rawProductName = matrixItem && matrixItem.product_name ? matrixItem.product_name : productNameFromMatrix;
            const escapedRawName = String(rawProductName || '').replace(/"/g, '&quot;');
            const attrCapacityRaw = (capacityVal ?? '') === '' ? '' : capacityVal;
            const attrCapacity = String(attrCapacityRaw).replace(/"/g, '&quot;');
            html += `<tr data-slot-number="${slotNumber}" data-product-id="${matrixProductId}" data-product-name-raw="${escapedRawName}" data-product-name-matrix="${productNameFromMatrix.replace(/"/g, '&quot;')}" data-ingredient-id-for-save="${ingredientIdForSave || ''}" data-critical-value="${criticalVal}" data-ingredient-capacity="${attrCapacity}">
                        <td>${slotNumber}</td><td>${productNameFromMatrix}</td>
                        <td class="db-qty text-end"></td>
                        <td class="text-end actions-cell"></td></tr>`;
        }
        html += `</tbody></table></div><div class="form-footer">
                    <button type="button" id="toggleIngredientsEditModeBtn" class="btn btn-info">${isIngredientsEditMode ? 'Отменить ред.' : 'Редактировать Остатки'}</button>
                    <button type="button" id="saveMachineIngredientsBtn" class="btn btn-primary" style="display: ${isIngredientsEditMode ? 'inline-block' : 'none'};">Сохранить Остатки</button>
                    <button type="button" id="runIncassationBtn" class="btn btn-success">Инкассация</button>
                 </div>`;
        mainDisplayArea.innerHTML = html;
        
        // Apply resizer now that the final table structure is in the DOM
        try {
            var tbl1 = document.getElementById("machineDisplayTable");
            if (tbl1 && window.TableResizer) { TableResizer.applyAll(); tbl1.classList.remove("table-pending"); }
        } catch(_){ }
        
        updateCashStatus(machine.id); // Fetch and display cash status

        // Augment table with internal DB column and actions
        (async function(){
          try{
            const machineId = currentSelectedMachineFullData.machine.id;
            await __loadLocalInventoryForMachine(machineId);
          }catch(_){ }
          try{
            var tbl = document.getElementById('machineDisplayTable'); if (!tbl) return;
            var body = tbl.tBodies && tbl.tBodies[0]; if (!body) return;

            Array.from(body.rows).forEach(function(row){
              try{
                var rawName = (row.cells[1] && row.cells[1].textContent || '').trim();
                var name = rawName.toLowerCase();
                var isEmptySlot = /\(\s*пусто\s*\)/i.test(rawName);
                var loc = __localInventoryMapByName.get(name);
                if ((!loc || typeof loc.quantity === 'undefined') && __localInventoryMapBySlot) {
                  var slotNum = parseInt((row.cells[0] && row.cells[0].textContent) || '', 10);
                  if (!isNaN(slotNum)) loc = __localInventoryMapBySlot.get(slotNum);
                }
                var dbQty = loc ? (loc.quantity||0) : 0;
                var pid = loc ? loc.product_id : '';
                
                var qtyCell = row.querySelector('td.db-qty');
                var actCell = row.querySelector('td.actions-cell');

                if (isEmptySlot){
                  if(qtyCell) qtyCell.innerHTML = '';
                  if(actCell) actCell.innerHTML = '';
                } else {
                  if(qtyCell) {
                    if (pid) qtyCell.setAttribute('data-product-id', String(pid));
                    qtyCell.textContent = String(dbQty);
                  }
                  if (pid && actCell){
                    actCell.setAttribute('data-product-id', String(pid));
                    actCell.innerHTML = '<button type="button" class="btn btn-sm btn-light inv-edit-btn" title="Управление"><i class="bi bi-pencil"></i></button>';
                  }
                }
              }catch(_){ }
            });

            // Switch edit mode to make current stock editable directly in the single remaining quantity column
            if (isIngredientsEditMode){
                Array.from(body.rows).forEach(function(row){
                  var dbCell = row.querySelector('td.db-qty');
                  if (!dbCell) return;
                  var current = (dbCell.textContent||'').trim();
                  var input = document.createElement('input');
                  input.type='number'; input.min='0'; input.style.width='70px';
                  var initVal = parseInt(current,10); if (!Number.isFinite(initVal)) initVal = 0;
                  dbCell.innerHTML=''; input.value = String(initVal);
                  dbCell.appendChild(input);
                });
            } // No 'else' needed as default state is already rendered

            // Bind actions (once)
            // ... (rest of the async function remains the same)
          }catch(_){ }
        })();

        document.getElementById('toggleIngredientsEditModeBtn').onclick = toggleIngredientsEditModeHandler;
        document.getElementById('saveMachineIngredientsBtn').onclick = () => saveMachineIngredientsHandlerFromView(currentSelectedMachineFullData); 
    }
    
    function toggleIngredientsEditModeHandler() { 
        isIngredientsEditMode = !isIngredientsEditMode; 
        renderMachineDataForViewUI(); 
    }

    async function saveMachineIngredientsHandlerFromView(machineData) {
        const token = localStorage.getItem('token'); 
        const machineId = machineData?.machine?.id;
        const terminalId = machineData?.machine?.terminal_id;
        const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
        const userId = parseInt(localStorage.getItem('user_id'), 10);
        if (!token || !machineId) { showStatus("Нет токена или ID автомата.", "error"); return; }
        const ingredientsPayload = { ingredients: [] }; 
        const inventoryStateForLocal = [];
        let hasChanges = false;
        const originalIngredients = Array.isArray(machineData?.ingredients) ? machineData.ingredients : [];

        document.querySelectorAll("#machineDisplayTable tbody tr").forEach(tr => {
            const slot = parseInt(tr.dataset.slotNumber, 10);
            const ingredientIdForSave = tr.dataset.ingredientIdForSave; 
            const critical = parseInt(tr.dataset.criticalValue, 10) || 0;
            const productIdForLocal = parseInt(tr.dataset.productId, 10);
            const productNameRaw = (tr.dataset.productNameRaw || tr.dataset.productNameMatrix || '').replace(/&quot;/g, '"').trim();

            const loadingInput = tr.querySelector(`input[name="loading_${slot}"]`); 
            const dbQtyInput = tr.querySelector('td.db-qty input[type="number"]');
            const loadingText = tr.querySelector('td.db-qty')?.textContent || '';
            const currentLoading = dbQtyInput ? parseInt(dbQtyInput.value, 10) : (loadingInput ? parseInt(loadingInput.value, 10) : parseInt(loadingText.trim(), 10));
            const normalizedLoading = Number.isFinite(currentLoading) ? currentLoading : 0;
            const storedCapacity = parseInt(tr.dataset.ingredientCapacity, 10);
            const normalizedCapacity = Number.isFinite(storedCapacity) ? storedCapacity : 0;

            const originalIng = originalIngredients.find(ing => String(ing.ingredient_id) === String(ingredientIdForSave));
            
            if (ingredientIdForSave) {
                if (!Number.isFinite(currentLoading) || !Number.isFinite(normalizedCapacity)) {
                    showStatus(`������: �������� �������� � ������ ${slot}.`, "error", 0); 
                    hasChanges = 'error'; 
                    return;
                }
                if (originalIng && (normalizedLoading !== originalIng.loading || normalizedCapacity !== originalIng.capacity)) {
                    hasChanges = true;
                } else if (!originalIng && (normalizedLoading > 0 || normalizedCapacity > 0)) { 
                    hasChanges = true;
                }
                ingredientsPayload.ingredients.push({ ingredient_id: parseInt(ingredientIdForSave, 10), loading: normalizedLoading, capacity: normalizedCapacity, critical });
            }

            if (Number.isFinite(productIdForLocal) && Number.isFinite(slot)) {
                inventoryStateForLocal.push({
                    product_id: productIdForLocal,
                    product_name: productNameRaw || tr.cells[1]?.textContent?.trim() || '',
                    slot,
                    loading: normalizedLoading
                });
            }
        });

        if (hasChanges === 'error') return; 
        
        if (!hasChanges && ingredientsPayload.ingredients.length === originalIngredients.length) { 
            showStatus("Нет изменений для сохранения.", "info"); 
            return; 
        }

        if (ingredientsPayload.ingredients.length === 0 && originalIngredients.length > 0 && !confirm("Обнулить все остатки?")) return;
        else if (ingredientsPayload.ingredients.length === 0 && originalIngredients.length === 0){ 
            showStatus("Нет данных для сохранения.", "warning"); 
            return; 
        }

        const saveButton = document.getElementById('saveMachineIngredientsBtn');
        setLoadingState(true, saveButton, "Сохранение...");
        try {
            const result = await apiCall('updateMachineIngredients', { id: machineId, ingredientsPayload });
            if (result.success) { 
                await syncInventoryStateToLocalDb({
                    ownerId,
                    userId,
                    machineId,
                    terminalId,
                    inventoryState: inventoryStateForLocal
                });
                isIngredientsEditMode = false; 
                loadAndDisplaySelectedMachineData("ingredients-saved"); 
            } else { 
                showStatus(`Ошибка сохранения: ${result.error || 'Неизвестно'}`, "error"); 
                console.error("Ошибка updateMachineIngredients:", result); 
            }
        } catch (error) { 
            showStatus(`Сбой сохранения: ${error.message || error}`, "error"); 
        } finally {
            setLoadingState(false, saveButton);
        }
    }



    function renderCreateEditMachineForm(editData = null) {
        const renderSeq = ++formRenderSeq;
        isProductTableModified = false; // Reset the flag when rendering the form
        const isEditMode = !!editData; 
        
        if (currentFormMode !== 'cloneAndCreate') {
            currentFormMode = isEditMode ? 'edit' : 'create';
        }
        
        createdMachineIdForIngredients = (currentFormMode === 'edit' && editData) ? editData.machine.id : null;
        isIngredientsEditMode = false; 

        let formTitle = 'Создание Нового Автомата';
        let showSaveChangesBtn = false;
        let showCreateMachineBtn = true; 
        let showSaveAsNewBtn = false;

        if (currentFormMode === 'edit') {
            formTitle = formatMachineViewHeading(editData.machine, 'Редактирование: ');
            showSaveChangesBtn = true;
            showCreateMachineBtn = false; 
            showSaveAsNewBtn = true;
        } else if (currentFormMode === 'cloneAndCreate') {
            formTitle = `Клонирование (Создание нового на основе): ${editData.machine.name || 'N/A'}`;
            showSaveChangesBtn = false;
            showCreateMachineBtn = true;
            showSaveAsNewBtn = false;
        }

        let html = `<div class="section-block" id="machineFormInstance"><h2 id="formTitleHeader">${formTitle}</h2>
            <form id="genericMachineForm">
                <input type="hidden" id="editingMachineId" value="${currentFormMode === 'edit' && editData ? editData.machine.id : ''}"> 
                <input type="hidden" id="editingProductMatrixId" value="${editData && editData.productMatrix ? editData.productMatrix.id : ''}">
                <input type="hidden" id="editingOldMachineAddress" value="${editData && editData.machine ? editData.machine.address : ''}">
                <input type="hidden" id="currentTerminalPrimaryTidValue" value="${editData && editData.terminal && editData.terminal.tid ? editData.terminal.tid : ''}">
                <input type="hidden" id="currentTerminalReserveTidIdValue" value="${editData && editData.terminal && editData.terminal.reserve_tid_id ? editData.terminal.reserve_tid_id : ''}">

                <!-- Wrap the primary machine data fields in a .controls container so that on mobile they can be shown in an offcanvas -->
                <div class="form-section controls"><h3>1. Основные данные</h3><div class="form-grid">
                    <div class="form-field">
                        <label class="label" for="formMachineAddress">Адрес Автомата*:</label>
                        <input type="text" id="formMachineAddress" required value="${editData ? (editData.machine.address || '') : ''}">
                        <small>Имя товарной матрицы будет равно адресу.</small> 
                    </div>
                    <div class="form-field">
                        <label class="label" for="formMachineTerminalWrapper">Терминал*:</label>
                        <div class="input-group">
                            <input type="text" id="formMachineTerminalSearch" class="dropdown-input" placeholder="Поиск терминала..." autocomplete="off">
                            <input type="hidden" id="formMachineTerminal" required value="${editData && editData.machine.terminal_id ? editData.machine.terminal_id : ''}">
                            <div id="formMachineTerminalDropdownBtn" class="dropdown-btn" aria-expanded="false"></div>
                            <div id="formMachineTerminalDropdownMenu" class="dropdown-menu"></div>
                        </div>
                        <small>Имя автомата будет = ID терминала (можно изменить вручную).</small> 
                    </div>
                     <div class="form-field">
                        <label class="label" for="formMachineName">Имя Автомата (ID)*:</label>
                        <input type="text" id="formMachineName" value="${editData ? (editData.machine.name || '') : ''}" required>
                    </div>
                    <div class="form-field">
                        <label class="label" for="formMachineModelSearch">Модель*:</label>
                        <div class="input-group">
                            <input type="text" id="formMachineModelSearch" class="dropdown-input" placeholder="Выберите модель..." autocomplete="off" readonly>
                            <input type="hidden" id="formMachineModel" required>
                            <div id="formMachineModelDropdownBtn" class="dropdown-btn" aria-expanded="false"></div>
                            <div id="formMachineModelDropdownMenu" class="dropdown-menu"></div>
                        </div>
                    </div>
                    <div class="form-field">
                        <label class="label" for="primaryTidSearch">Основной TID:</label>
                        <div class="input-group">
                            <input type="text" id="primaryTidSearch" class="dropdown-input" placeholder="Поиск основного TID..." autocomplete="off">
                            <input type="hidden" id="primaryTidId">
                            <div id="primaryTidDropdownBtn" class="dropdown-btn" aria-expanded="false"></div>
                            <div id="primaryTidDropdownMenu" class="dropdown-menu"></div>
                        </div>
                        <small>Выберите основной TID для терминала.</small> 
                    </div>
                     <div class="form-field">
                        <label class="label" for="reserveTidSearch">Резервный TID:</label>
                        <div class="input-group">
                            <input type="text" id="reserveTidSearch" class="dropdown-input" placeholder="Поиск резервного TID..." autocomplete="off">
                            <input type="hidden" id="reserveTidId">
                            <div id="reserveTidDropdownBtn" class="dropdown-btn" aria-expanded="false"></div>
                            <div id="reserveTidDropdownMenu" class="dropdown-menu"></div>
                        </div>
                        <small>Выберите резервный TID для терминала.</small> 
                    </div>
                    <div class="form-field">
                        <label class="label" for="formMachineMicromarketSearch">Микромаркет:</label>
                        <div class="input-group">
                            <input type="text" id="formMachineMicromarketSearch" class="dropdown-input" placeholder="Выберите..." autocomplete="off" readonly>
                            <input type="hidden" id="formMachineMicromarket">
                            <div id="formMachineMicromarketDropdownBtn" class="dropdown-btn" aria-expanded="false"></div>
                            <div id="formMachineMicromarketDropdownMenu" class="dropdown-menu"></div>
                        </div>
                    </div>
                </div></div>
                <div class="form-section">
                    <h3>2. Товары в Матрице (<span id="formMatrixNameDisplay">${editData && editData.machine ? (editData.machine.address || '') : 'Введите адрес'}</span>)</h3>
                    <div style="margin-bottom: 10px; display:flex; gap:10px; flex-wrap:wrap;">
                        <button type="button" id="formAddNewProductBtn" class="btn btn-sm btn-primary">Добавить Новый Товар</button>
                        <button type="button" id="formAddExistingProductBtn" class="btn btn-sm btn-info">Выбрать Существующий</button>
                        <button type="button" id="manageAllProductsBtn" class="btn btn-sm btn-secondary">Управление Всеми Товарами</button>
                        <button type="button" id="batchImportToDbBtn" class="btn btn-sm btn-info">Импорт в БД</button>
                    </div>
                    <table id="formMatrixProductsTable" class="table table-sm table-hover table-bordered w-100 align-middle table-pending">${__colgroupHtml('#formMatrixProductsTable',5)}<thead><tr><th>Наименование</th><th>ID</th><th>Отсек*</th><th>Остаток</th><th>Действия</th></tr></thead>
                    <tbody id="formMatrixProductsTableBody"></tbody></table>
                </div>
                <div class="form-footer">
                     <button type="submit" id="saveChangesMachineBtn" class="btn btn-success action-btn" style="display: ${showSaveChangesBtn ? 'inline-block' : 'none'};">Сохранить Изменения</button>
                     <button type="submit" id="createMachineAndMatrixFromFormBtn" class="btn btn-success action-btn" style="display: ${showCreateMachineBtn ? 'inline-block' : 'none'};">Создать Автомат и Матрицу</button>
                     <button type="button" id="saveAsNewMachineBtn" class="btn btn-info action-btn" style="display: ${showSaveAsNewBtn ? 'inline-block' : 'none'};">Сохранить как Новый</button>
                     <button type="button" id="formSaveIngredientsBtn" class="btn btn-primary action-btn" style="display:none;">Сохранить Остатки</button>
                     <button type="button" id="cancelMachineFormBtn" class="btn btn-secondary action-btn">Отмена</button>
                </div>
            </form></div>`;
        mainDisplayArea.innerHTML = html;
        try {
            var tFormNow = document.getElementById('formMatrixProductsTable');
            if (tFormNow && window.TableResizer && window.TableResizer.applyAll) {
                TableResizer.applyAll();
                tFormNow.classList.remove('table-pending');
            }
        } catch(_){ }
        // Remove any previously relocated footers left outside the main display area
        try {
            document.querySelectorAll('.form-footer[data-mobile-relocated="1"]').forEach(function(footer){
                footer.remove();
            });
        } catch (_) {}
        // --- Mobile fix: move footer buttons under the table and add safe padding ---
        try {
          if (window.matchMedia('(max-width: 767.98px)').matches) {
            var wraps = mainDisplayArea.querySelectorAll('.table-responsive'); var wrap = wraps.length ? wraps[wraps.length-1] : mainDisplayArea;
            var footers = Array.from(mainDisplayArea.querySelectorAll('.form-footer'));
            if (wrap && footers.length){
              // append the last footer after the table wrapper
              var footerEl = footers[footers.length-1];
              footerEl.dataset.mobileRelocated = '1';
              wrap.insertAdjacentElement('afterend', footerEl);
              // ensure enough bottom space so FABs don't overlay
              var pad = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--fab-safe-pad')||'120');
              footerEl.style.marginBottom = (pad)+'px';
            }
          }
        } catch(e) {}

        // Ensure newly generated control sections are hooked into the mobile offcanvas system.
        try {
            if (window.applyOffcanvasForControls) {
                var ctl = mainDisplayArea.querySelector('.controls');
                if (ctl) {
                    window.applyOffcanvasForControls(ctl);
                    // When a new controls block is registered, ensure the global
                    // __currentFiltersId points at it so the filter FAB knows
                    // which offcanvas to toggle.
                    if (ctl.dataset && ctl.dataset.offcanvasId) {
                        window.__currentFiltersId = ctl.dataset.offcanvasId;
                    }
                    
                    // If mobile, auto-open the filters offcanvas for the form fields
                    try {
                        if (window.matchMedia('(max-width: 767.98px)').matches) {
                            var ctl2 = mainDisplayArea.querySelector('.controls:not([data-mobile-filter="exclude"])');
                            if (ctl2 && ctl2.dataset && ctl2.dataset.offcanvasId) {
                                var el = document.getElementById(ctl2.dataset.offcanvasId);
                                if (el) {
                                    // Use a small timeout to ensure the DOM is ready after innerHTML update
                                    setTimeout(() => {
                                        const instance = bootstrap.Offcanvas.getOrCreateInstance(el);
                                        if (instance) {
                                            instance.show();
                                        }
                                    }, 100);
                                }
                            }
                        }
                    } catch(e) {}
                }
            }
        } catch (e) {
            // silently ignore if offcanvas helpers are unavailable
        }

        document.getElementById('formMachineAddress').oninput = (e) => { document.getElementById('formMatrixNameDisplay').textContent = e.target.value || 'Введите адрес'; markProductTableModified(); };
        document.getElementById('formAddNewProductBtn').onclick = () => { newProductNameModalInput.value = ''; openModal(addNewProductModal); newProductNameModalInput.focus(); };
        document.getElementById('formAddExistingProductBtn').onclick = () => { openModal(selectExistingProductModal); loadAndRenderExistingProductsForSelection('formMatrixProductsTableBody'); };
        document.getElementById('manageAllProductsBtn').onclick = () => {
            // Capture current form state to restore after returning
            __creationFormState = captureCreateEditFormState();
            showAllProductsManagementUI();
        }; 
        document.getElementById('cancelMachineFormBtn').onclick = () => { 
            mainDisplayArea.innerHTML = '<p style="text-align:center; color: var(--secondary-color);">Действие отменено.</p>';
            currentFormMode = 'view'; 
            if(machineSelectDropdownInput.dataset.selectedMachineId) {
                loadAndDisplaySelectedMachineData();
            } else {
                mainDisplayArea.innerHTML += '<p style="text-align:center; color: var(--secondary-color);">Выберите автомат для просмотра или создайте новый.</p>';
                viewSelectedMachineBtn.textContent = 'ПоступлениеРасходы';
            }
        };
        
        const saveChangesMachineBtn = document.getElementById('saveChangesMachineBtn');
        if (saveChangesMachineBtn) {
            saveChangesMachineBtn.onclick = (e) => handleSaveMachineForm(e, 'update', editData); 
        }

        const createMachineAndMatrixFromFormBtn = document.getElementById('createMachineAndMatrixFromFormBtn');
        if (createMachineAndMatrixFromFormBtn) {
            createMachineAndMatrixFromFormBtn.onclick = (e) => handleSaveMachineForm(e, 'create'); 
        }

        const saveAsNewMachineBtn = document.getElementById('saveAsNewMachineBtn');
        if(saveAsNewMachineBtn) saveAsNewMachineBtn.onclick = handleSaveAsNewMachine;

        setupTidDropdown('primaryTidSearch', 'primaryTidId', 'primaryTidDropdownMenu', 'primaryTidDropdownBtn', 'primary');
        setupTidDropdown('reserveTidSearch', 'reserveTidId', 'reserveTidDropdownMenu', 'reserveTidDropdownBtn', 'reserve');
        setupModelDropdown();
        setupMicromarketDropdown();
        
        const terminalSearchInput = document.getElementById('formMachineTerminalSearch');
        const terminalDropdown = document.getElementById('formMachineTerminalDropdownMenu');
        const terminalDropdownBtn = document.getElementById('formMachineTerminalDropdownBtn');
        if(terminalSearchInput && terminalDropdown && terminalDropdownBtn){
            terminalSearchInput.oninput = (e) => populateFormTerminalDropdown(e.target.value.trim());
            terminalSearchInput.onfocus = () => { populateFormTerminalDropdown(terminalSearchInput.value.trim()); terminalDropdown.style.display = 'block'; ensurePageScrollForDropdown(true); };
            terminalDropdownBtn.onclick = () => toggleDropdown(terminalDropdown, terminalDropdownBtn); 
            document.addEventListener('click', (event) => { 
                if (!terminalDropdown.contains(event.target) && event.target !== terminalSearchInput && event.target !== terminalDropdownBtn) {
                    hideDropdown(terminalDropdown, terminalDropdownBtn);
                }
            });
        }
        
        const formSaveIngredientsBtn = document.getElementById('formSaveIngredientsBtn');
        if(createdMachineIdForIngredients || (currentFormMode === 'edit' && editData && editData.machine && editData.machine.id) ){
             formSaveIngredientsBtn.style.display = 'inline-block';
             formSaveIngredientsBtn.onclick = async () => {
                 const productsData = [];
                 document.getElementById('formMatrixProductsTableBody').querySelectorAll('tr').forEach(row => {
                     const productId = row.dataset.productId;
                     const pName = row.cells[0].querySelector('input[type="text"]').value; 
                     const loadingInput = row.cells[3].querySelector('input[type="number"]');
                     // There is no capacity input in the form table, so capacity is not collected here.
                     // The capacity is handled in the 'view' mode or set to a default in the save function.
                                      const slotInput = row.cells[2].querySelector('input[type="number"]');
                                      const slotNumber = slotInput ? parseInt(slotInput.value) : null;
                                      productsData.push({
                                          product_id: parseInt(productId),
                                          product_name: pName,
                                          slot: slotNumber,
                                          loading: loadingInput ? parseInt(loadingInput.value) : 0,
                                          capacity: null // Explicitly pass null for capacity
                                      });                 });
                 try{
                   await handleSaveIngredientsForGenericForm(createdMachineIdForIngredients || document.getElementById('editingMachineId').value, productsData, true);
                 } finally {
                   // After any ingredient save from the form, return to view mode for consistency
                   try { showForm('viewMachine'); } catch(_){}
                 }
             };
        }

        const batchImportBtn = document.getElementById('batchImportToDbBtn');
        if (batchImportBtn) {
            batchImportBtn.onclick = async () => {
                const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
                const token = localStorage.getItem('token');
                if (!ownerId || !token) { showStatus('Ошибка: ownerId или токен не найдены. Войдите заново.', 'danger'); return; }

                // Собираем список товаров из текущей таблицы матрицы
                try{
                  const rows = Array.from(document.querySelectorAll('#formMatrixProductsTableBody tr'));
                  if (!rows.length){ showStatus('Список товаров в матрице пуст.', 'info'); return; }
                  const products = [];
                  const seen = new Set();
                  rows.forEach(function(row){
                    const vendId = parseInt(row.dataset.productId || row.cells[1]?.textContent, 10);
                    const nameInput = row.cells[0]?.querySelector('input[type="text"]');
                    const name = (nameInput && nameInput.value) ? nameInput.value.trim() : '';
                    if (Number.isFinite(vendId) && name){
                      const key = vendId+'|'+name.toLowerCase();
                      if (!seen.has(key)){ seen.add(key); products.push({ product_id: vendId, product_name: name }); }
                    }
                  });
                  if (!products.length){ showStatus('Не удалось собрать товары для импорта.', 'warning'); return; }

                  setLoadingState(true, batchImportBtn, 'Импорт...');
                  const res = await apiCall('importProductsForOwner', { ownerId, products });
                  if (res && res.success){
                    showStatus(`Импортировано: ${res.created}. Обновлено: ${res.updated}. Пропущено: ${res.skipped}.`, 'success');
                    try{ await loadLocalProductsCacheOnly(); }catch(_){ }
                  } else {
                    throw new Error(res && res.error ? res.error : 'Неизвестная ошибка импорта');
                  }
                }catch(e){
                  console.error('Matrix import failed:', e);
                  showStatus(`Ошибка импорта: ${e.message||e}`, 'danger');
                }finally{
                  setLoadingState(false, batchImportBtn);
                }
            };
        }

        disableFilterInteractions(true);
  Promise.resolve().then(function(){ return loadDataForGenericMachineForm(editData, renderSeq); })
    .finally(function(){ disableFilterInteractions(false); });
    }
    
    function updateMachineNameFromTerminalOnForm() {
        const terminalHiddenInput = document.getElementById('formMachineTerminal');
        const machineNameInput = document.getElementById('formMachineName');
        if (terminalHiddenInput && terminalHiddenInput.value && machineNameInput) {
            machineNameInput.value = terminalHiddenInput.value; 
        } else if (machineNameInput) {
            machineNameInput.value = '';
        }
    }

    function resolvePrimaryTidStringForSave() {
        const primaryTidId = document.getElementById('primaryTidId')?.value || '';
        const primaryTidSearchValue = (document.getElementById('primaryTidSearch')?.value || '').trim();
        const currentPrimaryTidValue = (document.getElementById('currentTerminalPrimaryTidValue')?.value || '').trim();
        if (primaryTidId) {
            return allTidsCacheMasterList.find(t => String(t.id) === String(primaryTidId))?.tid || "";
        }
        if (primaryTidSearchValue && currentPrimaryTidValue && primaryTidSearchValue.includes(currentPrimaryTidValue)) {
            return currentPrimaryTidValue;
        }
        return "";
    }

    function resolveReserveTidIdForSave() {
        const reserveTidId = document.getElementById('reserveTidId')?.value || '';
        const reserveTidSearchValue = (document.getElementById('reserveTidSearch')?.value || '').trim();
        const currentReserveTidIdValue = (document.getElementById('currentTerminalReserveTidIdValue')?.value || '').trim();
        if (reserveTidId) return reserveTidId;
        if (reserveTidSearchValue && currentReserveTidIdValue) return currentReserveTidIdValue;
        return '';
    }

    async function loadDataForGenericMachineForm(editData = null, renderSeq = formRenderSeq) {
  __formDataLoading = true;
        if (!isActiveFormRender(renderSeq)) { __formDataLoading = false; return; }
        const token = localStorage.getItem('token'); 
        if (!token) { showStatus("Нужен токен API.", "error"); return; }
        const ownerId = getRequiredOwnerIdForTerminalRequests();

        const formTerminalSearchInput = document.getElementById('formMachineTerminalSearch');
        const formTerminalHiddenInput = document.getElementById('formMachineTerminal');
        const formMachineNameInput = document.getElementById('formMachineName');
        
        setLoadingState(true, null, "Загрузка данных формы...");
        try {
            const isCloning = currentFormMode === 'cloneAndCreate';
            const [terminalsResult, modelsResult, allTidsResult] = await Promise.all([
                apiCall('getTerminals', { ItemsOnPage: 2000, OwnerId: ownerId }), 
                apiCall('getMachineModels', { ItemsOnPage: 1000 }),
                apiCall('getAvailableTIDs', {
                    ItemsOnPage: 2000,
                    OwnerId: ownerId,
                    NotUsedAsPrimary: true,
                    NotUsedAsReserve: true
                }) 
            ]);

            allTerminalsCache = (terminalsResult && terminalsResult.success && Array.isArray(terminalsResult.items)) ? terminalsResult.items : [];
            allTidsCacheMasterList = (allTidsResult && allTidsResult.success && Array.isArray(allTidsResult.items)) ? allTidsResult.items : [];
            availableTidsList = allTidsCacheMasterList.filter(t => t.terminal_ids.length === 0 && t.terminal_ids_reserve.length === 0);
            allMachineModelsCache = (modelsResult && modelsResult.success && Array.isArray(modelsResult.items)) ? modelsResult.items : [];

            if (!isActiveFormRender(renderSeq)) return;

            populateFormTerminalDropdown(''); 
            populateTidDropdown('primaryTidSearch', 'primaryTidId', 'primaryTidDropdownMenu', 'primary');
            populateTidDropdown('reserveTidSearch', 'reserveTidId', 'reserveTidDropdownMenu', 'reserve');
            populateModelDropdown();
            populateMicromarketDropdown();
  __formDataLoading = false;

            if (editData && !isCloning) {
                // REGULAR EDIT MODE: Set values from loaded data
                // Terminal
                if (editData.machine.terminal_id) {
                    const selectedTerminal = allTerminalsCache.find(t => t.id === editData.machine.terminal_id);
                    if (selectedTerminal) {
                        formTerminalSearchInput.value = `ID: ${selectedTerminal.id} (Комментарий: ${selectedTerminal.comment || 'N/A'})`;
                        formTerminalHiddenInput.value = selectedTerminal.id;
                    }
                }
                // TIDs
                if (editData.terminal) { 
                    document.getElementById('currentTerminalPrimaryTidValue').value = editData.terminal.tid || '';
                    document.getElementById('currentTerminalReserveTidIdValue').value = editData.terminal.reserve_tid_id || '';
                    if(editData.terminal.tid) { 
                        const primaryTidObj = allTidsCacheMasterList.find(t => t.tid === editData.terminal.tid);
                        if (primaryTidObj) {
                            document.getElementById('primaryTidSearch').value = `${primaryTidObj.tid} | ${primaryTidObj.bank_name || 'N/A'} (ID: ${primaryTidObj.id})`;
                            document.getElementById('primaryTidId').value = primaryTidObj.id;
                        } else {
                            document.getElementById('primaryTidSearch').value = `${editData.terminal.tid} | Текущий TID`;
                        }
                    }
                    if(editData.terminal.reserve_tid_id) { 
                         const reserveTidObj = allTidsCacheMasterList.find(t => t.id === editData.terminal.reserve_tid_id);
                         if (reserveTidObj) {
                            document.getElementById('reserveTidSearch').value = `${reserveTidObj.tid} | ${reserveTidObj.bank_name || 'N/A'} (ID: ${reserveTidObj.id})`;
                            document.getElementById('reserveTidId').value = reserveTidObj.id;
                        } else {
                            document.getElementById('reserveTidSearch').value = `ID: ${editData.terminal.reserve_tid_id} | Текущий резервный TID`;
                        }
                    }
                }
            }

            if (editData) { // For both EDIT and CLONE, set cloneable properties
                // Model
                const modelId = editData.machine.model_id;
                const selectedModel = allMachineModelsCache.find(m => m.id === modelId);
                document.getElementById('formMachineModelSearch').value = selectedModel ? (selectedModel.name || `Модель ID:${modelId}`) : '';
                document.getElementById('formMachineModel').value = modelId || '';

                // Micromarket
                const isMicromarket = editData.machine.micromarket;
                document.getElementById('formMachineMicromarketSearch').value = isMicromarket ? 'Да' : 'Нет';
                document.getElementById('formMachineMicromarket').value = isMicromarket ? 'true' : 'false';
            }
            
            if (isCloning) { // For CLONE, clear the fields that must be new
                 if(formTerminalSearchInput) formTerminalSearchInput.value = '';
                 if(formTerminalHiddenInput) formTerminalHiddenInput.value = '';
                 if(formMachineNameInput) formMachineNameInput.value = '';
                 const primaryTidSearch = document.getElementById('primaryTidSearch');
                 if(primaryTidSearch) primaryTidSearch.value = '';
                 const primaryTidId = document.getElementById('primaryTidId');
                 if(primaryTidId) primaryTidId.value = '';
                 const reserveTidSearch = document.getElementById('reserveTidSearch');
                 if(reserveTidSearch) reserveTidSearch.value = '';
                 const reserveTidId = document.getElementById('reserveTidId');
                 if(reserveTidId) reserveTidId.value = '';
            } 
            
            if (!editData) { // For pure CREATE from scratch
                // Set defaults for new machine
                const defaultModel = allMachineModelsCache.find(m => m.id === 3081);
                document.getElementById('formMachineModelSearch').value = defaultModel ? defaultModel.name : '';
                document.getElementById('formMachineModel').value = defaultModel ? defaultModel.id : '';
                document.getElementById('formMachineMicromarketSearch').value = 'Нет';
                document.getElementById('formMachineMicromarket').value = 'false';
            }
            
            if (editData && editData.productMatrix && Array.isArray(editData.productMatrix.products)) {
                const tableBody = document.getElementById('formMatrixProductsTableBody');
                tableBody.innerHTML = '';
                (async () => {
                    try { await __loadLocalInventoryForMachine(editData.machine.id); } catch(_){}
                    if (!isActiveFormRender(renderSeq)) return;
                    for (const pInMatrix of editData.productMatrix.products) {
                        if (!isActiveFormRender(renderSeq)) return;
                        let loading = '';
                        try{
                            const key = String(pInMatrix.product_name||'').trim().toLowerCase();
                            let loc = __localInventoryMapByName && __localInventoryMapByName.get(key);
                            // Fallback: preserve quantity by slot if name-based match not found
                            if ((!loc || typeof loc.quantity === 'undefined') && __localInventoryMapBySlot) {
                                loc = __localInventoryMapBySlot.get(Number(pInMatrix.item_id)||0);
                            }
                            if (loc && typeof loc.quantity !== 'undefined') loading = loc.quantity;
                        }catch(_){ }
                        addProductToTable(tableBody, pInMatrix.product_id, pInMatrix.product_name, pInMatrix.item_id, loading, 0);
                    }
                })();
            }
            
            if (currentFormMode === 'create' || (currentFormMode === 'cloneAndCreate' && !formMachineNameInput.value)) { 
                updateMachineNameFromTerminalOnForm();
            }

        } catch (error) { showStatus(`Сбой загрузки данных формы: ${error.message || error}`, "error"); }
        setLoadingState(false);
    }

    function populateFormTerminalDropdown(filterText = "") {
        const menu = document.getElementById('formMachineTerminalDropdownMenu');
        const searchInput = document.getElementById('formMachineTerminalSearch');
        const hiddenInput = document.getElementById('formMachineTerminal');
        const machineNameInput = document.getElementById('formMachineName');
        menu.innerHTML = "";
        if (!Array.isArray(allTerminalsCache) || allTerminalsCache.length === 0) {
            menu.insertAdjacentHTML('beforeend', `<div class="dropdown-item">Загрузка...</div>`);
            ensureFormCachesLoaded().then(() => { try{ menu.innerHTML=''; populateFormTerminalDropdown(filterText); }catch(_){} });
            return;
        }

        const filtered = allTerminalsCache.filter(t => 
            (t.id && String(t.id).includes(filterText)) || 
            (t.tid && String(t.tid).toLowerCase().includes(filterText.toLowerCase())) || 
            (t.comment && t.comment.toLowerCase().includes(filterText.toLowerCase())) 
        );

        if (filtered.length === 0) { 
            menu.insertAdjacentHTML('beforeend', `<div class="dropdown-item no-results">Терминалы не найдены.</div>`); 
        } else {
            filtered.forEach(t => {
                const itemText = `ID: ${t.id} (Комментарий: ${t.comment || 'N/A'})`;
                const div = Object.assign(document.createElement('div'), { className: 'dropdown-item', textContent: itemText });
                div.onclick = () => {
                    searchInput.value = itemText;
                    hiddenInput.value = t.id;
                    machineNameInput.value = t.id; 
                    hideDropdown(menu, searchInput);
                    document.getElementById('primaryTidSearch').value = ''; document.getElementById('primaryTidId').value = '';
                    document.getElementById('reserveTidSearch').value = ''; document.getElementById('reserveTidId').value = '';
                    document.getElementById('currentTerminalPrimaryTidValue').value = t.tid || '';
                    document.getElementById('currentTerminalReserveTidIdValue').value = t.reserve_tid_id || '';
                    populateTidDropdown('primaryTidSearch', 'primaryTidId', 'primaryTidDropdownMenu', 'primary');
                    populateTidDropdown('reserveTidSearch', 'reserveTidId', 'reserveTidDropdownMenu', 'reserve');
                };
                menu.appendChild(div);
            });
        }
    }

    function setupTidDropdown(searchInputId, hiddenInputId, menuId, dropdownBtnId, tidType) {
        const searchInput = document.getElementById(searchInputId);
        const menu = document.getElementById(menuId);
        const dropdownBtn = document.getElementById(dropdownBtnId);

        if (searchInput && menu && dropdownBtn) {
            searchInput.oninput = (e) => populateTidDropdown(searchInputId, hiddenInputId, menuId, tidType, e.target.value.trim());
            searchInput.onfocus = () => { populateTidDropdown(searchInputId, hiddenInputId, menuId, tidType, searchInput.value.trim()); menu.style.display = 'block'; ensurePageScrollForDropdown(true); };
            dropdownBtn.onclick = () => {
                const isExpanded = menu.style.display === 'block';
                if (!isExpanded) { 
                    populateTidDropdown(searchInputId, hiddenInputId, menuId, tidType, ""); // Pass empty string to show all
                }
                toggleDropdown(menu, dropdownBtn);
            };
            document.addEventListener('click', (event) => {
                if (!menu.contains(event.target) && event.target !== searchInput && event.target !== dropdownBtn) {
                    hideDropdown(menu, dropdownBtn);
                }
            });
        }
    }

    function populateTidDropdown(searchInputId, hiddenInputId, menuId, tidType, filterText = "") {
        const menu = document.getElementById(menuId);
        const searchInput = document.getElementById(searchInputId);
        const hiddenInput = document.getElementById(hiddenInputId);
        menu.innerHTML = "";
        if (!Array.isArray(allTidsCacheMasterList) || allTidsCacheMasterList.length === 0) {
            menu.insertAdjacentHTML('beforeend', `<div class="dropdown-item">Загрузка...</div>`);
            ensureFormCachesLoaded().then(() => { try{ menu.innerHTML=''; populateTidDropdown(searchInputId, hiddenInputId, menuId, tidType, filterText); }catch(_){} });
            return;
        }

        const currentTerminalId = parseInt(document.getElementById('formMachineTerminal').value || '0', 10);
        const currentPrimaryTidString = document.getElementById('currentTerminalPrimaryTidValue').value;
        const currentReserveTidIdNum = parseInt(document.getElementById('currentTerminalReserveTidIdValue').value || '0');

        let tidsToDisplay = [...availableTidsList]; 

        // Add currently selected TID to the list if it's not already there
        if (tidType === 'primary' && currentPrimaryTidString) {
            const currentPrimaryTidObj = allTidsCacheMasterList.find(t => t.tid === currentPrimaryTidString);
            if (currentPrimaryTidObj && !tidsToDisplay.some(t => t.id === currentPrimaryTidObj.id)) {
                tidsToDisplay.push(currentPrimaryTidObj);
            }
        } else if (tidType === 'reserve' && currentReserveTidIdNum > 0) {
            const currentReserveTidObj = allTidsCacheMasterList.find(t => t.id === currentReserveTidIdNum);
            if (currentReserveTidObj && !tidsToDisplay.some(t => t.id === currentReserveTidObj.id)) {
                tidsToDisplay.push(currentReserveTidObj);
            }
        }
        
        const selectedOtherTidId = (tidType === 'primary') 
            ? parseInt(document.getElementById('reserveTidId').value || '0', 10) 
            : parseInt(document.getElementById('primaryTidId').value || '0', 10);

        const filteredTids = tidsToDisplay.filter(tid => {
            const textMatch = (tid.tid && tid.tid.toLowerCase().includes(filterText.toLowerCase())) ||
                              (tid.bank_name && tid.bank_name.toLowerCase().includes(filterText.toLowerCase()));
            
            return textMatch && (tid.id !== selectedOtherTidId || selectedOtherTidId === 0);
        });
        
        const clearDiv = Object.assign(document.createElement('div'), { className: 'dropdown-item clear-selection', textContent: '--- Нет (Очистить) ---' });
        clearDiv.onclick = () => {
            searchInput.value = '';
            hiddenInput.value = '';
            hideDropdown(menu, searchInput);
        };
        menu.appendChild(clearDiv);

        if (filteredTids.length === 0) {
            menu.insertAdjacentHTML('beforeend', `<div class="dropdown-item no-results">Свободные TID не найдены.</div>`);
        } else {
            filteredTids.forEach(tid => {
                const itemText = `${tid.tid} | ${tid.bank_name || 'N/A'} (ID: ${tid.id})`;
                const div = Object.assign(document.createElement('div'), { className: 'dropdown-item', textContent: itemText });
                div.onclick = (e) => {
                    e.stopPropagation(); // Prevent event from bubbling up and closing dropdown immediately
                    searchInput.value = itemText;
                    hiddenInput.value = tid.id; 
                    hideDropdown(menu, searchInput);
                };
                menu.appendChild(div);
            });
        }
    }

    function setupModelDropdown() {
        const searchInput = document.getElementById('formMachineModelSearch');
        const menu = document.getElementById('formMachineModelDropdownMenu');
        const dropdownBtn = document.getElementById('formMachineModelDropdownBtn');

        if (searchInput && menu && dropdownBtn) {
            searchInput.onfocus = () => { populateModelDropdown(); menu.style.display = 'block'; };
            dropdownBtn.onclick = () => toggleDropdown(menu, dropdownBtn);
            document.addEventListener('click', (event) => {
                if (!menu.contains(event.target) && event.target !== searchInput && event.target !== dropdownBtn) {
                    hideDropdown(menu, dropdownBtn);
                }
            });
        }
    }

    function populateModelDropdown() {
        const menu = document.getElementById('formMachineModelDropdownMenu');
        const searchInput = document.getElementById('formMachineModelSearch');
        const hiddenInput = document.getElementById('formMachineModel');
        menu.innerHTML = '';
        if (!Array.isArray(allMachineModelsCache) || allMachineModelsCache.length === 0) {
            menu.insertAdjacentHTML('beforeend', `<div class="dropdown-item">Загрузка...</div>`);
            ensureFormCachesLoaded().then(() => { try{ menu.innerHTML=''; populateModelDropdown(); }catch(_){} });
            return;
        }

        allMachineModelsCache.forEach(model => {
            const itemText = model.name || `Модель ID:${model.id}`;
            const div = Object.assign(document.createElement('div'), { className: 'dropdown-item', textContent: itemText });
            div.onclick = () => {
                searchInput.value = itemText;
                hiddenInput.value = model.id;
                hideDropdown(menu, document.getElementById('formMachineModelDropdownBtn'));
            };
            menu.appendChild(div);
        });
    }

    function setupMicromarketDropdown() {
        const searchInput = document.getElementById('formMachineMicromarketSearch');
        const menu = document.getElementById('formMachineMicromarketDropdownMenu');
        const dropdownBtn = document.getElementById('formMachineMicromarketDropdownBtn');

        if (searchInput && menu && dropdownBtn) {
            searchInput.onfocus = () => { populateMicromarketDropdown();
  __formDataLoading = false; menu.style.display = 'block'; };
            dropdownBtn.onclick = () => toggleDropdown(menu, dropdownBtn);
            document.addEventListener('click', (event) => {
                if (!menu.contains(event.target) && event.target !== searchInput && event.target !== dropdownBtn) {
                    hideDropdown(menu, dropdownBtn);
                }
            });
        }
    }

    function populateMicromarketDropdown() {
        const menu = document.getElementById('formMachineMicromarketDropdownMenu');
        const searchInput = document.getElementById('formMachineMicromarketSearch');
        const hiddenInput = document.getElementById('formMachineMicromarket');
        menu.innerHTML = '';

        const options = [{ text: 'Нет', value: 'false' }, { text: 'Да', value: 'true' }];

        options.forEach(opt => {
            const div = Object.assign(document.createElement('div'), { className: 'dropdown-item', textContent: opt.text });
            div.onclick = () => {
                searchInput.value = opt.text;
                hiddenInput.value = opt.value;
                hideDropdown(menu, document.getElementById('formMachineMicromarketDropdownBtn'));
            };
            menu.appendChild(div);
        });
    }
    
    async function handleSaveMachineForm(event, operationType, machineData) {
        event.preventDefault();

        const saveChangesMachineBtn = event.target;
        setLoadingState(true, saveChangesMachineBtn, "Проверка данных...");

        try {
            const token = localStorage.getItem('token');
            if (!token) throw new Error("Токен API не найден.");

            const machineIdForUpdate = (operationType === 'update' && machineData?.machine) ? machineData.machine.id : document.getElementById('editingMachineId').value;
            const productMatrixIdForUpdate = document.getElementById('editingProductMatrixId').value;
            const oldAddressFromHidden = document.getElementById('editingOldMachineAddress').value;

            const address = document.getElementById('formMachineAddress').value.trim();
            const terminalId = parseInt(document.getElementById('formMachineTerminal').value || '0', 10);
            const machineName = document.getElementById('formMachineName').value.trim();
            const modelId = parseInt(document.getElementById('formMachineModel').value || '0', 10);
            const isMicromarket = document.getElementById('formMachineMicromarket').value === 'true';
            const primaryTidId = document.getElementById('primaryTidId').value;
            const reserveTidId = resolveReserveTidIdForSave();
            const primaryTidString = resolvePrimaryTidStringForSave();

            if (!address || !terminalId || !modelId || !machineName) {
                throw new Error("Заполните Адрес, Терминал, Имя Автомата, Модель.");
            }

            // --- NEW: PRODUCT RESOLUTION STEP ---
            setLoadingState(true, saveChangesMachineBtn, "Обработка товаров...");
            const productRows = Array.from(document.getElementById('formMatrixProductsTableBody').querySelectorAll('tr'));
            const resolvedProducts = [];
            let slotsValid = true;
            const slotSet = new Set();

            // Ensure product cache is loaded
            if (!allProductsCache) {
                await loadAllProductsCacheOnly();
            }

            for (const row of productRows) {
                const currentProductName = row.cells[0].querySelector('input[type="text"]').value.trim();
                const originalProductName = row.dataset.originalProductName;
                let currentProductId = parseInt(row.dataset.productId, 10);
                const slotInput = row.cells[2].querySelector('input[type="number"]');
                const slotNumber = slotInput ? parseInt(slotInput.value, 10) : null;
                const loadingInput = row.cells[3].querySelector('input[type="number"]');
                const loading = loadingInput ? parseInt(loadingInput.value, 10) : 0;

                if (!slotNumber || slotNumber < 1) { slotsValid = false; slotInput.style.borderColor = 'red'; }
                else if (slotSet.has(slotNumber)) { slotsValid = false; slotInput.style.borderColor = 'red'; }
                else { slotSet.add(slotNumber); slotInput.style.borderColor = ''; }

                if (currentProductName && currentProductName.toLowerCase() !== originalProductName.toLowerCase()) {
                    const existingProduct = (allProductsCache || []).find(p => p.name.toLowerCase() === currentProductName.toLowerCase());
                    if (existingProduct) {
                        currentProductId = existingProduct.id;
                    } else {
                        showStatus(`Создание нового товара "${currentProductName}"...`, 'info', 0);
                        const ownerId = localStorage.getItem('owner_id');
                        const createResult = await apiCall('createFullProductStack_NEW', {
                            productNameFromUser: currentProductName,
                            ownerId: parseInt(ownerId, 10)
                        });
                        if (createResult.success && createResult.product && createResult.product.id) {
                            showStatus(`Товар "${createResult.product.name}" создан.`, 'success', 3000);
                            currentProductId = createResult.product.vendista_item_id;
                            if (allProductsCache) {
                                allProductsCache.push({ id: currentProductId, name: createResult.product.name, recipe_id: createResult.product.id });
                            }
                        } else {
                            throw new Error(`Не удалось создать новый товар "${currentProductName}": ${createResult.error || 'Неизвестная ошибка'}`);
                        }
                    }
                }
                
                if (!currentProductId) {
                    slotsValid = false;
                    showStatus(`Не удалось определить ID для товара "${currentProductName}" в отсеке ${slotNumber}.`, 'error');
                }

                // Include both item_id (for matrix update) and slot (for local inventory sync)
                resolvedProducts.push({
                    product_id: currentProductId,
                    product_name: currentProductName,
                    item_id: slotNumber,
                    slot: slotNumber,
                    loading: loading
                });
            }

            if (!slotsValid) {
                throw new Error("Исправьте ошибки в таблице товаров (например, дублирующиеся или пустые отсеки).");
            }

            const productAssignmentsForMatrix = resolvedProducts.map(p => ({ product_id: p.product_id, item_id: p.item_id, product_name: p.product_name }));
            const currentMachineProductDataForIngredients = resolvedProducts;

            // --- RESUME ORIGINAL LOGIC ---
            setLoadingState(true, saveChangesMachineBtn, "Сохранение...");
            createdMachineIdForIngredients = null;

            const newMatrixName = address;
            let finalProductMatrixId;
            let oldMatrixIdToDelete = null;
            let shouldHandleMatrix = (operationType === 'create') || (operationType === 'update' && (newMatrixName !== oldAddressFromHidden || !productMatrixIdForUpdate));

            if (shouldHandleMatrix) {
                showStatus("Поиск/создание товарной матрицы...", "info", 0);
                const matrixResult = await apiCall('getOrCreateProductMatrixByName', { name: newMatrixName });
                if (!matrixResult.success || !matrixResult.matrix || !matrixResult.matrix.id) {
                    throw new Error(`Ошибка работы с матрицей: ${matrixResult.error || 'нет item.id'}`);
                }
                finalProductMatrixId = matrixResult.matrix.id;
                showStatus(`Матрица ID ${finalProductMatrixId} (${matrixResult.existed ? 'найдена' : 'создана'}). Обновление состава...`, "info", 0);
                if (operationType === 'update' && newMatrixName !== oldAddressFromHidden && productMatrixIdForUpdate && productMatrixIdForUpdate !== String(finalProductMatrixId)) {
                    oldMatrixIdToDelete = productMatrixIdForUpdate;
                }
            } else {
                finalProductMatrixId = parseInt(productMatrixIdForUpdate);
            }

            showStatus("Обновление товарной матрицы...", "info", 0);
            const updateMatrixPayload = { id: finalProductMatrixId, name: newMatrixName, products: productAssignmentsForMatrix, micromarket: isMicromarket, offset: 0 };
            const updateMatrixResult = await apiCall('updateProductMatrix', updateMatrixPayload);
            if (!updateMatrixResult.success) throw new Error(`Ошибка обновления матрицы: ${updateMatrixResult.error || 'ошибка'}`);

            showStatus("Матрица обновлена. Сохранение автомата...", "info", 0);
            const baseMachinePayload = { name: machineName, model_id: modelId, address, terminal_id: terminalId, product_matrix_id: finalProductMatrixId, micromarket: isMicromarket };
            let machineOpResult;
            if (operationType === 'update') {
                machineOpResult = await apiCall('updateMachine', { ...baseMachinePayload, id: parseInt(machineIdForUpdate) });
            } else {
                machineOpResult = await apiCall('addMachine', { ...baseMachinePayload });
            }

            if (!machineOpResult.success || !machineOpResult.item || !machineOpResult.item.id) {
                throw new Error(`Ошибка сохранения автомата: ${machineOpResult.error || 'Неизвестная ошибка API'}. Детали: ${machineOpResult.details ? JSON.stringify(machineOpResult.details) : 'нет'}`);
            }

            createdMachineIdForIngredients = machineOpResult.item.id;
            const currentTerminalIdForTidUpdate = machineOpResult.item.terminal_id;

            if (currentTerminalIdForTidUpdate) {
                showStatus("Обновление привязки TID к терминалу...", "info", 0, true);
                const terminalDetailsResult = await apiCall('getTerminalById', { id: currentTerminalIdForTidUpdate });
                if (terminalDetailsResult.success && terminalDetailsResult.item) {
                    const terminalUpdatePayload = { ...terminalDetailsResult.item };
                    const fieldsToRemove = ["id", "success", "error", "serial_number", "version", "gsm_operator", "gsm_rssi", "imei", "partner_id", "partner_name", "main_owner_id", "external_server_id", "last_online_time", "last24_hours_online", "last_hour_online", "sber_qrid", "auto_cancel_timeout", "bonus_percent", "bonus_transactions", "qr_discount_percent", "type", "sim_balance", "sim_number", "sim_text", "paid_sim", "division_id", "division_name", "bootloader_version", "success_message", "success_message_timeout", "machine_id", "ping", "disable_firmware_updates", "kassa_id", "generate_eva_dts_report", "min_pay_server", "owner_name", "longitude", "latitude", "color", "sum", "state"];
                    fieldsToRemove.forEach(field => delete terminalUpdatePayload[field]);
                    terminalUpdatePayload.tid = primaryTidString || "";
                    terminalUpdatePayload.processing_id = primaryTidString ? 100 : (terminalDetailsResult.item.processing_id || 0);
                    terminalUpdatePayload.reserve_tid_id = reserveTidId ? parseInt(reserveTidId) : 0;
                    terminalUpdatePayload.comment = address;
                    terminalUpdatePayload.send_cash = true;
                    terminalUpdatePayload.send_cashless = true;
                    const termUpdateRes = await apiCall('updateTerminal', { id: currentTerminalIdForTidUpdate, payload: terminalUpdatePayload });
                    if (termUpdateRes.success) {
                        showStatus("Привязка TID к терминалу обновлена.", "info", 5000, true);
                    } else {
                        showStatus(`Ошибка обновления терминала для TID: ${termUpdateRes.error || 'ошибка'}`, "warning", 8000, true);
                    }
                }
            }

            const opTypeFinal = (operationType === 'update') ? 'обновлен' : 'создан';
            let successMsgFinal = `Автомат "${machineOpResult.item.name}" (ID: ${createdMachineIdForIngredients}) ${opTypeFinal}.`;

            if (currentMachineProductDataForIngredients.length > 0) {
                await handleSaveIngredientsForGenericForm(createdMachineIdForIngredients, currentMachineProductDataForIngredients, false, saveChangesMachineBtn);
                successMsgFinal += " Остатки синхронизированы.";
            }

            showStatus(successMsgFinal, "success", 10000);
            document.getElementById('editingMachineId').value = createdMachineIdForIngredients;
            document.getElementById('editingProductMatrixId').value = finalProductMatrixId;
            document.getElementById('editingOldMachineAddress').value = address;

            if (oldMatrixIdToDelete) {
                await apiCall('deleteProductMatrix', { id: parseInt(oldMatrixIdToDelete) });
            }

            await loadAllMachinesForDropdown(true);
            const freshMachineDetails = await apiCall('getMachineDetailsForView', { machineId: createdMachineIdForIngredients });
            if (freshMachineDetails.success) {
                currentSelectedMachineFullData = freshMachineDetails;
                try {
                  const selInput = document.getElementById('machineSelectDropdownInput');
                  if (selInput && freshMachineDetails.machine) {
                    const label = formatMachineSelectionLabel(freshMachineDetails.machine);
                    selInput.value = label;
                    selInput.dataset.selectedMachineId = String(createdMachineIdForIngredients);
                    try { localStorage.setItem('selectedMachine', JSON.stringify({ id: createdMachineIdForIngredients, terminal_id: freshMachineDetails.machine.terminal_id, text: label })); } catch(_) {}
                    try { updateMachineSelectionUI(); } catch(_) {}
                  }
                } catch(_) {}
            }

            showForm('viewMachine');
            isProductTableModified = false;

        } catch (error) {
            showStatus(`Ошибка сохранения: ${error.message || error}`, "error");
            console.error("Полная ошибка сохранения:", error);
        } finally {
            setLoadingState(false, saveChangesMachineBtn);
        }
    }
    
    async function handleSaveIngredientsForGenericForm(machineId, productDataFromForm, showSuccessMessage = true, loadingButton = null) {
    const token = localStorage.getItem('token');
    const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
    const userId = parseInt(localStorage.getItem('user_id'), 10);
    const terminalInputNode = document.getElementById('formMachineTerminal');
    const terminalIdForSync = terminalInputNode ? parseInt(terminalInputNode.value || '0', 10) : null;

    // Use the passed button or fall back to the specific form button
    const buttonToUpdate = loadingButton || document.getElementById('formSaveIngredientsBtn');

    if (!token || !machineId) {
        if (showSuccessMessage) showStatus("Нет токена или ID автомата для сохранения остатков.", "error");
        return;
    }
    if (productDataFromForm.length === 0) {
        if (showSuccessMessage) showStatus("Нет товаров в матрице для сохранения остатков/вместимости.", "info");
        return;
    }

    const inventoryStateForLocal = productDataFromForm
        .filter(item => Number.isFinite(item?.product_id) && Number.isFinite(item?.slot))
        .map(item => ({
            product_id: parseInt(item.product_id, 10),
            product_name: item.product_name || '',
            slot: parseInt(item.slot, 10),
            loading: Number.isFinite(item.loading) ? item.loading : 0
        }));

    setLoadingState(true, buttonToUpdate, "Синхронизация остатков...");

    try {
        // --- NEW ROBUST LOGIC WITH RETRY ---
        let machineIngredients = [];
        let attempts = 0;
        const maxAttempts = 4; // Try up to 4 times (e.g., 0s, 2s, 4s, 6s)
        let foundIngredients = false;

        while (attempts < maxAttempts && !foundIngredients) {
            if (attempts > 0) {
                await new Promise(resolve => setTimeout(resolve, 2000 * attempts)); // Wait longer each time
                setLoadingState(true, buttonToUpdate, `Синхронизация... (попытка ${attempts + 1})`);
            }
            try {
                // Correct endpoint and param name: backend exposes POST /api/machineIngredients expecting { machineId }
                const result = await apiCall('machineIngredients', { machineId });
                if (result.success && Array.isArray(result.items)) {
                    machineIngredients = result.items;
                    // We consider it a success if we get a response, even if it's empty.
                    // The crucial part is that the API call itself doesn't fail.
                    foundIngredients = true;
                } else {
                    // This case is unlikely if the API call is successful but items are not an array.
                    // We'll treat it as a failed attempt.
                    attempts++;
                }
            } catch (e) {
                console.warn(`Attempt ${attempts + 1} to get ingredients failed:`, e.message);
                attempts++;
            }
        }

        if (!foundIngredients) {
            showStatus("Не удалось получить данные об остатках от Vendista. Остатки будут сохранены только в локальной базе.", "warning", 10000);
            // We still proceed to save to our local DB.
        }

        const ingredientsPayload = { ingredients: [] };
        // Build maps for quick resolution
        try { if (!allProductsCache) await loadAllProductsCacheOnly(); } catch(_) {}
        const productsById = new Map((allProductsCache || []).map(p => [parseInt(p.id,10), p]));
        const productsByName = new Map((allProductsCache || []).filter(p => p && p.name).map(p => [p.name.trim().toLowerCase(), p]));
        const machineIngsByName = new Map((machineIngredients || []).filter(ing => ing && ing.ingredient_name).map(ing => [ing.ingredient_name.trim().toLowerCase(), ing]));
        const recipeCache = new Map();

        async function getIngredientIdFromRecipe(productId) {
            const pid = parseInt(productId, 10);
            if (!pid || Number.isNaN(pid)) return null;
            const prod = productsById.get(pid);
            const rid = prod && prod.recipe_id;
            if (!rid) return null;
            if (recipeCache.has(rid)) return recipeCache.get(rid);
            try {
                const r = await apiCall('getRecipe', { id: rid });
                const recipe = (r && (r.item || r)) || null;
                const rIngs = recipe && (recipe.ingredients || recipe.items) || [];
                const ing0 = Array.isArray(rIngs) ? rIngs[0] : null;
                const iid = ing0 && ing0.ingredient_id ? parseInt(ing0.ingredient_id, 10) : null;
                if (iid && !Number.isNaN(iid)) { recipeCache.set(rid, iid); return iid; }
            } catch(_) {}
            recipeCache.set(rid, null);
            return null;
        }

        // Build payload combining multiple strategies per row
        for (const item of productDataFromForm) {
            const nameLower = (item.product_name || '').trim().toLowerCase();
            const prodId = parseInt(item.product_id, 10) || (productsByName.get(nameLower)?.id ? parseInt(productsByName.get(nameLower).id,10) : null);
            let ingredientId = null;
            let capacityForRow = 0;
            let criticalForRow = 0;

            // 1) Try machine ingredients by name (fast path)
            const mIng = nameLower ? machineIngsByName.get(nameLower) : null;
            if (mIng && mIng.ingredient_id) {
                ingredientId = parseInt(mIng.ingredient_id, 10);
                capacityForRow = Number.isFinite(mIng.capacity) ? mIng.capacity : 0;
                criticalForRow = Number.isFinite(mIng.critical) ? mIng.critical : 0;
            }

            // 2) If still unknown — use product recipe
            if (!ingredientId && prodId) {
                ingredientId = await getIngredientIdFromRecipe(prodId);
            }

            // 3) Last resort — global ingredients by name
            if (!ingredientId && nameLower) {
                try {
                    const ingRes = await apiCall('getIngredients', { ItemsOnPage: 2000 });
                    if (ingRes && ingRes.success && Array.isArray(ingRes.items)) {
                        const rec = ingRes.items.find(x => x && x.name && x.name.trim().toLowerCase() === nameLower);
                        if (rec && rec.id) ingredientId = parseInt(rec.id, 10);
                    }
                } catch(_) {}
            }

            if (ingredientId) {
                ingredientsPayload.ingredients.push({
                    ingredient_id: ingredientId,
                    loading: Number.isFinite(item.loading) ? item.loading : 0,
                    capacity: Number.isFinite(item.capacity) ? item.capacity : capacityForRow,
                    critical: Number.isFinite(item.critical) ? item.critical : criticalForRow
                });
            }
        }

        // Additional fallback: resolve ingredient_id by product recipe if still empty or partial
        try {
            const existingIds = new Set((ingredientsPayload.ingredients || []).map(x => parseInt(x.ingredient_id, 10)));
            if (!allProductsCache) {
                try { await loadAllProductsCacheOnly(); } catch(_) {}
            }
            const productsById = new Map((allProductsCache || []).map(p => [parseInt(p.id,10), p]));
            for (const item of productDataFromForm) {
                const pid = parseInt(item.product_id, 10);
                const prod = productsById.get(pid);
                const rid = prod && prod.recipe_id;
                if (!rid) continue;
                try {
                    const r = await apiCall('getRecipe', { id: rid });
                    const recipe = (r && (r.item || r)) || null;
                    const rIngs = recipe && (recipe.ingredients || recipe.items) || [];
                    const ing0 = rIngs && rIngs[0];
                    if (ing0 && ing0.ingredient_id) {
                        const iid = parseInt(ing0.ingredient_id, 10);
                        if (!Number.isNaN(iid) && !existingIds.has(iid)) {
                            ingredientsPayload.ingredients.push({
                                ingredient_id: iid,
                                loading: Number.isFinite(item.loading) ? item.loading : 0,
                                capacity: Number.isFinite(item.capacity) ? item.capacity : 0,
                                critical: 0
                            });
                            existingIds.add(iid);
                        }
                    }
                } catch(_) { /* ignore */ }
            }
        } catch(_) { /* no-op */ }

        if (ingredientsPayload.ingredients.length > 0) {
            setLoadingState(true, buttonToUpdate, "Сохранение в Vendista...");
            const updateResult = await apiCall('updateMachineIngredients', { id: machineId, ingredientsPayload });
            if (!updateResult.success) {
                // Log error but don't stop the process, local sync is important
                showStatus(`Ошибка сохранения остатков в Vendista: ${updateResult.error || 'Неизвестно'}.`, "warning", 8000);
                console.error("Vendista updateMachineIngredients failed:", updateResult);
            }
        }

        // --- ALWAYS sync to local DB ---
        setLoadingState(true, buttonToUpdate, "Сохранение в лок. базу...");
        await syncInventoryStateToLocalDb({
            ownerId,
            userId,
            machineId: parseInt(machineId, 10),
            terminalId: terminalIdForSync,
            inventoryState: inventoryStateForLocal
        });

        if (showSuccessMessage) {
            showStatus("Остатки успешно синхронизированы.", "success");
        }

        // Refresh data in the background if we are viewing the same machine
        if (machineSelectDropdownInput.dataset.selectedMachineId === String(machineId)) {
            apiCall('getMachineDetailsForView', { token, machineId })
                .then(details => {
                    if (details.success) currentSelectedMachineFullData = details;
                })
                .catch(e => console.warn("Background refresh of machine details failed:", e.message));
        }

    } catch (error) {
        if (showSuccessMessage) showStatus(`Критический сбой при сохранении остатков: ${error.message || error}`, "error");
        console.error("Полная ошибка handleSaveIngredientsForGenericForm:", error);
    } finally {
        setLoadingState(false, buttonToUpdate);
        if (showSuccessMessage) isProductTableModified = false;
    }
}

    
// Global listeners to close/reposition floating product dropdowns on scroll/resize/outside tap
if (!window.__productDropdownGlobalHandlersInstalled) {
  window.__productDropdownGlobalHandlersInstalled = true;
  document.addEventListener('click', function(e){
    const inMenu = e.target.closest('.product-row-dropdown');
    const inBtn = e.target.closest('.dropdown-btn-sm');
    const inInput = e.target.closest('.product-name-input-group');
    if (!inMenu && !inBtn && !inInput) {
      document.querySelectorAll('.product-row-dropdown').forEach(el => { el.classList.remove('show'); el.style.display='none'; });
    }
  }, true);
  const repositionProductDropdowns = function(){
    document.querySelectorAll('.product-row-dropdown.show').forEach(el => {
      if (typeof el.__reposition === 'function') {
        try { el.__reposition(); } catch(_) {}
      }
    });
  };
  window.addEventListener('scroll', repositionProductDropdowns, true);
  document.addEventListener('scroll', repositionProductDropdowns, true);
  window.addEventListener('resize', repositionProductDropdowns);
}
function populateProductDropdownForRow(row, menu, filterText) {
        menu.innerHTML = '';
        const filtered = filterProductsByQuery(allProductsCache || [], filterText, { idFields: ['id'], searchFields: ['name'] });
        
        if (filtered.length === 0) {
            menu.innerHTML = '<div class="dropdown-item-text">Не найдено</div>';
            return;
        }

        filtered.forEach(product => {
            const item = document.createElement('a');
            item.className = 'dropdown-item';
            item.href = '#';
            item.textContent = formatVendistaProductLabel(product);
            item.onclick = (e) => {
                e.preventDefault();
                const searchInput = row.querySelector('input[type="text"]');
                searchInput.value = product.name;
                row.cells[1].textContent = product.id;
                row.dataset.productId = product.id;
                markProductTableModified(); // Добавлено: отслеживать изменение при выборе из списка
                menu.classList.remove('show');
            };
            menu.appendChild(item);
        });
    }

    function loadAndRenderExistingProductsForSelection(targetTableId) {
        const token = localStorage.getItem('token'); 
        if (!token) { showStatus("Токен API не найден.", "error"); closeModal(selectExistingProductModal); return; }
        existingProductListContainer.innerHTML = "<p>Загрузка...</p>"; 
        existingProductSearchInput.value = "";
        try { existingProductSearchInput.focus(); } catch(_) {}
        
        if (allProductsCache) {
            showStatus("Загружен список товаров из кэша.", "success");
            renderExistingProductsForSelectionUI(allProductsCache, targetTableId);
            existingProductSearchInput.oninput = () => {
                const filtered = filterProductsByQuery(allProductsCache || [], existingProductSearchInput.value, { idFields: ['id'], searchFields: ['name'] });
                renderExistingProductsForSelectionUI(filtered, targetTableId);
            };
            return;
        }

        setLoadingState(true, null, "Загрузка товаров...");
        (async () => {
          try {
            const result = await apiCall('getProducts', { ItemsOnPage: 2000 });
            setLoadingState(false);
            if (result && result.success && Array.isArray(result.items)) {
                allProductsCache = result.items; 
                showStatus("Загружен список товаров по API.", "success");
                renderExistingProductsForSelectionUI(allProductsCache, targetTableId);
                existingProductSearchInput.oninput = () => {
                    const filtered = filterProductsByQuery(allProductsCache || [], existingProductSearchInput.value, { idFields: ['id'], searchFields: ['name'] });
                    renderExistingProductsForSelectionUI(filtered, targetTableId);
                };
            } else { 
                existingProductListContainer.innerHTML = `<p style="color:red;">Ошибка: ${result.error || 'Нет данных'}</p>`; 
                showStatus(`Не удалось загрузить список товаров: ${result.error || 'Нет данных'}`, "error");
                return; 
            }
          } catch (error) { 
              setLoadingState(false);
              existingProductListContainer.innerHTML = `<p style="color:red;">Сбой: ${error.message || error}</p>`;
              showStatus(`Сбой загрузки товаров: ${error.message || error}`, "error");
            }
        })();
    }

    function renderExistingProductsForSelectionUI(products, targetTableId) {
        existingProductListContainer.innerHTML = ''; 
        if (products.length === 0) { existingProductListContainer.innerHTML = "<p>Товары не найдены.</p>"; return; }
        const ul = document.createElement('ul'); 
        ul.style.listStyleType = 'none'; ul.style.padding = '0';
        products.forEach(product => { 
            const li = Object.assign(document.createElement('li'), {className: 'dropdown-item', textContent: formatVendistaProductLabel(product)});
            li.onclick = () => { 
                const tableBody = document.getElementById(targetTableId);
                if (tableBody) addProductToTable(tableBody, product.id, product.name); 
                closeModal(selectExistingProductModal); 
            };
            ul.appendChild(li); 
        }); 
        existingProductListContainer.appendChild(ul);
    }

        function addProductToTable(tableBodyElement, productId, productName, slot = '', loading = 0, capacity = 0) {
        if (Array.from(tableBodyElement.rows).find(r => r.dataset.productId === String(productId))) {
            showStatus(`Товар "${productName}" уже добавлен в матрицу.`, "info");
            return;
        }
        const row = tableBodyElement.insertRow();
        row.dataset.productId = productId;
        row.dataset.originalProductName = productName; // Добавлено для отслеживания изменений имени

        const nameCell = row.insertCell();
        const inputGroup = document.createElement('div');
        inputGroup.className = 'input-group product-name-input-group';

        const searchInput = document.createElement('input');
        searchInput.type = 'text';
        searchInput.className = 'form-control form-control-sm';
        searchInput.value = productName;
        searchInput.placeholder = 'Поиск товара...';
        searchInput.oninput = () => {
            markProductTableModified(); // Mark as modified on input
            populateProductDropdownForRow(row, dropdownMenu, searchInput.value);
            positionDropdownMenu();
        };

        const dropdownBtn = document.createElement('div');
        dropdownBtn.className = 'dropdown-btn-sm';

        const dropdownMenu = document.createElement('div');
        dropdownMenu.className = 'dropdown-menu product-row-dropdown';
        dropdownMenu.style.width = '300px';
        dropdownMenu.__anchorInputGroup = inputGroup;
        document.body.appendChild(dropdownMenu);
        const positionDropdownMenu = () => {
            const rect = inputGroup.getBoundingClientRect();
            dropdownMenu.style.position = 'fixed';
            dropdownMenu.style.left = rect.left + 'px';
            dropdownMenu.style.top = (rect.bottom + 4) + 'px';
            dropdownMenu.style.width = rect.width + 'px';
            dropdownMenu.style.maxHeight = Math.max(180, Math.round(window.innerHeight * 0.5)) + 'px';
            dropdownMenu.style.display = 'block';
            dropdownMenu.classList.add('show');
        };
        dropdownMenu.__reposition = positionDropdownMenu;
        const hideDropdownMenu = () => {
            dropdownMenu.classList.remove('show');
            dropdownMenu.style.display = 'none';
        };

        inputGroup.append(searchInput, dropdownBtn);
        nameCell.appendChild(inputGroup);

        dropdownBtn.onclick = (e) => {
            e.preventDefault();
            const isShown = dropdownMenu.classList.contains('show');
            document.querySelectorAll('.product-row-dropdown').forEach(d => { d.classList.remove('show'); d.style.display='none'; });
            if (!isShown) {
                positionDropdownMenu();
                populateProductDropdownForRow(row, dropdownMenu, '');
            }
        };

        searchInput.onfocus = () => {
            populateProductDropdownForRow(row, dropdownMenu, searchInput.value);
            positionDropdownMenu();
        };

        row.insertCell().textContent = productId;
        const slotInput = Object.assign(document.createElement('input'), {type:'number', min:'1', required:true, value:slot, className:'form-control-sm'});
        slotInput.oninput = markProductTableModified; // Mark as modified on input
        const loadingInput = Object.assign(document.createElement('input'), {type:'number', min:'0', value:loading, placeholder:'0', className:'form-control-sm'});
        loadingInput.oninput = markProductTableModified; // Mark as modified on input
        const removeBtn = Object.assign(document.createElement('button'), {type:'button', textContent:'Удалить', className:'btn btn-sm btn-danger'});
        removeBtn.onclick = () => { row.remove(); markProductTableModified(); }; // Mark as modified on remove
        row.insertCell().appendChild(slotInput);
        row.insertCell().appendChild(loadingInput);
        row.insertCell().appendChild(removeBtn);
    }
    
    saveNewProductModalBtn.addEventListener('click', async () => {
        const productNameFromUserInput = newProductNameModalInput.value.trim(); 
        const token = localStorage.getItem('token');
        if (!productNameFromUserInput || !token) { 
            showStatus(!productNameFromUserInput ? "Введите имя товара." : "Нет токена.", "warning"); 
            return; 
        }
        setLoadingState(true, saveNewProductModalBtn, "Сохранение...");
        
        try {
            const ownerId = localStorage.getItem('owner_id');
            const result = await apiCall('createFullProductStack_NEW', { 
                productNameFromUser: productNameFromUserInput,
                ownerId: parseInt(ownerId, 10)
            });
            
            if (result.success && result.product && result.product.id) {
                showStatus(`Товар "${result.product.name}" (ID: ${result.product.id}) успешно создан в системе.`, "success", 10000);
                allProductsCache = null;
                localProductsCache = null; // Reset local cache too
                try { if (currentFormMode === 'warehouse') await loadLocalProductsCacheOnly(); } catch(_) {}
                
                if (currentFormMode === 'create' || currentFormMode === 'edit' || currentFormMode === 'cloneAndCreate') {
                    const targetTableBody = document.getElementById('formMatrixProductsTableBody');
                    if (targetTableBody) addProductToTable(targetTableBody, result.product.vendista_item_id, result.product.name);
                    markProductTableModified(); // Mark as modified when adding new product
                } else if (currentFormMode === 'manageProducts') {
                    loadAndRenderAllProducts(); 
                }
                closeModal(addNewProductModal);
            } else {
                const errorDisplay = `Ошибка создания товара: ${result.error || 'Неизвестно'}. ${result.details ? 'Детали: ' + JSON.stringify(result.details) : ''} ${result.step ? 'Этап: ' + result.step : ''}`;
                showStatus(errorDisplay, "error", 20000);
                console.error("Ошибка createFullProductStack_NEW на клиенте:", result);
            }
        } catch (error) { 
            showStatus(`Сбой при создании товара: ${error.message || error}`, "error"); 
            console.error("Критический сбой createFullProductStack_NEW на клиенте:", error); 
        }
        setLoadingState(false, saveNewProductModalBtn);
    });

    
    

    function handleSaveAsNewMachine() {
        if (!currentSelectedMachineFullData || !currentSelectedMachineFullData.machine) {
            showStatus("Сначала загрузите данные автомата для копирования.", "warning"); return;
        }
        showStatus("Форма 'Сохранить как новый': выберите НОВЫЙ терминал и, при необходимости, измените другие данные.", "info", 10000);

        // Меняем режим
        currentFormMode = 'cloneAndCreate';

        // Обновляем существующую форму вместо ее пересоздания
        document.getElementById('formTitleHeader').textContent = `Клонирование (на основе): ${currentSelectedMachineFullData.machine.name || 'N/A'}`;

        // Очищаем критически важные поля, которые должны быть уникальными
        document.getElementById('editingMachineId').value = ''; 
        document.getElementById('editingProductMatrixId').value = ''; 
        document.getElementById('formMachineTerminal').value = '';
        document.getElementById('formMachineTerminalSearch').value = '';
        document.getElementById('formMachineName').value = '';
        document.getElementById('primaryTidId').value = '';
        document.getElementById('primaryTidSearch').value = '';
        document.getElementById('reserveTidId').value = '';
        document.getElementById('reserveTidSearch').value = '';

        // Меняем кнопки
        document.getElementById('saveChangesMachineBtn').style.display = 'none';
        document.getElementById('saveAsNewMachineBtn').style.display = 'none';
        document.getElementById('createMachineAndMatrixFromFormBtn').style.display = 'inline-block';
        
        // Прокручиваем к началу формы и открываем панель фильтров на мобильном
        mainDisplayArea.scrollIntoView({ behavior: 'smooth' });
        try {
            if (window.matchMedia('(max-width: 767.98px)').matches) {
                var ctl2 = mainDisplayArea.querySelector('.controls:not([data-mobile-filter="exclude"])');
                if (ctl2 && ctl2.dataset && ctl2.dataset.offcanvasId) {
                    var el = document.getElementById(ctl2.dataset.offcanvasId);
                    if (el) { bootstrap.Offcanvas.getOrCreateInstance(el).show(); }
                }
            }
        } catch(e) {}
    }

    async function showAllProductsManagementUI() {
        const prevMode = currentFormMode;
        const fromWarehouse = prevMode === 'warehouse';
        const fromForm = (prevMode === 'edit' || prevMode === 'create' || prevMode === 'cloneAndCreate');
        currentFormMode = 'manageProducts';
        mainDisplayArea.innerHTML = `<div class=\"section-block\" id=\"allProductsManagement\">\n            <div class=\"d-flex justify-content-between align-items-center\">\n                <h2>Управление всеми товарами</h2>\n                ${fromWarehouse ? '<button type=\"button\" id=\"backToWarehouseBtn\" class=\"btn btn-sm btn-secondary\">Назад к складу</button>' : fromForm ? '<button type=\"button\" id=\"backToFormBtn\" class=\"btn btn-sm btn-secondary\">Назад к форме</button>' : ''}\n            </div>\n            <div style=\"margin-bottom:10px; margin-top:10px; display:flex; gap:8px; flex-wrap:wrap;\">\n              <button type=\"button\" id=\"addNewGlobalProductBtn\" class=\"btn btn-sm btn-success\">Создать Новый Товар в Системе</button>\n              <button type=\"button\" id=\"importAllProductsToDbBtn\" class=\"btn btn-sm btn-info\">Импорт в БД</button>\n            </div>\n            <input type=\"text\" id=\"globalProductSearch\" placeholder=\"Поиск товаров...\" style=\"width:100%; margin-bottom:10px; padding:0.4rem;\">\n            <table id=\"allProductsTable\" style=\"width:100%; font-size:0.9em;\"><thead><tr><th>ID</th><th>Наименование</th><th>Recipe ID</th><th>Действия</th></tr></thead>\n            <tbody id=\"allProductsTableBody\"><tr><td colspan=\"4\">Загрузка...</td></tr></tbody></table>\n        </div>`;
        document.getElementById('addNewGlobalProductBtn').onclick = () => { newProductNameModalInput.value = ''; openModal(addNewProductModal); };
        document.getElementById('globalProductSearch').oninput = (e) => {
            const filtered = filterProductsByQuery(allProductsCache || [], e.target.value, { idFields: ['id'], searchFields: ['name'] });
            renderAllProductsTable(filtered);
        };
        const importAllBtn = document.getElementById('importAllProductsToDbBtn');
        if (importAllBtn){
          importAllBtn.onclick = async function(){
            try{
              const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
              if (!ownerId){ showStatus('Owner ID не найден. Войдите заново.', 'error'); return; }
              if (!Array.isArray(__allProductsRendered) || __allProductsRendered.length===0){ showStatus('Нет товаров для импорта.', 'info'); return; }
              const products = __allProductsRendered.map(p => ({ product_id: parseInt(p.id,10), product_name: p.name })).filter(x => Number.isFinite(x.product_id) && x.product_name);
              if (!products.length){ showStatus('Не удалось подготовить список товаров для импорта.', 'warning'); return; }
              setLoadingState(true, importAllBtn, 'Импорт...');
              const res = await apiCall('importProductsForOwner', { ownerId, products });
              if (res && res.success){
                const msg = `Импорт завершен. Создано: ${res.created||0}. Захвачено: ${res.claimed||0}. Обновлено: ${res.updated||0}. Пропущено: ${res.skipped||0}. Конфликтов: ${res.conflict||0}.`;
                showStatus(msg, 'success');
                
                try{ await loadLocalProductsCacheOnly(); }catch(_){ }
              } else {
                throw new Error(res && res.error ? res.error : 'Неизвестная ошибка');
              }
            }catch(e){
              console.error('Import all products failed:', e);
              showStatus(`Ошибка импорта: ${e.message||e}`, 'danger');
            }finally{
              setLoadingState(false, importAllBtn);
            }
          };
        }
        if (fromWarehouse) {
            document.getElementById('backToWarehouseBtn').onclick = renderWarehouseUI;
        } else if (fromForm) {
            const btn = document.getElementById('backToFormBtn');
            if (btn) btn.onclick = () => restoreCreateEditFormState(__creationFormState);
        }
        await loadAndRenderAllProducts(); 
    }

    async function loadAndRenderAllProducts() {
        const tbody = document.getElementById('allProductsTableBody');
        if(tbody) tbody.innerHTML = '<tr><td colspan="4">Загрузка всех товаров...</td></tr>';
        await loadAllProductsCacheOnly();
        renderAllProductsTable(allProductsCache); 
    }

    async function loadAllProductsCacheOnly() {
        const token = localStorage.getItem('token'); 
        if (!token) { 
            showStatus("Токен API не указан", "error"); 
            return; 
        }
        setLoadingState(true, null, "Загрузка всех товаров...");
        try {
            const ownerId = parseInt(localStorage.getItem('owner_id'), 10); 
            if (allProductsCacheOwnerId && allProductsCacheOwnerId !== ownerId) {
                allProductsCache = null;
                rebuildAllProductsIndex([]);
            }
            const result = await apiCall('getProducts', { ItemsOnPage: 2000 }); 
            if (result.success && result.items) {
                allProductsCache = result.items;
                allProductsCacheOwnerId = ownerId;
                rebuildAllProductsIndex(allProductsCache);
            } else {
                showStatus(`Ошибка загрузки всех товаров: ${result.error || 'Нет данных'}`, "error");
            }
        } catch (error) { 
            showStatus(`Сбой загрузки всех товаров: ${error.message || error}`, "error");
        }
        setLoadingState(false);
    }

    // Load local products cache (used by Warehouse UI to ensure productId matches local DB products.id)
    async function loadLocalProductsCacheOnly() {
        try {
            const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
            if (!ownerId) { showStatus('Owner ID не найден. Перезайдите.', 'error'); return; }
            const res = await apiCall('getLocalProducts', { ownerId });
            if (res && res.success && Array.isArray(res.items)) {
                localProductsCache = res.items.filter(item => !item.owner_id || parseInt(item.owner_id, 10) === ownerId);
                localProductsCacheOwnerId = ownerId;
                rebuildLocalProductsIndex(localProductsCache);
                showStatus('Список локальных товаров обновлён.', 'info');
            } else {
                localProductsCache = [];
                rebuildLocalProductsIndex([]);
                showStatus(`Не удалось загрузить локальные товары: ${res && res.error ? res.error : 'Нет данных'}`, 'error');
            }
        } catch (e) {
            localProductsCache = [];
            rebuildLocalProductsIndex([]);
            showStatus(`Ошибка загрузки локальных товаров: ${e.message || e}`, 'error');
        }
    }

    function renderAllProductsTable(productsToRender) {
        try{ __allProductsRendered = Array.isArray(productsToRender) ? productsToRender.slice() : []; }catch(_){ }
        const tbody = document.getElementById('allProductsTableBody');
        tbody.innerHTML = '';
        if (productsToRender.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4">Товары не найдены.</td></tr>';
            return;
        }
        productsToRender.forEach(product => {
            const row = tbody.insertRow();
            row.insertCell().textContent = product.id;
            row.insertCell().textContent = product.name;
            row.insertCell().textContent = product.recipe_id || 'N/A';
            const actionsCell = row.insertCell();
            
            const editBtn = Object.assign(document.createElement('button'), { textContent: 'Ред. Имя', className: 'btn btn-sm btn-warning', style: 'margin-right:5px;' });
            editBtn.onclick = () => openEditProductNameModal(product.id, product.name);
            actionsCell.appendChild(editBtn);

            const deleteBtn = Object.assign(document.createElement('button'), { textContent: 'Удалить', className: 'btn btn-sm btn-danger' });
            deleteBtn.onclick = () => handleDeleteProductCascade(product.id, product.name);
            actionsCell.appendChild(deleteBtn);
        });
    }
    
    function openEditProductNameModal(productId, currentName) {
        editingProductIdModalInput.value = productId;
        editProductNameModalInput.value = currentName;
        openModal(editProductNameModal);
        editProductNameModalInput.focus();
    }

    async function handleSaveEditedProductName() {
        const token = localStorage.getItem('token');
        const productId = editingProductIdModalInput.value;
        const newName = editProductNameModalInput.value.trim();
        if(!token || !productId || !newName) { 
            showStatus("Токен, ID товара и новое имя обязательны.", "warning"); 
            return; 
        }

        setLoadingState(true, saveEditedProductNameBtn, "Обновление имени...");
        try {
            const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
            const result = await apiCall('updateFullProductStackName', { productId: parseInt(productId,10), newProductName: newName, ownerId });
            if (result.success) {
                showStatus(`Имя товара ID ${productId} успешно обновлено на "${(result.item && result.item.name) ? result.item.name : newName}".`, "success");
                allProductsCache = null;
                if(currentFormMode === 'manageProducts') { 
                    loadAndRenderAllProducts();
                } else if (currentSelectedMachineFullData && (currentFormMode === 'edit' || currentFormMode === 'viewMachine')) { 
                    loadAndDisplaySelectedMachineData(); 
                }
                closeModal(editProductNameModal);
            } else {
                showStatus(`Ошибка обновления имени: ${result.error || 'Неизвестно'}. Шаг: ${result.step}`, "error", 10000);
                console.error("Ошибка updateFullProductStackName:", result);
            }
        } catch (error) {showStatus(`Сбой обновления имени: ${error.message}`, "error");}
        setLoadingState(false, saveEditedProductNameBtn);
    }

    async function handleDeleteProductCascade(productId, productName) {
        if (!confirm(`Вы уверены, что хотите удалить товар "${productName}" (ID: ${productId}) и все связанные с ним ингредиенты и рецепты? Это действие необратимо.`)) return;
        const token = localStorage.getItem('token');
        if (!token) { showStatus("Токен API не указан.", "error"); return; }

        setLoadingState(true, null, "Удаление товара...");
        try {
            const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
            const result = await apiCall('deleteProductCascade', { productId, ownerId });
            if (result.success) {
                showStatus(`Товар "${productName}" и связанные сущности успешно удалены.`, "success");
                allProductsCache = allProductsCache.filter(p => p.id != productId); 
                if (currentFormMode === 'manageProducts') {
                     const searchValue = document.getElementById('globalProductSearch')?.value || '';
                     const filtered = filterProductsByQuery(allProductsCache || [], searchValue, { idFields: ['id'], searchFields: ['name'] });
                     renderAllProductsTable(filtered);
                } else if (currentSelectedMachineFullData && (currentFormMode === 'edit' || currentFormMode === 'viewMachine')){
                    loadAndDisplaySelectedMachineData();
                }
            } else {
                showStatus(`Ошибка удаления товара: ${result.error || 'Неизвестно'}`, "error", 10000);
            }
        } catch (error) {showStatus(`Сбой при удалении товара: ${error.message}`, "error");}
        setLoadingState(false);
    }
    
    async function handleDeleteMachine() {
        const machineId = machineSelectDropdownInput.dataset.selectedMachineId;
        const machineData = allMachinesForDropdown.find(m => m.id == machineId); 
        if (!machineId || !machineData) { showStatus("Автомат не выбран.", "warning"); return;}
        const machineName = machineData.name;
        const productMatrixId = machineData.product_matrix_id; 

        if (!confirm(`Вы уверены, что хотите удалить автомат "${machineName}" (ID: ${machineId})?\n\nЭто действие нельзя будет отменить. Связанная товарная матрица (ID: ${productMatrixId || 'не указан'}) также будет удалена, если она существует.`)) return;
        
        const token = localStorage.getItem('token');
        if (!token) { showStatus("Токен API не указан.", "error"); return; }

        setLoadingState(true, deleteSelectedMachineBtn, "Удаление автомата...");
        try {
            const deleteMachineResult = await apiCall('deleteMachine', {id: machineId});
            if(deleteMachineResult.success) {
                showStatus(`Автомат "${machineName}" успешно удален.`, "success", 0); 
                if(productMatrixId){ 
                    showStatus(`Автомат "${machineName}" удален. Удаление связанной матрицы ID ${productMatrixId}...`, "info", 3000);
                    const deleteMatrixResult = await apiCall('deleteProductMatrix', {id: parseInt(productMatrixId)}); 
                    if(deleteMatrixResult.success){
                         showStatus(`Автомат "${machineName}" и связанная матрица ID ${productMatrixId} успешно удалены.`, "success"); 
                    } else {
                         showStatus(`Автомат "${machineName}" удален, но ошибка при удалении матрицы ID ${productMatrixId}: ${deleteMatrixResult.error || 'Неизвестно'}`, "warning");
                    }
                } else {
                     showStatus(`Автомат "${machineName}" успешно удален (без связанной матрицы).`, "success");
                }
                
                machineSelectDropdownInput.value = '';
                delete machineSelectDropdownInput.dataset.selectedMachineId;
                try { localStorage.removeItem('selectedMachine'); } catch(_) {}
                editSelectedMachineBtn.style.display = 'none';
                deleteSelectedMachineBtn.style.display = 'none';
                mainDisplayArea.innerHTML = '<p>Автомат удален. Выберите другой или создайте новый.</p>';
                currentSelectedMachineFullData = null;
                await loadAllMachinesForDropdown(true); 
                await refreshTerminalsCache();
            } else {
                showStatus(`Ошибка удаления автомата: ${deleteMachineResult.error || 'Неизвестно'}`, "error");
            }
        } catch (error) {
            showStatus(`Сбой при удалении автомата: ${error.message}`, "error");
        }
        setLoadingState(false, deleteSelectedMachineBtn);
    }

    if (localStorage.getItem('token')) {
        loadAllMachinesForDropdown(); 
    } else {
        window.location.href = 'login.html';
    }
    
    machineSelectDropdownInput.addEventListener('input', (e) => {
        if (machineSelectDropdownInput.dataset.selectedMachineId) {
            clearMachineSelection({ keepValue: true, skipDropdownHide: true, resetMessage: true });
        }
        populateMachineSelectDropdown(e.target.value.trim());
        machineSelectDropdownMenu.style.display = 'block'; // Show the dropdown on input
        try { ensurePageScrollForDropdown(true, machineSelectDropdownMenu.scrollHeight + 120); } catch(_) {}
    });
    machineSelectDropdownInput.addEventListener('focus', () => { 
        if(machineSelectDropdownMenu.children.length <=1 && allMachinesForDropdown.length > 0) {
            populateMachineSelectDropdown(); 
        }
        machineSelectDropdownMenu.style.display = 'block';
        try { ensurePageScrollForDropdown(true, machineSelectDropdownMenu.scrollHeight + 120); } catch(_) {}
    });
    machineSelectDropdownBtn.addEventListener('click', () => {
        const isExpanded = machineSelectDropdownMenu.style.display === 'block';
        if (!isExpanded) {
            populateMachineSelectDropdown(machineSelectDropdownInput.value.trim());
        }
        toggleDropdown(machineSelectDropdownMenu, machineSelectDropdownBtn);
    });
    document.addEventListener('click', (e) => { 
        if (machineSelectDropdownMenu && !machineSelectDropdownMenu.contains(e.target) && e.target !== machineSelectDropdownInput && e.target !== machineSelectDropdownBtn) {
            hideDropdown(machineSelectDropdownMenu, machineSelectDropdownBtn);
        }
    });

    viewSelectedMachineBtn.onclick = () => { 
        if (viewSelectedMachineBtn.textContent === 'Поступление/Расходы') {
            renderWarehouseUI();
        } else if(machineSelectDropdownInput.dataset.selectedMachineId) {
            showForm('viewMachine'); 
        } else {
            showStatus("Выберите автомат для просмотра.", "warning");
        }
    };

async function saveStockInBtnHandler() {
    const btn = document.getElementById('saveStockInBtn');
    setLoadingState(true, btn, 'Сохранение...');

    try {
        const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
        const userId = parseInt(localStorage.getItem('user_id'), 10);
        const operationDate = document.getElementById('stockInOperationDate').value;

        if (!ownerId || !userId || !operationDate) {
            throw new Error('Не удалось определить ID владельца, пользователя или дату операции.');
        }

        const tableBody = document.querySelector('#stockInTable tbody');
        const rows = Array.from(tableBody.querySelectorAll('tr.stock-in-row'));
        const items = [];
        let totalSum = 0;

        for (const row of rows) {
            const productId = parseInt(row.dataset.productId, 10);
            const quantity = parseInt(row.querySelector('.quantity-input').value, 10) || 0;
            const cost = parseFormattedNumber(row.querySelector('.cost-input').value);
            const comment = row.querySelector('.comment-input').value.trim();

            if (productId && quantity > 0) {
                items.push({ productId, quantity, costPrice: Math.round(cost * 100), comment });
                totalSum += quantity * cost;
            }
        }

        if (items.length === 0) {
            showStatus('Нет данных для сохранения. Добавьте хотя бы один товар с количеством.', 'info');
            return;
        }

        const result = await apiCall('warehouse/stock-in/batch', { ownerId, userId, items, operationDate });

        if (result.success && result.data) {
            const count = result.data.inserted || items.length;
            showStatus(`Успешно сохранено ${count} позиций на сумму ${totalSum.toFixed(2)} руб.`, 'success');
            await loadWarehouseStockSummary(true);
            tableBody.innerHTML = '';
            addStockInRow(); // Add a fresh empty row
            refreshAllWarehouseStockDisplays();
        } else {
            throw new Error(result.error || 'Неизвестная ошибка сервера.');
        }
    } catch (error) {
        showStatus(`Ошибка сохранения поступлений: ${error.message}`, 'error');
        console.error('saveStockInBtnHandler error:', error);
    } finally {
        setLoadingState(false, btn);
    }
}

async function saveExpensesBtnHandler() {
    const btn = document.getElementById('saveExpensesBtn');
    setLoadingState(true, btn, 'Сохранение...');

    try {
        const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
        const userId = parseInt(localStorage.getItem('user_id'), 10);
        const operationDate = document.getElementById('expensesOperationDate').value;

        if (!ownerId || !userId || !operationDate) {
            throw new Error('Не удалось определить ID владельца, пользователя или дату операции.');
        }

        const tableBody = document.querySelector('#expensesTable tbody');
        const rows = Array.from(tableBody.querySelectorAll('tr.expense-row'));
        const expenses = [];
        let totalSum = 0;

        for (const row of rows) {
            const description = row.querySelector('.expense-description').value.trim();
            // Use robust parser that handles spaces and commas (e.g., "100 000,00")
            const amount = parseFormattedNumber(row.querySelector('.expense-amount').value);
            const category = row.querySelector('.expense-category').value.trim();

            if (description && amount > 0) {
                // Store in kopecks (integer)
                expenses.push({ description, amount: Math.round(amount * 100), category });
                totalSum += amount;
            }
        }

        if (expenses.length === 0) {
            showStatus('Нет данных для сохранения. Введите описание и сумму хотя бы для одной строки расхода.', 'info');
            return;
        }

        const result = await apiCall('warehouse/expenses/batch', { ownerId, userId, expenses, operationDate });

        if (result.success && result.data) {
            const count = result.data.insertedCount || expenses.length;
            showStatus(`Успешно сохранено ${count} расходов на сумму ${totalSum.toFixed(2)} руб.`, 'success');
            tableBody.innerHTML = '';
            addExpenseRow(); // Add a fresh empty row
            ensureOneEmptyExpenseRow();
        } else {
            throw new Error(result.error || 'Неизвестная ошибка сервера.');
        }
    } catch (error) {
        showStatus(`Ошибка сохранения расходов: ${error.message}`, 'error');
        console.error('saveExpensesBtnHandler error:', error);
    } finally {
        setLoadingState(false, btn);
    }
}
        function renderWarehouseUI() {
            const today = new Date().toISOString().split('T')[0];
            currentFormMode = 'warehouse';
            mainDisplayArea.innerHTML = `
                <div class="section-block">
                    <h2>Склад и Расходы</h2>
                    <ul class="nav nav-tabs" id="warehouseTab" role="tablist">
                        <li class="nav-item" role="presentation">
                            <button class="nav-link active" id="stock-in-tab" data-bs-toggle="tab" data-bs-target="#stock-in-pane" type="button" role="tab">Поступление на склад</button>
                        </li>
                        <li class="nav-item" role="presentation">
                            <button class="nav-link" id="expenses-tab" data-bs-toggle="tab" data-bs-target="#expenses-pane" type="button" role="tab">Расходы</button>
                        </li>
                        <li class="nav-item" role="presentation">
                            <button class="nav-link" id="write-off-tab" data-bs-toggle="tab" data-bs-target="#write-off-pane" type="button" role="tab">Списания</button>
                        </li>
                    </ul>
                    <div class="tab-content" id="warehouseTabContent">
                        <div class="tab-pane fade show active" id="stock-in-pane" role="tabpanel">
                            <div class="d-flex my-3 gap-2">
                                <button type="button" id="warehouseAddNewProductBtn" class="btn btn-sm btn-primary">Добавить новый товар в справочник</button>
                                <button type="button" id="warehouseManageAllProductsBtn" class="btn btn-sm btn-secondary">Управление всеми товарами</button>
                            </div>
                            <div class="mb-3">
                                <label for="stockInOperationDate" class="form-label">Дата операции:</label>
                                <input type="date" id="stockInOperationDate" class="form-control form-control-sm" value="${today}">
                            </div>
                            <div class="table-responsive">
                                <table class="table table-sm table-bordered" id="stockInTable">
                                    <thead>
                                        <tr>
                                            <th>Наименование</th>
                                            <th>Кол-во</th>
                                            <th>Склад</th>
                                            <th>Себестоимость (за ед.)</th>
                                            <th>Сумма</th>
                                            <th>Комментарий</th>
                                            <th>Действие</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                    </tbody>
                                    <tfoot>
                                        <tr>
                                            <td colspan="4" class="text-end fw-bold">Итого:</td>
                                            <td id="stockInTotalSum" class="fw-bold">0,00</td>
                                            <td colspan="2"></td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                            <button type="button" id="saveStockInBtn" class="btn btn-success mt-3">Сохранить все поступления</button>
                        </div>
                        <div class="tab-pane fade" id="expenses-pane" role="tabpanel">
                            <div class="mb-3">
                                <label for="expensesOperationDate" class="form-label">Дата операции:</label>
                                <input type="date" id="expensesOperationDate" class="form-control form-control-sm" value="${today}">
                            </div>
                            <div class="table-responsive mt-3">
                                <table class="table table-sm table-bordered" id="expensesTable">
                                    <thead>
                                        <tr>
                                            <th>Описание*</th>
                                            <th>Сумма (руб.)*</th>
                                            <th>Категория</th>
                                            <th>Действие</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                    </tbody>
                                    <tfoot>
                                        <tr>
                                            <td class="text-end fw-bold">Итого:</td>
                                            <td id="expensesTotalSum" class="fw-bold">0,00</td>
                                            <td colspan="2"></td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                            <button type="button" id="saveExpensesBtn" class="btn btn-success mt-3">Сохранить все расходы</button>
                        </div>
                        <div class="tab-pane fade" id="write-off-pane" role="tabpanel">
                            <div class="mb-3">
                                <label for="writeOffOperationDate" class="form-label">Дата операции:</label>
                                <input type="date" id="writeOffOperationDate" class="form-control form-control-sm" value="${today}">
                            </div>
                            <div class="table-responsive mt-3">
                                <table class="table table-sm table-bordered" id="writeOffTable">
                                    <thead>
                                        <tr>
                                            <th>Наименование*</th>
                                            <th>Кол-во для списания*</th>
                                            <th>Склад</th>
                                            <th>Причина/Комментарий</th>
                                            <th>Действие</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                    </tbody>
                                </table>
                            </div>
                            <button type="button" id="saveWriteOffsBtn" class="btn btn-warning mt-3">Сохранить все списания</button>
                        </div>
                    </div>
                    <div style="min-height: 30vh;"></div>
                </div>
            `;
            createNewMachineBtn.style.display = 'none';
            editSelectedMachineBtn.style.display = 'none';
            deleteSelectedMachineBtn.style.display = 'none';
            viewSelectedMachineBtn.style.display = 'inline-block';
            viewSelectedMachineBtn.textContent = 'Назад к автомату';
    
            document.getElementById('warehouseAddNewProductBtn').onclick = () => { newProductNameModalInput.value = ''; openModal(addNewProductModal); };
            document.getElementById('warehouseManageAllProductsBtn').onclick = showAllProductsManagementUI;
    
            // For Warehouse UI we need LOCAL product IDs to satisfy FK on stock_log.product_id
            loadLocalProductsCacheOnly()
                .catch(() => {})
                .then(() => loadWarehouseStockSummary(true))
                .catch(() => {})
                .then(() => {
                    addStockInRow();
                    addExpenseRow();
                    ensureOneEmptyExpenseRow();
                    addWriteOffRow();
                    refreshAllWarehouseStockDisplays();
                });
    
            document.getElementById('saveStockInBtn').addEventListener('click', saveStockInBtnHandler);
            document.getElementById('saveExpensesBtn').addEventListener('click', saveExpensesBtnHandler);
            document.getElementById('saveWriteOffsBtn').addEventListener('click', saveWriteOffsBtnHandler);

            document.querySelector('#expensesTable tbody').addEventListener('input', () => { ensureOneEmptyExpenseRow(); updateExpensesTotal(); });
            document.querySelector('#expensesTable tbody').addEventListener('blur', ensureOneEmptyExpenseRow, true);
            document.querySelector('#stockInTable tbody').addEventListener('input', updateStockInTotal);
        }

async function saveWriteOffsBtnHandler() {
    const btn = document.getElementById('saveWriteOffsBtn');
    setLoadingState(true, btn, 'Сохранение...');

    try {
        const ownerId = parseInt(localStorage.getItem('owner_id'), 10);
        const userId = parseInt(localStorage.getItem('user_id'), 10);
        const operationDate = document.getElementById('writeOffOperationDate').value;

        if (!ownerId || !userId || !operationDate) {
            throw new Error('Не удалось определить ID владельца, пользователя или дату операции.');
        }

        const tableBody = document.querySelector('#writeOffTable tbody');
        const rows = Array.from(tableBody.querySelectorAll('tr.write-off-row'));
        const items = [];

        for (const row of rows) {
            const productId = parseInt(row.dataset.productId, 10);
            const quantity = parseFloat(row.querySelector('.quantity-input').value);
            const comment = row.querySelector('.comment-input').value.trim();

            if (productId && quantity > 0) {
                items.push({ productId, quantity, comment });
            }
        }

        if (items.length === 0) {
            showStatus('Нет данных для списания. Добавьте хотя бы один товар с количеством.', 'info');
            return;
        }

        const result = await apiCall('warehouse/write-off', { ownerId, userId, items, operationDate });

        if (result.success && result.data) {
            showStatus(`Успешно списано ${result.data.writtenOffCount} позиций.`, 'success');
            await loadWarehouseStockSummary(true);
            tableBody.innerHTML = '';
            addWriteOffRow(); // Add a fresh empty row
            refreshAllWarehouseStockDisplays();
        } else {
            throw new Error(result.error || 'Неизвестная ошибка сервера.');
        }
    } catch (error) {
        showStatus(`Ошибка списания: ${error.message}`, 'error');
        console.error('saveWriteOffsBtnHandler error:', error);
    } finally {
        setLoadingState(false, btn);
    }
}

function addWriteOffRow() {
    const tableBody = document.querySelector('#writeOffTable tbody');
    if (!tableBody) return;

    const row = tableBody.insertRow();
    row.classList.add('write-off-row');

    const nameCell = row.insertCell();
    const inputGroup = document.createElement('div');
    inputGroup.className = 'input-group product-name-input-group';

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'form-control form-control-sm';
    searchInput.placeholder = 'Поиск или выбор товара...';

    const dropdownBtn = document.createElement('div');
    dropdownBtn.className = 'dropdown-btn-sm';

    const dropdownMenu = document.createElement('div');
    dropdownMenu.className = 'dropdown-menu product-row-dropdown';
    document.body.appendChild(dropdownMenu);

    const positionDropdownMenu = () => {
        const rect = inputGroup.getBoundingClientRect();
        dropdownMenu.style.position = 'fixed';
        dropdownMenu.style.left = rect.left + 'px';
        dropdownMenu.style.top = (rect.bottom + 2) + 'px';
        dropdownMenu.style.width = rect.width + 'px';
        dropdownMenu.style.display = 'block';
        dropdownMenu.classList.add('show');
    };
    dropdownMenu.__anchorInputGroup = inputGroup;
    dropdownMenu.__reposition = positionDropdownMenu;

    const populateAndShow = (filter = '') => {
        populateProductDropdownForStockIn(row, dropdownMenu, filter); // Re-use the same dropdown logic
        positionDropdownMenu();
    };

    searchInput.addEventListener('input', () => populateAndShow(searchInput.value));
    searchInput.addEventListener('focus', () => populateAndShow(searchInput.value));
    dropdownBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isShown = dropdownMenu.classList.contains('show');
        document.querySelectorAll('.product-row-dropdown.show').forEach(d => { d.classList.remove('show'); d.style.display = 'none'; });
        if (!isShown) {
            populateAndShow();
        }
    });

    inputGroup.append(searchInput, dropdownBtn);
    nameCell.appendChild(inputGroup);

    const quantityInput = Object.assign(document.createElement('input'), { type: 'number', className: 'form-control form-control-sm quantity-input', min: '1', placeholder: '0' });
    const commentInput = Object.assign(document.createElement('input'), { type: 'text', className: 'form-control form-control-sm comment-input', placeholder: 'Причина списания' });
    const removeBtn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'X', className: 'btn btn-sm btn-danger remove-write-off-row-btn' });

    const quantityCell = row.insertCell();
    const stockCell = row.insertCell();
    const commentCell = row.insertCell();
    const actionCell = row.insertCell();

    quantityCell.appendChild(quantityInput);
    stockCell.className = 'stock-qty-cell text-center';
    stockCell.textContent = '—';
    commentCell.appendChild(commentInput);
    actionCell.appendChild(removeBtn);

    const handlePotentiallyAddNewRow = () => {
        if (row.isEqualNode(tableBody.lastChild) && (searchInput.value || quantityInput.value)) {
            addWriteOffRow();
        }
    };
    quantityInput.addEventListener('blur', handlePotentiallyAddNewRow);

    removeBtn.addEventListener('click', () => {
        if (tableBody.rows.length > 1) {
            row.remove();
        } else {
            searchInput.value = '';
            quantityInput.value = '';
            commentInput.value = '';
            delete row.dataset.productId;
            refreshWarehouseStockDisplayForRow(row);
        }
        dropdownMenu.remove();
    });
    refreshWarehouseStockDisplayForRow(row);
}
    function addExpenseRow() {
        const tableBody = document.querySelector('#expensesTable tbody');
        if (!tableBody) return;

        const row = tableBody.insertRow();
        row.classList.add('expense-row');

        const descriptionInput = Object.assign(document.createElement('input'), { type: 'text', className: 'form-control form-control-sm expense-description', placeholder: 'Описание расхода' });
        const amountInput = Object.assign(document.createElement('input'), { type: 'text', className: 'form-control form-control-sm expense-amount', placeholder: '0,00' });
        const categoryInput = Object.assign(document.createElement('input'), { type: 'text', className: 'form-control form-control-sm expense-category', placeholder: 'Категория' });
        const removeBtn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'X', className: 'btn btn-sm btn-danger remove-expense-row-btn' });

        row.insertCell().appendChild(descriptionInput);
        row.insertCell().appendChild(amountInput);
        row.insertCell().appendChild(categoryInput);
        row.insertCell().appendChild(removeBtn);

        amountInput.addEventListener('blur', (e) => {
            e.target.value = formatNumberForDisplay(parseFormattedNumber(e.target.value));
        });

        removeBtn.addEventListener('click', () => {
            row.remove();
            ensureOneEmptyExpenseRow();
            updateExpensesTotal();
        });
    }

    function ensureOneEmptyExpenseRow() {
        const tableBody = document.querySelector('#expensesTable tbody');
        if (!tableBody) return;

        const rows = Array.from(tableBody.rows);
        let lastNonEmptyRowIndex = -1;

        for (let i = rows.length - 1; i >= 0; i--) {
            const row = rows[i];
            const descriptionInput = row.querySelector('.expense-description');
            const amountInput = row.querySelector('.expense-amount');
            const categoryInput = row.querySelector('.expense-category');

            const hasData = descriptionInput.value.trim() !== '' || parseFormattedNumber(amountInput.value) > 0 || categoryInput.value.trim() !== '';
            if (hasData) {
                lastNonEmptyRowIndex = i;
                break;
            }
        }

        for (let i = rows.length - 1; i > lastNonEmptyRowIndex + 1; i--) {
            rows[i].remove();
        }

        const currentRows = Array.from(tableBody.rows);
        const lastRow = currentRows[currentRows.length - 1];
        const lastRowHasData = lastRow && (lastRow.querySelector('.expense-description').value.trim() !== '' || parseFormattedNumber(lastRow.querySelector('.expense-amount').value) > 0 || lastRow.querySelector('.expense-category').value.trim() !== '');

        if (!lastRow || lastRowHasData) {
            addExpenseRow();
        }
    }

    function addStockInRow() {
        const tableBody = document.querySelector('#stockInTable tbody');
        if (!tableBody) return;

        const row = tableBody.insertRow();
        row.classList.add('stock-in-row');

        const nameCell = row.insertCell();
        const inputGroup = document.createElement('div');
        inputGroup.className = 'input-group product-name-input-group';

        const searchInput = document.createElement('input');
        searchInput.type = 'text';
        searchInput.className = 'form-control form-control-sm';
        searchInput.placeholder = 'Поиск или выбор товара...';

        const dropdownBtn = document.createElement('div');
        dropdownBtn.className = 'dropdown-btn-sm';

        const dropdownMenu = document.createElement('div');
        dropdownMenu.className = 'dropdown-menu product-row-dropdown';
        document.body.appendChild(dropdownMenu);

        const positionDropdownMenu = () => {
            const rect = inputGroup.getBoundingClientRect();
            dropdownMenu.style.position = 'fixed';
            dropdownMenu.style.left = rect.left + 'px';
            dropdownMenu.style.top = (rect.bottom + 2) + 'px';
            dropdownMenu.style.width = rect.width + 'px';
            dropdownMenu.style.display = 'block';
            dropdownMenu.classList.add('show');
        };
        dropdownMenu.__anchorInputGroup = inputGroup;
        dropdownMenu.__reposition = positionDropdownMenu;

        const populateAndShow = (filter = '') => {
            populateProductDropdownForStockIn(row, dropdownMenu, filter);
            positionDropdownMenu();
        };

        searchInput.addEventListener('input', () => populateAndShow(searchInput.value));
        searchInput.addEventListener('focus', () => populateAndShow(searchInput.value));
        dropdownBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isShown = dropdownMenu.classList.contains('show');
            document.querySelectorAll('.product-row-dropdown.show').forEach(d => { d.classList.remove('show'); d.style.display = 'none'; });
            if (!isShown) {
                populateAndShow();
            }
        });

        inputGroup.append(searchInput, dropdownBtn);
        nameCell.appendChild(inputGroup);

        const cellQty = row.insertCell();
        const cellStock = row.insertCell();
        const cellCost = row.insertCell();
        const cellTotal = row.insertCell();
        const cellComment = row.insertCell();
        const cellAction = row.insertCell();

        const quantityInput = Object.assign(document.createElement('input'), { type: 'number', className: 'form-control form-control-sm quantity-input', min: '1', placeholder: '0' });
        const costInput = Object.assign(document.createElement('input'), { type: 'text', className: 'form-control form-control-sm cost-input', placeholder: '0,00' });
        const commentInput = Object.assign(document.createElement('input'), { type: 'text', className: 'form-control form-control-sm comment-input', placeholder: 'Комментарий' });
        const removeBtn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'X', className: 'btn btn-sm btn-danger remove-stock-row-btn' });

        cellQty.appendChild(quantityInput);
        cellStock.className = 'stock-qty-cell text-center';
        cellStock.textContent = '—';
        cellCost.appendChild(costInput);
        cellTotal.classList.add('row-total-cell');
        cellTotal.textContent = '0,00';
        cellComment.appendChild(commentInput);
        cellAction.appendChild(removeBtn);

        const updateRowTotal = () => {
            const qty = parseFloat(quantityInput.value) || 0;
            const cost = parseFormattedNumber(costInput.value);
            cellTotal.textContent = formatNumberForDisplay(qty * cost);
        };

        quantityInput.addEventListener('input', updateRowTotal);
        costInput.addEventListener('input', updateRowTotal);
        costInput.addEventListener('blur', (e) => {
            e.target.value = formatNumberForDisplay(parseFormattedNumber(e.target.value));
        });

        const handlePotentiallyAddNewRow = () => {
            if (row.isEqualNode(tableBody.lastChild) && (searchInput.value || quantityInput.value || costInput.value)) {
                addStockInRow();
            }
        };
        quantityInput.addEventListener('blur', handlePotentiallyAddNewRow);
        costInput.addEventListener('blur', handlePotentiallyAddNewRow);

        removeBtn.addEventListener('click', () => {
            if (tableBody.rows.length > 1) {
                row.remove();
            } else {
                searchInput.value = '';
                quantityInput.value = '';
                costInput.value = '';
                commentInput.value = '';
                cellTotal.textContent = '0,00';
                delete row.dataset.productId;
                refreshWarehouseStockDisplayForRow(row);
            }
            dropdownMenu.remove();
            updateStockInTotal();
        });
        refreshWarehouseStockDisplayForRow(row);
    }

    function updateStockInTotal() {
        const tableBody = document.querySelector('#stockInTable tbody');
        let total = 0;
        tableBody.querySelectorAll('tr.stock-in-row').forEach(row => {
            const totalCell = row.querySelector('.row-total-cell');
            if (totalCell) {
                total += parseFormattedNumber(totalCell.textContent);
            }
        });
        document.getElementById('stockInTotalSum').textContent = formatNumberForDisplay(total);
    }

    function updateExpensesTotal() {
        const tableBody = document.querySelector('#expensesTable tbody');
        let total = 0;
        tableBody.querySelectorAll('tr.expense-row').forEach(row => {
            const amountInput = row.querySelector('.expense-amount');
            total += parseFormattedNumber(amountInput.value);
        });
        document.getElementById('expensesTotalSum').textContent = formatNumberForDisplay(total);
    }

    function parseFormattedNumber(str) {
        if (typeof str !== 'string') return 0;
        const normalized = str.replace(/\s/g, '').replace(',', '.');
        const number = parseFloat(normalized);
        return isNaN(number) ? 0 : number;
    }

    function formatNumberForDisplay(num) {
        const number = parseFloat(num);
        if (isNaN(number)) return '0,00';
        return number.toLocaleString('ru-RU', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
            useGrouping: true
        });
    }

    function populateProductDropdownForStockIn(row, menu, filterText) {
        menu.innerHTML = '';
        const src = Array.isArray(localProductsCache) ? localProductsCache : [];
        const filtered = filterProductsByQuery(src, filterText, { idFields: ['id', 'vendista_item_id'], searchFields: ['name'] });
        
        if (filtered.length === 0) {
            menu.innerHTML = '<div class="dropdown-item no-results">Не найдено</div>';
            return;
        }

        filtered.forEach(product => {
            const item = document.createElement('div');
            item.className = 'dropdown-item';
            item.textContent = formatLocalProductLabel(product);
            item.onclick = (e) => {
                e.preventDefault();
                const searchInput = row.querySelector('input[type="text"]');
                searchInput.value = product.name;
                searchInput.title = formatLocalProductLabel(product);
                // IMPORTANT: Use LOCAL product ID to satisfy FK in stock_log
                row.dataset.productId = product.id;
                if (product.vendista_item_id) {
                    row.dataset.vendistaProductId = product.vendista_item_id;
                } else {
                    delete row.dataset.vendistaProductId;
                }
                refreshWarehouseStockDisplayForRow(row);
                menu.style.display = 'none';
                menu.classList.remove('show');
                if (row.isEqualNode(row.parentElement.lastChild)) {
                    addStockInRow();
                }
            };
            menu.appendChild(item);
        });
    }

    editSelectedMachineBtn.onclick = () => { 
        if(machineSelectDropdownInput.dataset.selectedMachineId && hasCurrentMachineDetailsForSelectedMachine() && !machineDetailsLoadingForId) {
            showForm('editMachine'); 
            loadAndRenderExistingProductsForSelection('formMatrixProductsTableBody'); // Pre-load products
        } else {
            showStatus("Сначала выберите и просмотрите автомат, чтобы его редактировать.", "warning");
        }
    };
    createNewMachineBtn.onclick = () => showForm('createMachine');
    deleteSelectedMachineBtn.onclick = handleDeleteMachine;
    
    document.getElementById('closeNewProductModalBtn').onclick = () => closeModal(addNewProductModal);
    document.getElementById('cancelNewProductModalBtn').onclick = () => closeModal(addNewProductModal);
    document.getElementById('closeSelectProductModalBtn').onclick = () => closeModal(selectExistingProductModal);
    document.getElementById('cancelSelectProductModalBtn').onclick = () => closeModal(selectExistingProductModal);
    document.getElementById('closeEditProductModalBtn').onclick = () => closeModal(editProductNameModal);
    document.getElementById('cancelEditProductModalBtn').onclick = () => closeModal(editProductNameModal);
    
    saveEditedProductNameBtn.onclick = handleSaveEditedProductName;

    // --- Incassation Feature Logic ---
    window.updateCashStatus = async function(machineId) {
        const cashStatusDiv = document.getElementById('cashStatusDisplay');
        if (!cashStatusDiv) return;
        cashStatusDiv.innerHTML = '<em>Загрузка данных о наличных...</em>';

        try {
            const ownerId = localStorage.getItem('owner_id');
            if (!ownerId) throw new Error('ID владельца не найден');

            const response = await fetch(`/api/incassation/cash-status/${machineId}?ownerId=${ownerId}`);
            const result = await response.json();

            if (!result.success) throw new Error(result.error);

            const {
                lastIncassationTime,
                totalCashInRubles,
                previousIncassationStartTime,
                previousIncassationEndTime,
                previousIncassationCashInRubles
            } = result.data || {};
            const formattedTime = lastIncassationTime ? new Date(lastIncassationTime).toLocaleString('ru-RU') : 'начала времен';
            const formattedCash = totalCashInRubles.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB' });
            const hasPreviousIncassation = Boolean(previousIncassationEndTime) && previousIncassationCashInRubles !== null && previousIncassationCashInRubles !== undefined;
            const previousStartText = previousIncassationStartTime ? new Date(previousIncassationStartTime).toLocaleString('ru-RU') : 'начала времен';
            const previousEndText = previousIncassationEndTime ? new Date(previousIncassationEndTime).toLocaleString('ru-RU') : '';
            const previousCashText = hasPreviousIncassation
                ? Number(previousIncassationCashInRubles).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB' })
                : '';
            const previousLine = hasPreviousIncassation
                ? `Предыдущая инкассация с ${previousStartText} по ${previousEndText}: <span class="badge bg-secondary fs-6">${previousCashText}</span>`
                : 'Предыдущая инкассация: отсутствует';

            cashStatusDiv.innerHTML = `
                <div class="mb-1">${previousLine}</div>
                <div>Наличных в автомате с ${formattedTime}: <span class="badge bg-primary fs-6">${formattedCash}</span></div>
            `;
        } catch (error) {
            cashStatusDiv.innerHTML = `<em style="color: var(--danger-color);">Ошибка загрузки данных о наличных: ${error.message}</em>`;
        }
    }

    mainDisplayArea.addEventListener('click', async (event) => {
        if (event.target.id === 'runIncassationBtn') {
            if (!confirm('Вы уверены, что хотите провести инкассацию? Это действие запишет текущее время как точку отсчета для следующего периода.')) {
                return;
            }

            const machineId = currentSelectedMachineFullData?.machine?.id;
            const terminalId = currentSelectedMachineFullData?.machine?.terminal_id;
            const ownerId = localStorage.getItem('owner_id');
            const userId = localStorage.getItem('user_id');

            if (!machineId || !ownerId) {
                showStatus('Не удалось определить ID автомата или владельца.', 'error');
                return;
            }

            const btn = event.target;
            setLoadingState(true, btn, 'Проведение инкассации...');

            try {
                const result = await apiCall('incassation/record', {
                    machineId: parseInt(machineId, 10),
                    terminalId: terminalId ? parseInt(terminalId, 10) : null,
                    ownerId: parseInt(ownerId, 10),
                    userId: userId ? parseInt(userId, 10) : null
                });

                if (result.id) {
                    showStatus('Инкассация успешно зафиксирована.', 'success');
                    if(window.updateCashStatus) window.updateCashStatus(machineId);
                } else {
                    throw new Error(result.error || 'Не удалось получить подтверждение от сервера.');
                }
            } catch (error) {
                showStatus(`Ошибка инкассации: ${error.message}`, 'error');
            } finally {
                setLoadingState(false, btn);
            }
        }

        const target = event.target.closest('.inv-edit-btn');
        if (!target) return;

        const actionsCell = target.closest('.actions-cell');
        const row = target.closest('tr');
        if (!actionsCell || !row) return;

        const productId = actionsCell.dataset.productId;
        const productName = row.dataset.productNameRaw || row.cells[1].textContent.trim();

        if (!productId) {
            showStatus('Не удалось определить ID товара.', 'warning');
            return;
        }

        __activeProductIdForInv = parseInt(productId, 10);

        const existingPopover = document.getElementById('inv-action-popover');
        if (existingPopover) {
            existingPopover.remove();
        }
        
        if (__currentInvPopAnchor === target) {
            __currentInvPopAnchor = null;
            return;
        }

        __currentInvPopAnchor = target;

        const popover = document.createElement('div');
        popover.id = 'inv-action-popover';
        popover.className = 'inv-action-popover';
        popover.innerHTML = `
            <div class="popover-title">Действия</div>
            <div class="popover-content">
                <button class="btn btn-sm btn-outline-success" id="popover-replenish">
                    <i class="bi bi-plus-circle me-1"></i>Пополнить
                </button>
                <button class="btn btn-sm btn-outline-primary" id="popover-adjust">
                    <i class="bi bi-sliders me-1"></i>Скорректировать
                </button>
            </div>
        `;
        
        document.body.appendChild(popover);
        popover.style.display = 'block'; // Сначала отображаем, чтобы получить его ширину

        const rect = target.getBoundingClientRect();
        const popoverWidth = popover.offsetWidth;
        const maxLeft = Math.max(8, window.innerWidth - popoverWidth - 8);
        const idealLeft = rect.left - popoverWidth + rect.width;
        
        // Позиционируем слева от кнопки, выравнивая по правому краю
        const left = Math.min(Math.max(8, idealLeft), maxLeft);
        popover.style.top = `${rect.bottom + 6}px`;
        popover.style.left = `${left}px`;
        requestAnimationFrame(() => popover.classList.add('show'));

        document.getElementById('popover-replenish').onclick = () => {
            document.getElementById('replenishProductName').textContent = productName;
            document.getElementById('replenishQuantity').value = '';
            openModal(document.getElementById('replenishModal'));
            popover.remove();
            __currentInvPopAnchor = null;
        };

        document.getElementById('popover-adjust').onclick = () => {
            const qtyCell = row.querySelector('.db-qty');
            const currentQty = qtyCell ? qtyCell.textContent.trim() : '';
            document.getElementById('adjustProductName').textContent = productName;
            document.getElementById('actualQuantity').value = currentQty; // Предзаполнение
            document.getElementById('adjustmentReason').value = 'Корректировка'; // Предзаполнение по умолчанию
            openModal(document.getElementById('adjustModal'));
            popover.remove();
            __currentInvPopAnchor = null;
        };

        const outsideClickListener = (e) => {
            if (!popover.contains(e.target) && e.target !== target && !target.contains(e.target)) {
                popover.remove();
                __currentInvPopAnchor = null;
                document.removeEventListener('click', outsideClickListener);
            }
        };
        setTimeout(() => document.addEventListener('click', outsideClickListener), 0);
    });

    const saveReplenishBtn = document.getElementById('saveReplenishBtn_cr');
    if (saveReplenishBtn) {
        saveReplenishBtn.onclick = async () => {
            const quantity = parseInt(document.getElementById('replenishQuantity').value, 10);
            if (!__activeProductIdForInv || !quantity || quantity <= 0) {
                showStatus('Введите корректное количество для пополнения.', 'warning');
                return;
            }

            const payload = {
                ownerId: parseInt(localStorage.getItem('owner_id'), 10),
                userId: parseInt(localStorage.getItem('user_id'), 10),
                machineId: currentSelectedMachineFullData.machine.id,
                productId: __activeProductIdForInv,
                addedQuantity: quantity
            };

            setLoadingState(true, saveReplenishBtn);
            try {
                const result = await apiCall('inventory/replenish', payload);
                if (result.success) {
                    showStatus('Остаток успешно пополнен.', 'success');
                    closeModal(document.getElementById('replenishModal'));
                    const actionCell = document.querySelector(`#machineDisplayTable .actions-cell[data-product-id="${__activeProductIdForInv}"]`);
                    if (actionCell) {
                        const qtyCell = actionCell.closest('tr').querySelector('.db-qty');
                        if (qtyCell) {
                            const currentQty = parseInt(qtyCell.textContent, 10) || 0;
                            qtyCell.textContent = currentQty + quantity;
                        }
                    }
                } else {
                    throw new Error(result.error || 'Неизвестная ошибка');
                }
            } catch (error) {
                showStatus(`Ошибка пополнения: ${error.message}`, 'error');
            } finally {
                setLoadingState(false, saveReplenishBtn);
            }
        };
    }

    const saveAdjustBtn = document.getElementById('saveAdjustBtn_cr');
    if (saveAdjustBtn) {
        saveAdjustBtn.onclick = async () => {
            const actualQuantity = parseInt(document.getElementById('actualQuantity').value, 10);
            const reason = document.getElementById('adjustmentReason').value.trim();
            const actionCell = document.querySelector(`#machineDisplayTable .actions-cell[data-product-id="${__activeProductIdForInv}"]`);
            const row = actionCell ? actionCell.closest('tr') : null;
            const productName = row ? (row.dataset.productNameRaw || row.cells[1].textContent.trim()) : 'Неизвестный товар';
            const qtyCell = row ? row.querySelector('.db-qty') : null;
            const currentQuantity = qtyCell ? (parseInt(qtyCell.textContent, 10) || 0) : 0;
            const quantityChange = actualQuantity - currentQuantity;

            if (!__activeProductIdForInv || isNaN(actualQuantity) || actualQuantity < 0) {
                showStatus('Введите корректное фактическое количество.', 'warning');
                return;
            }

            // --- Формирование подробного описания на клиенте ---
            const machine = currentSelectedMachineFullData.machine || {};
            const machineLabel = (machine.address && machine.address.trim()) || (machine.name && machine.name.trim()) || `Автомат #${machine.id}`;
            const qtyText = `${quantityChange > 0 ? '+' : ''}${quantityChange}шт.`;
            const expenseDescription = `${machineLabel}; ${productName} ${qtyText}`;

            const payload = {
                ownerId: parseInt(localStorage.getItem('owner_id'), 10),
                userId: parseInt(localStorage.getItem('user_id'), 10),
                machineId: machine.id,
                productId: __activeProductIdForInv,
                actualQuantity: actualQuantity,
                reason: reason,
                expenseDescription: expenseDescription // <-- Передаем новое описание
            };

            // --- Подробное логирование ---
            console.groupCollapsed('Сохранение Корректировки');
            console.log('Время:', new Date().toISOString());
            console.log('Полные данные по автомату:', currentSelectedMachineFullData);
            console.log('Отправляемые данные (payload):', payload);
            console.groupEnd();

            setLoadingState(true, saveAdjustBtn);
            try {
                const result = await apiCall('inventory/adjust', payload);
                if (result.success) {
                    showStatus('Остаток успешно скорректирован.', 'success');
                    closeModal(document.getElementById('adjustModal'));
                    if (qtyCell) {
                        qtyCell.textContent = actualQuantity;
                    }
                } else {
                    throw new Error(result.error || 'Неизвестная ошибка');
                }
            } catch (error) {
                showStatus(`Ошибка корректировки: ${error.message}`, 'error');
            } finally {
                setLoadingState(false, saveAdjustBtn);
            }
        };
    }
});


/* save selection to __sm on change */
document.addEventListener('change', function(ev){
  try{
    var el = ev.target && ev.target.closest && ev.target.closest('#machineSelect, select[name="machine"], select[data-machine-select]');
    if(!el) return;
    var val = el.value;
    var found = null;
    var list = (Array.isArray(window.machineListData) ? window.machineListData : []);
    if (list.length){
      found = list.find(function(m){ return String(m.id)===String(val) || String(m.terminal_id)===String(val); });
    }
    if (!found){
      // fallback if select option holds composite text
      var text = (el.options && el.options[el.selectedIndex] && el.options[el.selectedIndex].text) || '';
      if (text && list.length){
        found = list.find(function(m){ return text.indexOf(String(m.id))>=0 || text.indexOf(String(m.terminal_id))>=0; });
      }
    }
    if (found && window.__sm && window.__sm.set){
      window.__sm.set({ id: found.id, terminal_id: found.terminal_id, text: formatMachineSelectionLabel(found) });
    }
  }catch(_){}
}, true);
