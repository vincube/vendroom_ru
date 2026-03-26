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
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', smMaybeClearOnEntry); else smMaybeClearOnEntry();
  window.__sm = {
    get: function(){ try{ var t=sessionStorage.getItem('selectedMachine'); return t?JSON.parse(t):null; }catch(_){ return null; } },
    set: function(obj){ try{ sessionStorage.setItem('selectedMachine', JSON.stringify(obj)); }catch(_){ } try{ localStorage.removeItem('selectedMachine'); }catch(_){ } },
    clear: smClear
  };
})();
const terminalIdInput = document.getElementById('terminalIdInput');
const terminalDropdownBtn = document.getElementById('terminalDropdownBtn');
const terminalClearBtn = document.getElementById('terminalClearBtn');
const machineDropdownMenu = document.getElementById('machineDropdownMenu');
const productInput = document.getElementById('productInput');
const productDropdownBtn = document.getElementById('productDropdownBtn');
const productsDropdownMenu = document.getElementById('productsDropdownMenu');
const issueProductBtn = document.getElementById('issueProductBtn');
const strParameter1Input = document.getElementById('strParameter1Input');
(function(){ try{ var el=document.getElementById('strParameter1Input'); if(!el) return; if (el.tagName==='TEXTAREA' && !el.classList.contains('ts-singleline')) el.classList.add('ts-singleline'); if (!el.placeholder) el.placeholder='Данные...'; if (el.value==null || String(el.value).toLowerCase()==='undefined') el.value=''; ['input','change','blur'].forEach(function(evt){ el.addEventListener(evt,function(){ if(String(el.value).toLowerCase()==='undefined') el.value=''; }); }); window.__setStrParameter1=function(v){ el.value=(v==null||String(v).toLowerCase()==='undefined')?'':v; }; }catch(e){} })();
const sendCommandBtn = document.getElementById('sendCommandBtn');
const updateReportBtn = document.getElementById('updateReportBtn');

const packetFormContainer = document.getElementById('packetFormContainer');
const globalStatusMessage = document.getElementById('globalStatusMessage');
const checkStatusCommandBtn = document.getElementById('checkStatusCommandBtn');

const allMachinesReportContainer = document.getElementById('allMachinesReportContainer');
const saveAllMachinesToCsvBtn = document.getElementById('saveAllMachinesToCsvBtn');


const salesDebugTableContainer = document.getElementById('salesDebugTableContainer');
const salesDebugTableBody = document.querySelector('#salesDebugTable tbody'); 
const commandStatusDisplay = document.getElementById('commandStatusDisplay');


let machineListData = [];
let currentProductMatrix = [];
let originalPacketData = {};
let originalTimestamp = null;
let autoUpdateCounter = 0;
const MAX_AUTO_UPDATE_ATTEMPTS = 5; 
const AUTO_UPDATE_INTERVAL = 3000; 
let autoUpdateTimeoutId = null;
let isFetchingAllMachines = false; 

const NUM_SLOTS = 12;

let salesCheckPollIntervalId = null;
const SALES_CHECK_POLL_TIME_MS = 6000;
const SALES_CHECK_MAX_ATTEMPTS = 5; 
let commandStatusPollIntervalId = null; // status polling for last command
let lastSalesCheckParams = null; // { token, machineId, issuedProductName, timestampBeforeCommand }

function stopAllPolling(){
    try{ if (salesCheckPollIntervalId){ clearInterval(salesCheckPollIntervalId); salesCheckPollIntervalId = null; } }catch(_){ }
    try{ if (commandStatusPollIntervalId){ clearInterval(commandStatusPollIntervalId); commandStatusPollIntervalId = null; } }catch(_){ }
}

 

// --- Вспомогательные функции ---

// --- vFix: normalize machine ids from label like "158906 | Адрес (ID: 38174)" ---
function parseIdsFromLabel(label){
    var terminalId=null, machineId=null;
    if (typeof label !== 'string') return {terminalId:null, machineId:null};
    var s = label.trim(); var pipe = s.indexOf('|');
    if (pipe>-1) terminalId = s.slice(0, pipe).trim();
    else if (/^\d{3,}$/.test(s)) terminalId = s;
    var m = s.match(/\(ID:\s*(\d+)\)/i);
    if (m) machineId = m[1];
    return {terminalId: terminalId, machineId: machineId};
}
function buildDisplayName(m){
    try{
        const tid = (m && (m.terminal_id || m.name)) ? String(m.terminal_id || m.name) : '';
        const addr = (m && m.address) ? String(m.address) : '';
        const mid = (m && m.id!=null) ? String(m.id) : '';
        if (m && typeof m.text === 'string' && m.text.trim()) return m.text;
        let left = tid;
        if (!left){
            const parsed = parseIdsFromLabel(String(m && (m.text || m.name || '')));
            if (parsed.terminalId) left = parsed.terminalId;
        }
        let right = addr;
        const suffix = mid ? ` (ID: ${mid})` : '';
        const core = [left, right].filter(Boolean).join(' | ');
        return core ? (core + suffix) : (mid ? `(ID: ${mid})` : '');
    }catch(_){ return String((m && (m.text || m.name || m.terminal_id || m.id)) || ''); }
}
function normalizeMachine(m){
    if (!m) return m;
    var out = Object.assign({}, m);
    var label = (out.text || out.name || '')+'';
    if (!out.terminal_id){
        var p1 = parseIdsFromLabel(label);
        if (p1.terminalId) out.terminal_id = p1.terminalId;
    }
    if (!out.id){
        var p2 = parseIdsFromLabel(label);
        if (p2.machineId) out.id = p2.machineId;
    }
    if (!out.name) out.name = buildDisplayName(out);
    return out;
}
function hideGlobalStatus() { 
    if (globalStatusMessage.timeoutId) clearTimeout(globalStatusMessage.timeoutId);
    globalStatusMessage.classList.add('hidden');
}
function hideFormStatusMessage() {
    const formStatus = packetFormContainer.querySelector('.status-message-bar');
    if (formStatus) {
        formStatus.remove();
    }
}
function showStatus(message, type = 'info', duration = 5000, keepExisting = false) { 
    if (!keepExisting) {
        hideGlobalStatus(); 
    }
    console.log(`Status (${type}): ${message}`);
    globalStatusMessage.textContent = message;
    globalStatusMessage.className = `status-message-bar alert alert-${type}`;
    globalStatusMessage.classList.remove('hidden');
    if (globalStatusMessage.timeoutId) clearTimeout(globalStatusMessage.timeoutId); 
    if (duration > 0) {
         globalStatusMessage.timeoutId = setTimeout(() => {
            globalStatusMessage.classList.add('hidden');
        }, duration);
    }
}
function setLoadingState(isLoading, buttonElement = null, loadingText = 'Загрузка...') { 
    hideGlobalStatus(); 
    hideFormStatusMessage(); 
    if (buttonElement) {
        buttonElement.disabled = isLoading;
        if (isLoading) {
            buttonElement.dataset.originalText = buttonElement.textContent;
            buttonElement.textContent = loadingText;
        } else if (buttonElement.dataset.originalText) {
            buttonElement.textContent = buttonElement.dataset.originalText;
            delete buttonElement.dataset.originalText;
        }
    }
    document.body.style.cursor = isLoading ? 'wait' : 'default';
}
function formatTime(timeStr) { 
    if (!timeStr) return "неизвестно";
    try {
        const d = new Date(timeStr);
        if (isNaN(d.getTime())) return timeStr;
        if (d.getTime() === 0 || (d.getUTCFullYear() === 1970 && d.getUTCMonth() === 0 && d.getUTCDate() === 1)) {
             if (timeStr.includes("0001-01-01") || timeStr.includes("1970-01-01T00:00:00")) return "неизвестно";
        }
        const z = n => String(n).padStart(2, '0');
        return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
    } catch (e) {
        return timeStr;
    }
}
function toggleDropdown(dropdownMenu, button) { 
    hideGlobalStatus(); hideFormStatusMessage();
    const isExpanded = dropdownMenu.style.display === 'block';
    dropdownMenu.style.display = isExpanded ? 'none' : 'block';
    button.setAttribute('aria-expanded', String(!isExpanded));
}

// --- Command status helpers ---
async function updateCommandStatusDisplay(terminalId) {
    if (!commandStatusDisplay) return;
    if (!terminalId) {
        commandStatusDisplay.textContent = 'Терминал не выбран.';
        commandStatusDisplay.classList.add('hidden');
        return;
    }
    try {
        commandStatusDisplay.textContent = 'Запрос статуса последней команды...';
        commandStatusDisplay.classList.remove('hidden');
        const history = await fetch('/api/management/commandHistory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: localStorage.getItem('token'), terminalId })
        }).then(r => r.json());
        if (history && history.error) throw new Error(history.error);
        const items = (history && history.items) || [];
        const lastCmd = items[0] || null;
        if (lastCmd) {
            const txt = (lastCmd.str_parameter1 || '').length > 20 ? (lastCmd.str_parameter1 || '').slice(0, 17) + '...' : (lastCmd.str_parameter1 || '');
            commandStatusDisplay.textContent = '';
            commandStatusDisplay.className = 'alert status-message-bar';
            const prefix = document.createTextNode('Посл. команда: ');
            const code = document.createElement('code');
            code.textContent = txt;
            const suffix = document.createTextNode(` (${lastCmd.state_name} в ${formatTime(lastCmd.time_created)})`);
            commandStatusDisplay.appendChild(prefix);
            commandStatusDisplay.appendChild(code);
            commandStatusDisplay.appendChild(suffix);
            // Map state coloring: 1=Delivered (success), 4=Error (danger), otherwise info
            if (lastCmd.state === 1) commandStatusDisplay.classList.add('alert-success');
            else if (lastCmd.state === 4) commandStatusDisplay.classList.add('alert-danger');
            else commandStatusDisplay.classList.add('alert-info');
            // Render mini history (latest 5)
            try{
                const block = document.getElementById('commandHistoryBlock');
                const list = document.getElementById('commandHistoryList');
                const toggle = document.getElementById('commandHistoryToggle');
                const icon = document.getElementById('commandHistoryIcon');
                if (block && list){
                    list.innerHTML = '';
                    const max = 5;
                    items.slice(0, max).forEach((cmd) => {
                        const li = document.createElement('li');
                        const param = document.createElement('span');
                        const state = document.createElement('span');
                        const timeline = document.createElement('span');
                        param.className = 'cmd-param';
                        const ptxt = (cmd.str_parameter1 || '');
                        param.textContent = ptxt.length > 28 ? ptxt.slice(0,25)+'...' : (ptxt || '—');
                        state.className = 'cmd-state ' + (cmd.state===1?'success':(cmd.state===4?'error':'info'));
                        state.textContent = cmd.state_name || (cmd.state===1?'Доставлена':(cmd.state===4?'Ошибка':'Отправлена'));
                        const tc = cmd.time_created ? formatTime(cmd.time_created) : '';
                        const td = cmd.time_delivered ? formatTime(cmd.time_delivered) : '';
                        timeline.className = 'cmd-time';
                        timeline.textContent = td ? ('Доставлена ' + td) : (tc ? ('Отправлена ' + tc) : '');
                        li.appendChild(param);
                        li.appendChild(state);
                        if (timeline.textContent) li.appendChild(timeline);
                        list.appendChild(li);
                    });
                    block.classList.remove('hidden');
                    if (toggle && icon){
                        const key='cmdHistOpen';
                        let isOpen = localStorage.getItem(key) === '1';
                        const apply = () => {
                            list.hidden = !isOpen;
                            toggle.setAttribute('aria-expanded', String(isOpen));
                            icon.textContent = isOpen ? '−' : '+';
                        };
                        apply();
                        if (!toggle.__bound){
                            toggle.addEventListener('click', () => {
                                isOpen = !isOpen;
                                localStorage.setItem(key, isOpen ? '1' : '0');
                                apply();
                            });
                            toggle.__bound = true;
                        }
                    }
                }
            }catch(_){ }
        } else {
            commandStatusDisplay.textContent = 'История команд для этого терминала пуста.';
            commandStatusDisplay.className = 'alert alert-info status-message-bar';
            try{ document.getElementById('commandHistoryBlock')?.classList.add('hidden'); }catch(_){ }
        }
    } catch(e) {
        commandStatusDisplay.textContent = `Ошибка получения статуса команды: ${e.message}`;
        commandStatusDisplay.className = 'alert alert-danger status-message-bar';
        try{ document.getElementById('commandHistoryBlock')?.classList.add('hidden'); }catch(_){ }
    }
}

async function monitorCommandStatus(token, terminalId, buttonToUnlock, onCommandFinalized = null) {
    if (commandStatusPollIntervalId) clearInterval(commandStatusPollIntervalId);
    let attempts = 0;
    const maxAttempts = 15; // ~ about 35-40s total
    const interval = 2500;
    commandStatusPollIntervalId = setInterval(async () => {
        try {
            if (attempts++ >= maxAttempts) {
                clearInterval(commandStatusPollIntervalId);
                if (buttonToUnlock) buttonToUnlock.disabled = false;
                await updateCommandStatusDisplay(terminalId);
                return;
            }
            await updateCommandStatusDisplay(terminalId);
            const history = await fetch('/api/management/commandHistory', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token, terminalId })
            }).then(r => r.json());
            if (history && history.items && history.items.length) {
                const lastCmd = history.items[0];
                if (lastCmd.state === 1 || lastCmd.state === 4) {
                    clearInterval(commandStatusPollIntervalId);
                    if (buttonToUnlock) buttonToUnlock.disabled = false;
                    if (typeof onCommandFinalized === 'function') onCommandFinalized();
                }
            }
        } catch(err) {
            // keep polling despite transient errors
            console.warn('command status poll error:', err && err.message || err);
        }
    }, interval);
}
function hideDropdown(dropdownMenu, button) { 
    if (dropdownMenu && button) {
        dropdownMenu.style.display = 'none';
        button.setAttribute('aria-expanded', 'false');
    }
}

// Render sales debug table from any response
function updateSalesDebugTable(salesData){
    try{ salesDebugTableContainer.style.display = 'block'; }catch(_){ }
    try{ salesDebugTableBody.innerHTML = ''; }catch(_){ }
    if (Array.isArray(salesData) && salesData.length > 0) {
        salesData.sort((a, b) => new Date(b.time) - new Date(a.time));
        salesData.forEach(s => {
            const tr = salesDebugTableBody.insertRow();
            const status = getSaleStatus(s.sell_type);
            const statusCell = tr.insertCell();
            statusCell.textContent = status.text;
            statusCell.className = status.className;
            statusCell.title = `Код: ${s.sell_type}`;
            tr.insertCell().textContent = s.item_name || s.product_name || 'N/A';
            tr.insertCell().textContent = s.time ? formatTime(s.time) : 'N/A';
            tr.insertCell().textContent = s.item_price !== undefined ? (s.item_price / 100).toFixed(2) : 'N/A';
            tr.insertCell().textContent = s.quantity || 'N/A';
        });
    } else if (salesData && salesData.error) {
        const tr = salesDebugTableBody.insertRow();
        const td = tr.insertCell();
        td.colSpan = 5;
        td.textContent = `Ошибка API: ${salesData.error}`;
    } else {
        const tr = salesDebugTableBody.insertRow();
        const td = tr.insertCell();
        td.colSpan = 5;
        td.textContent = 'Продаж не найдено в этом запросе.';
    }
}

// One-shot refresh of sales debug table using last known context
async function refreshSalesDebugNow(){
    try{
        if (!lastSalesCheckParams){
            showStatus('Нет контекста для обновления продаж. Выполните команду или начните проверку.', 'warning');
            return;
        }
        const { token, machineId, timestampBeforeCommand } = lastSalesCheckParams;
        const paramsForSalesList = { token, machineId, timestampBeforeCommand };
        showStatus('Обновляю список продаж...', 'info', 1500, true);
        const salesData = await fetch('/api/fetchSalesList', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(paramsForSalesList)
        }).then(r=>r.json());
        updateSalesDebugTable(salesData);
    }catch(e){
        showStatus(`Ошибка обновления продаж: ${e.message}`, 'error');
    }
}



async function loadMachineListFromServer() { 
    hideGlobalStatus(); hideFormStatusMessage();
    const token = localStorage.getItem('token');
    if (!token) {
        showStatus('Токен не найден. Пожалуйста, войдите в систему.', 'error');
        return;
    }

        const cachedList = readMachineListCache();
        if (cachedList) {
            try {
                machineListData = JSON.parse(cachedList);
                if (window.MachineVisibility && window.MachineVisibility.filterMachines) {
                    machineListData = await window.MachineVisibility.filterMachines(machineListData);
                }
                showStatus(`Загружено ${machineListData.length} автоматов из кэша.`, 'success', 2000);
            } catch (e) {
                console.error('Failed to parse machineListCache', e);
                clearMachineListCache(); // Clear invalid cache
                // Continue to fetch from server
            }
            
            if (Array.isArray(machineListData) && machineListData.length > 0) {
                populateMachineDropdown();
                const selectedMachine = (window.__sm && window.__sm.get) ? window.__sm.get() : JSON.parse(localStorage.getItem('selectedMachine'));
                if (selectedMachine && (selectedMachine.id || selectedMachine.terminal_id || selectedMachine.text)) {
                    let machine = null;
                    try {
                        const id = selectedMachine.id != null ? String(selectedMachine.id) : null;
                        const tid = selectedMachine.terminal_id != null ? String(selectedMachine.terminal_id) : null;
                        if (id) machine = machineListData.find(m => String(m.id) === id) || machine;
                        if (!machine && tid) machine = machineListData.find(m => String(m.terminal_id) === tid) || machine;
                        if (!machine && selectedMachine.text) {
                            const m = (selectedMachine.text.match(/ID\\s*:\\s*(\\d+)/i)||[])[1];
                            const t = (selectedMachine.text.match(/^(\\d+)/)||[])[1];
                            if (m) machine = machineListData.find(x => String(x.id) === String(m)) || machine;
                            if (!machine && t) machine = machineListData.find(x => String(x.terminal_id) === String(t)) || machine;
                        }
                    } catch(e) {}
                    if (machine) {
                        selectMachine(machine);
                    } else if (selectedMachine.text) {
                        // Fallback: show full saved label so not just TID
                        const lab = selectedMachine.text;
                        terminalIdInput.value = lab;
                        const ids = parseIdsFromLabel(lab);
                        if (ids.machineId) terminalIdInput.dataset.selectedMachineId = String(ids.machineId);
                        if (ids.terminalId) terminalIdInput.dataset.selectedTerminalId = String(ids.terminalId);
                        terminalIdInput.dataset.selectedTerminalName = lab;
                    }
                }
                return;
            }
        }
    setLoadingState(true, null, "Загрузка списка автоматов...");
    try {
        const response = await fetch('/api/machineList', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token, ownerId: localStorage.getItem('owner_id') })
        });
        const data = await response.json();

        setLoadingState(false, null);
        if (data.error) {
            showStatus(`Ошибка загрузки терминалов: ${data.error}`, 'error');
            machineListData = [];
        } else {
            const arr = Array.isArray(data) ? data : (data && (data.items || data.Items || data.results || data.data)) || [];
            const baseMachineList = arr.map(m => normalizeMachine({
                id: m.id,
                text: m.text,
                name: m.name,
                address: m.address || '',
                product_matrix_id: m.product_matrix_id || '',
                terminal_id: m.terminal_id || m.name || ''
            }));
            writeMachineListCache(baseMachineList); // Save to per-user cache
            machineListData = baseMachineList;
            if (window.MachineVisibility && window.MachineVisibility.filterMachines) {
                machineListData = await window.MachineVisibility.filterMachines(machineListData);
            }
            if (machineListData.length === 0) {
                showStatus('Список терминалов пуст или не загружен.', 'warning');
            } else {
                showStatus(`Загружено ${machineListData.length} автоматов.`, 'success', 2000);
            }
        }
        populateMachineDropdown(terminalIdInput.value.trim());
        const selectedMachine = (window.__sm && window.__sm.get) ? window.__sm.get() : JSON.parse(localStorage.getItem('selectedMachine'));
        if (selectedMachine && (selectedMachine.id || selectedMachine.terminal_id || selectedMachine.text)) {
            let machine = null;
            try {
                const id = selectedMachine.id != null ? String(selectedMachine.id) : null;
                const tid = selectedMachine.terminal_id != null ? String(selectedMachine.terminal_id) : null;
                if (id) machine = machineListData.find(m => String(m.id) === id) || machine;
                if (!machine && tid) machine = machineListData.find(m => String(m.terminal_id) === tid) || machine;
                if (!machine && selectedMachine.text) {
                    const m = (selectedMachine.text.match(/ID\s*:\s*(\d+)/i)||[])[1];
                    const t = (selectedMachine.text.match(/^(\d+)/)||[])[1];
                    if (m) machine = machineListData.find(x => String(x.id) === String(m)) || machine;
                    if (!machine && t) machine = machineListData.find(x => String(x.terminal_id) === String(t)) || machine;
                }
            } catch(e) {}
            if (machine) {
                selectMachine(machine);
            } else if (selectedMachine.text) {
                const lab = selectedMachine.text;
                terminalIdInput.value = lab;
                const ids = parseIdsFromLabel(lab);
                if (ids.machineId) terminalIdInput.dataset.selectedMachineId = String(ids.machineId);
                if (ids.terminalId) terminalIdInput.dataset.selectedTerminalId = String(ids.terminalId);
                terminalIdInput.dataset.selectedTerminalName = lab;
                updateTerminalSelectionUI();
                try{ updateCommandStatusDisplay(terminalIdInput.dataset.selectedTerminalId); }catch(_){ }
            }
        }
    } catch (error) {
        setLoadingState(false, null);
        showStatus(`Сбой при загрузке терминалов: ${error.message}`, 'error');
        machineListData = [];
        populateMachineDropdown(terminalIdInput.value.trim());
    }
}

function selectMachine(m) {

    hideGlobalStatus(); hideFormStatusMessage();
    stopAllPolling();
    m = normalizeMachine(m);
    const disp = buildDisplayName(m);
    terminalIdInput.value = disp;
    terminalIdInput.dataset.selectedTerminalName = disp;
    var termId = m.terminal_id; if (!termId){ var p = parseIdsFromLabel(disp||""); termId = p.terminalId || ""; }
    var machId = m.id; if (!machId){ var p2 = parseIdsFromLabel(disp||""); machId = p2.machineId || ""; }
    terminalIdInput.dataset.selectedMachineId = String(machId||"");
    terminalIdInput.dataset.selectedTerminalId = String(termId||"");
    terminalIdInput.dataset.selectedProductMatrixId = m.product_matrix_id;
    try{
        if (window.__sm && window.__sm.set) window.__sm.set({ id: machId, text: m.name, terminal_id: termId, product_matrix_id: m.product_matrix_id });
        else localStorage.setItem('selectedMachine', JSON.stringify({ id: machId, text: m.name, terminal_id: termId, product_matrix_id: m.product_matrix_id }));
    }catch(e){}
    hideDropdown(machineDropdownMenu, terminalDropdownBtn);
    updateTerminalSelectionUI();
    allMachinesReportContainer.innerHTML = "";
    saveAllMachinesToCsvBtn.style.display = 'none';
    
    // refresh command status line for selected terminal
    try{ updateCommandStatusDisplay(terminalIdInput.dataset.selectedTerminalId); }catch(_){ }
    loadProductMatrixForTerminal(m.product_matrix_id, () => fetchAllDataForTerminal(null, 'api'));

}


function clearTerminalSelection() { 
    hideGlobalStatus(); hideFormStatusMessage();
    stopAllPolling();
    terminalIdInput.value = "";
    delete terminalIdInput.dataset.selectedTerminalName;
    delete terminalIdInput.dataset.selectedMachineId;
    delete terminalIdInput.dataset.selectedTerminalId;
    delete terminalIdInput.dataset.selectedProductMatrixId;
    try{
        if (window.__sm && window.__sm.clear) window.__sm.clear();
        else localStorage.removeItem('selectedMachine');
    }catch(_){}
    currentProductMatrix = [];
    productInput.value = "";
    delete productInput.dataset.itemId;
    packetFormContainer.innerHTML = "<div class='packet-section'><p>Выберите терминал для отображения данных или воспользуйтесь кнопками для пакетных операций.</p></div>";
    originalPacketData = {};
    originalTimestamp = null;
    populateProductsDropdown();
    if (machineDropdownMenu && terminalDropdownBtn) hideDropdown(machineDropdownMenu, terminalDropdownBtn);
    showStatus("Выбор терминала очищен.", "info", 3000); 
    updateTerminalSelectionUI();
    // hide command status when no terminal selected
    try{ updateCommandStatusDisplay(null); }catch(_){ }
}

function populateMachineDropdown(filterText = "") { 
    hideGlobalStatus(); hideFormStatusMessage(); 
    machineDropdownMenu.innerHTML = "";
    const clearDiv = document.createElement('div');
    clearDiv.className = 'dropdown-item clear-selection';
    clearDiv.textContent = '--- Очистить выбор ---';
    clearDiv.onclick = clearTerminalSelection;
    machineDropdownMenu.appendChild(clearDiv);

    const filtered = machineListData.filter(m => {
        const label = buildDisplayName(m) || '';
        return label.toLowerCase().includes((filterText||"").toLowerCase());
    });

    if (filtered.length === 0) {
        const noResultsDiv = document.createElement('div');
        noResultsDiv.className = 'dropdown-item no-results';
        noResultsDiv.textContent = machineListData.length > 0 ? 'Терминалы не найдены по фильтру.' : 'Список терминалов пуст или не загружен.';
        machineDropdownMenu.appendChild(noResultsDiv);
    } else {
        filtered.forEach(m => {
            const div = document.createElement('div');
            div.className = 'dropdown-item';
            const label = buildDisplayName(m);
            div.textContent = label;
            div.dataset.terminalName = label;
            const ids = parseIdsFromLabel(label);
            div.dataset.machineId = m.id || ids.machineId || '';
            div.dataset.terminalId = m.terminal_id || ids.terminalId || '';
            div.dataset.productMatrixId = m.product_matrix_id;
            div.onclick = () => selectMachine(Object.assign({}, m, { name: label, id: div.dataset.machineId || m.id, terminal_id: div.dataset.terminalId || m.terminal_id }));
            machineDropdownMenu.appendChild(div);
        });
    }
}

function updateTerminalSelectionUI(){
    try{
        if (!terminalClearBtn) return;
        const hasSelection = Boolean(terminalIdInput && (terminalIdInput.dataset.selectedMachineId || terminalIdInput.dataset.selectedTerminalId));
        if (hasSelection){ terminalClearBtn.classList.add('visible'); terminalClearBtn.disabled = false; }
        else { terminalClearBtn.classList.remove('visible'); terminalClearBtn.disabled = true; }
    }catch(_){ }
}

function getMachineListCacheKey() {
    const ownerId = String(localStorage.getItem('owner_id') || 'anon_owner');
    const userId = String(localStorage.getItem('user_id') || 'anon_user');
    return `machineListCache:${ownerId}:${userId}`;
}

function readMachineListCache() {
    const scoped = localStorage.getItem(getMachineListCacheKey());
    if (scoped) return scoped;
    // Backward compatibility with old global key.
    return localStorage.getItem('machineListCache');
}

function writeMachineListCache(list) {
    try { localStorage.setItem(getMachineListCacheKey(), JSON.stringify(list)); } catch (_) {}
    // Remove old global key to avoid cross-user data mixing.
    try { localStorage.removeItem('machineListCache'); } catch (_) {}
}

function clearMachineListCache() {
    try { localStorage.removeItem(getMachineListCacheKey()); } catch (_) {}
    try { localStorage.removeItem('machineListCache'); } catch (_) {}
}

function normalizeProductMatrix(products) {
    const source = Array.isArray(products) ? products : [];
    const seen = new Set();
    const normalized = [];

    for (const raw of source) {
        const itemIdRaw = raw && (raw.item_id ?? raw.product_id ?? raw.id);
        const itemIdNum = Number(itemIdRaw);
        if (!Number.isFinite(itemIdNum)) continue;
        const itemId = Math.trunc(itemIdNum);
        const key = String(itemId);
        if (seen.has(key)) continue;
        seen.add(key);

        const productName = String((raw && (raw.product_name ?? raw.name ?? raw.item_name)) || '').trim();
        normalized.push({
            item_id: itemId,
            product_name: productName || `Товар ${itemId}`
        });
    }

    normalized.sort((a, b) => {
        const diff = Number(a.item_id) - Number(b.item_id);
        if (diff !== 0) return diff;
        return a.product_name.localeCompare(b.product_name, 'ru', { sensitivity: 'base', numeric: true });
    });
    return normalized;
}

async function loadProductMatrixForTerminal(productMatrixId, callback) { 
    hideGlobalStatus(); hideFormStatusMessage();
    currentProductMatrix = [];
    productInput.value = "";
    delete productInput.dataset.itemId;
    const token = localStorage.getItem('token');
    // Fallback resolve productMatrixId by selected machine/terminal if missing
    if (!productMatrixId){
        try {
            var selMid = (terminalIdInput && terminalIdInput.dataset && terminalIdInput.dataset.selectedMachineId) ? String(terminalIdInput.dataset.selectedMachineId) : null;
            var selTid = (terminalIdInput && terminalIdInput.dataset && terminalIdInput.dataset.selectedTerminalId) ? String(terminalIdInput.dataset.selectedTerminalId) : null;
            if (Array.isArray(machineListData) && (selMid || selTid)){
                var hit = machineListData.find(x => (selMid && String(x.id)===selMid) || (selTid && String(x.terminal_id)===selTid));
                if (hit && hit.product_matrix_id) productMatrixId = hit.product_matrix_id;
            }
            if (!productMatrixId && token){
                const resp = await fetch('/api/machineList', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({token})});
                if (resp.ok){
                    const listRaw = await resp.json();
                    const list = Array.isArray(listRaw) ? listRaw : (listRaw && (listRaw.items || listRaw.Items || listRaw.results || listRaw.data)) || [];
                    const mm = list.find(x => (selMid && String(x.id)===selMid) || (selTid && String(x.terminal_id)===selTid));
                    if (mm && mm.product_matrix_id) productMatrixId = mm.product_matrix_id;
                }
            }
        }catch(e){}
    }
    if (!productMatrixId || !token) {
        populateProductsDropdown();
        if (callback) callback();
        return;
    }
    setLoadingState(true, null, "Загрузка матрицы...");
    try {
        const response = await fetch('/api/productMatrix', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productMatrixId: productMatrixId, token: token })
        });
        const data = await response.json();

        setLoadingState(false, null);
        if (data.error) {
            showStatus(`Ошибка загрузки матрицы товаров: ${data.error}`, "warning");
            currentProductMatrix = [];
        } else {
            currentProductMatrix = normalizeProductMatrix((data && data.products) || []);
        }
        populateProductsDropdown();
        if (callback) callback();
    } catch (error) {
        setLoadingState(false, null);
        showStatus(`Сбой при загрузке матрицы товаров: ${error.message}`, "error");
        currentProductMatrix = [];
        populateProductsDropdown();
        if (callback) callback();
    }
}
function populateProductsDropdown() { 
    hideGlobalStatus(); hideFormStatusMessage(); 
    productsDropdownMenu.innerHTML = "";
    const productsCount = currentProductMatrix.length;
    productInput.placeholder = productsCount > 0 ? `Выберите товар... (${productsCount})` : 'Выберите товар...';
    if (currentProductMatrix.length === 0) {
        productsDropdownMenu.innerHTML = `<div class='dropdown-item no-results'>Товары не найдены или не загружены для этого автомата.</div>`;
    } else {
        const fragment = document.createDocumentFragment();
        currentProductMatrix.forEach(prod => {
            const div = document.createElement('div');
            div.className = 'dropdown-item';
            div.textContent = `${prod.product_name} (ID: ${prod.item_id})`; 
            div.onclick = () => { 
                hideGlobalStatus(); hideFormStatusMessage();
                productInput.value = prod.product_name;
                productInput.dataset.itemId = prod.item_id; 
                hideDropdown(productsDropdownMenu, productDropdownBtn);
            };
            fragment.appendChild(div);
        });
        productsDropdownMenu.appendChild(fragment);
    }
}
async function waitForPacketDataUpdate(token, terminalId, statusUpdater) { 
    let attempts = 0; const maxAttempts = MAX_AUTO_UPDATE_ATTEMPTS; const interval = AUTO_UPDATE_INTERVAL; statusUpdater(`Ожидание ответа от терминала ${terminalId}... (попытка ${attempts + 1})`); while (attempts < maxAttempts) { try { const packetResp = await fetch('/api/management/updateData', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token, terminalId: terminalId })
    }).then(res => res.json());
    if (packetResp && packetResp.found && packetResp.timestamp) { statusUpdater(`Данные для терминала ${terminalId} получены.`); return packetResp; } else if (packetResp && packetResp.error && packetResp.error.toLowerCase().includes("нет данных журнала пакетов")) { attempts++; statusUpdater(`Ожидание ответа от терминала ${terminalId}... (попытка ${attempts + 1})`); if (attempts >= maxAttempts) break; await new Promise(resolve => setTimeout(resolve, interval)); } else { statusUpdater(`Проблема при ожидании данных для терминала ${terminalId}: ${packetResp.error || 'неожиданный ответ'}`); return packetResp; } } catch (error) { attempts++; statusUpdater(`Сбой при ожидании данных для терминала ${terminalId} (попытка ${attempts + 1}): ${error.message}`); if (attempts >= maxAttempts) { return { error: `Превышено время ожидания данных для терминала ${terminalId}.`, found: false }; } await new Promise(resolve => setTimeout(resolve, interval)); } } statusUpdater(`Таймаут ожидания данных для терминала ${terminalId}.`); return { error: `Таймаут ожидания данных для терминала ${terminalId}.`, found: false };
}
async function fetchAllDataForTerminal(statusToDisplayOnRender = null, source = 'api') { 
    hideGlobalStatus(); hideFormStatusMessage();
    const token = localStorage.getItem('token');
    const terminalId = terminalIdInput.dataset.selectedTerminalId;
    const terminalName = terminalIdInput.dataset.selectedTerminalName;
    const machineId = terminalIdInput.dataset.selectedMachineId;
    const productMatrixId = terminalIdInput.dataset.selectedProductMatrixId;

    if (!token || !terminalId) {
        showStatus("Токен и ID терминала обязательны!", "error");
        packetFormContainer.innerHTML = "<div class='packet-section'><p>Выберите терминал.</p></div>";
        return;
    }
    allMachinesReportContainer.innerHTML = "";
    saveAllMachinesToCsvBtn.style.display = 'none'; 


    if (source === 'api') {
        setLoadingState(true, updateReportBtn);
        let packetLogData;
        try {
            const packetResp = await fetch('/api/management/updateData', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: token, terminalId: terminalId })
            }).then(res => res.json());
            packetLogData = packetResp;

            if (packetResp.error && packetResp.error.toLowerCase().includes("нет данных журнала пакетов")) {
                showStatus("Данные пакета не найдены. Запрашиваю обновление через {zapros}...", "info", 7000);
                const paramsForZapros = getCurrentTerminalParamsForCommand();
                if (paramsForZapros) {
                    paramsForZapros.str_parameter1 = "{zapros}";
                    await fetch('/api/management/sendCommand', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(paramsForZapros)
                    });
                    packetLogData = await waitForPacketDataUpdate(token, terminalId, (statusMsg) => {
                        showStatus(`Запрос для "${terminalName}": ${statusMsg}`, "info", 5000);
                    });
                    if (packetLogData.error || !packetLogData.found) {
                        setLoadingState(false, updateReportBtn);
                        showStatus(`Данные для "${terminalName}" так и не получены: ${packetLogData.error || 'нет данных'}`, "warning");
                        packetFormContainer.innerHTML = `<div class='packet-section'><p>Данные для "${terminalName}" не получены.</p></div>`;
                        return;
                    }
                }
            }

            if (packetLogData.error || !packetLogData.found) {
                setLoadingState(false, updateReportBtn);
                showStatus(packetLogData.error || "Данные пакета не найдены.", packetLogData.error ? "error" : "warning");
                packetFormContainer.innerHTML = `<div class='packet-section'><p style='color:var(--danger-color);'>${packetLogData.error || "Данные пакета не найдены."}</p></div>`;
                originalPacketData = {}; originalTimestamp = null;
                return;
            }

            if (machineId) {
                try {
                    const ownerId = localStorage.getItem('owner_id');
                    const qs = new URLSearchParams({ ownerId: String(ownerId||''), machineId: String(machineId||'') });
                    const overlayResp = await fetch(`/api/inventory/overlay?${qs.toString()}`).then(r=>r.json());

                    setLoadingState(false, updateReportBtn);
                    let overlayData = [];
                    if (overlayResp && overlayResp.success === false) {
                        showStatus(`Ошибка загрузки локальных остатков: ${overlayResp.error}.`, 'warning');
                    } else {
                        overlayData = (overlayResp && overlayResp.items) ? overlayResp.items : [];
                    }
                    const mergedTableRows = mergeAllData(packetLogData, currentProductMatrix, overlayData);
                    renderProductTable(mergedTableRows, packetLogData, statusToDisplayOnRender, 'api');
                    if (!statusToDisplayOnRender) showStatus(`Все данные успешно загружены с API.`, 'success', 3000);
                } catch (overlayErr) {
                    setLoadingState(false, updateReportBtn);
                    showStatus(`Сбой при загрузке локальных остатков: ${overlayErr.message}.`, 'error');
                    const mergedTableRows = mergeAllData(packetLogData, currentProductMatrix, []);
                    renderProductTable(mergedTableRows, packetLogData, statusToDisplayOnRender, 'api');
                }
            } else {
                setLoadingState(false, updateReportBtn);
                showStatus("ID машины не определен, остатки не будут загружены.", "warning");
                const mergedTableRows = mergeAllData(packetLogData, currentProductMatrix, []);
                renderProductTable(mergedTableRows, packetLogData, statusToDisplayOnRender, 'api');
                if (!statusToDisplayOnRender) showStatus(`Все данные успешно загружены с API.`, 'success', 3000);
            }
        } catch (packetErr) {
            setLoadingState(false, updateReportBtn);
            showStatus(`Сбой при загрузке данных пакета: ${packetErr.message}`, "error");
            packetFormContainer.innerHTML = `<div class='packet-section'><p style='color:var(--danger-color);'>Сбой: ${packetErr.message}</p></div>`;
            originalPacketData = {}; originalTimestamp = null;
        }
    }
}
function showSuccessMessageAfterLoad(packetLogResp, ingredResp, source){
    if (packetLogResp.error) return;
    const sourceText = source === 'sheet' ? "из таблицы" : "с API";
    const ingredError = ingredResp && ingredResp.error;

    if (ingredError && ingredError !== "ID машины не определен" && source === 'api') {
        showStatus(`Основные данные ${sourceText} загружены. Остатки не загружены (${ingredError}).`, "info", 3000);
    } else {
        showStatus(`Все данные успешно загружены ${sourceText}.`, "success", 3000);
    }
}
function mergeAllData(packetData, productMatrix, overlayData) { 
    const tableRows = [];
    for (let i = 0; i < NUM_SLOTS; i++) {
        const slotNumber = i + 1;
        const product = productMatrix.find(p => p.item_id === slotNumber);
        let row = {
            slot: slotNumber,
            productName: product ? product.product_name : `Отсек ${slotNumber}`,
            price: (packetData.prices && packetData.prices[i] !== undefined) ? packetData.prices[i] : 0,
            error: (packetData.errors && packetData.errors[i] !== undefined) ? packetData.errors[i] : 0,
            loading: 'N/A', capacity: 'N/A', item_id: slotNumber
        };
        // Overlay from local DB: match by vendista product id or by slot
        if (product && Array.isArray(overlayData) && overlayData.length > 0) {
            let matched = overlayData.find(v => Number(v.vendista_item_id) === Number(product.product_id));
            if (!matched) matched = overlayData.find(v => Number(v.slot) === Number(slotNumber));
            if (matched) {
                if (matched.current_quantity != null) row.loading = matched.current_quantity;
                if (matched.last_correction_qty != null) row.capacity = matched.last_correction_qty;
            }
        }
        tableRows.push(row);
    }
    return tableRows;
}
function renderProductTable(tableRowsData, packetLogCoreData, statusType = null, source = 'api') { 
    packetFormContainer.innerHTML = ''; 
    originalPacketData = {
        prices: packetLogCoreData.prices ? packetLogCoreData.prices.slice() : new Array(NUM_SLOTS).fill(0),
        errors: packetLogCoreData.errors ? packetLogCoreData.errors.slice() : new Array(NUM_SLOTS).fill(0),
        allowed_errors: packetLogCoreData.allowed_errors,
        uart_speed: packetLogCoreData.uart_speed
    };
    originalTimestamp = packetLogCoreData.timestamp;

    const currentDataTimeStr = formatTime(packetLogCoreData.timestamp);
    const sourceText = source === 'sheet' ? ' (из Таблицы)' : ' (с API)';
    
    let formHtml = `<form id="packetEditForm" class="packet-section">
`;
    let statusMsgHtml = '';
    if (statusType === "updated") {
        statusMsgHtml = `<div class="status-message-bar success">✅ Изменения на сервере подтверждены (данные обновлены до ${currentDataTimeStr}${sourceText}).</div>`;
    } else if (statusType === "not-updated") {
        statusMsgHtml = `<div class="status-message-bar warning">⚠️ Данные на сервере не изменились (время данных: ${currentDataTimeStr}${sourceText}). Отображаются актуальные серверные данные.</div>`;
    }
    if (statusMsgHtml) formHtml += statusMsgHtml;

    formHtml += `<div class="table-responsive"><table id="productDataTable" class="table table-sm table-hover w-100 align-middle" style="table-layout:fixed"><thead><tr><th>Отсек</th><th>Наименование</th><th>Цена (руб)</th><th>Ошибка</th><th>Остаток</th><th>Вместимость</th><th>% Остатка</th></tr></thead><tbody>
`;
    
    const displayRows = source === 'sheet' && packetLogCoreData.sheetRowData ? packetLogCoreData.sheetRowData : tableRowsData;

    displayRows.forEach((row, index) => {
        let percentage = 0; let displayText = 'N/A';
        const loadingNum = parseFloat(row.loading);
        const capacityNum = parseFloat(row.capacity);
        if (!isNaN(loadingNum) && !isNaN(capacityNum) && capacityNum > 0) {
            percentage = Math.max(0, Math.min(100, (loadingNum / capacityNum) * 100));
            displayText = Math.round(percentage) + '%';
        } else if (!isNaN(loadingNum) && !isNaN(capacityNum) && capacityNum === 0 && loadingNum === 0) {
            percentage = 0; displayText = '0%';
        }
        const priceForInput = (packetLogCoreData.prices && packetLogCoreData.prices[index] !== undefined) ? packetLogCoreData.prices[index] : (row.price || 0);
        const errorForInput = (packetLogCoreData.errors && packetLogCoreData.errors[index] !== undefined) ? packetLogCoreData.errors[index] : (row.error || 0);

        formHtml += `<tr>
                        <td>${row.slot}</td>
                        <td>${row.productName}</td>
                        <td><input type="number" name="price_${index}" value="${priceForInput}" min="0"></td>
                        <td><input type="number" name="error_${index}" value="${errorForInput}" min="0"></td>
                        <td>${row.loading}</td>
                        <td>${row.capacity}</td>
                        <td> <div class="progress-bar-container"><div class="progress-bar-fill" style="width: ${percentage.toFixed(2)}%;">${displayText}</div></div></td>
                     </tr>`;
    });
    formHtml += `</tbody></table></div>`;
    formHtml += `<div class="other-params-container">
                    <label for="allowed_errors">Допустимых ошибок: <input type="number" id="allowed_errors" name="allowed_errors" value="${packetLogCoreData.allowed_errors !== null ? packetLogCoreData.allowed_errors : 0}" min="0"></label>
                    <label for="uart_speed">Скорость UART: <input type="number" id="uart_speed" name="uart_speed" value="${packetLogCoreData.uart_speed !== null ? packetLogCoreData.uart_speed : 0}" min="0"></label>
                 </div>`;
    formHtml += `<div class="packet-footer">
                    <div class="packet-time">Время данных на форме: ${currentDataTimeStr}${sourceText}</div>
                    <button type="submit" id="savePacketParamsBtn" class="btn btn-success action-btn">Сформировать и отправить параметры</button>
                 </div></form>`;
    packetFormContainer.innerHTML = formHtml;

    const saveButton = document.getElementById('savePacketParamsBtn');
    if (saveButton) { 
        document.getElementById('packetEditForm').addEventListener('submit', (event) => {
            event.preventDefault();
            hideGlobalStatus(); hideFormStatusMessage(); 
            handleSavePacketParams(saveButton);
        });
    }
    
    if (source === 'api' && !statusType) { 
    } else { 
        clearTimeout(autoUpdateTimeoutId); 
    }
}
function renderReadOnlyProductTable(tableRowsData, machineNameForTitle = null, machineAddress = null) { 
    let tableHtml = `<div class="table-responsive"><table class="product-table-readonly table table-sm table-hover w-100 align-middle" style="table-layout:fixed"><thead><tr><th>Отсек</th><th>Наименование</th><th>Цена (руб)</th><th>Ошибка</th><th>Остаток</th><th>Вместимость</th><th>% Остатка</th></tr></thead><tbody>`;
    
    const filteredRows = tableRowsData.filter(row => !(row.productName && /^Отсек \d+$/.test(row.productName.trim())));

    if (filteredRows.length === 0) {
        tableHtml += `<tr><td colspan="7" style="text-align:center; color: grey;">Нет активных товаров для отображения.</td></tr>`;
    } else {
        filteredRows.forEach(row => {
            let percentage = 0; let displayText = 'N/A';
            const loadingNum = parseFloat(row.loading);
            const capacityNum = parseFloat(row.capacity);
            if (!isNaN(loadingNum) && !isNaN(capacityNum) && capacityNum > 0) {
                percentage = Math.max(0, Math.min(100, (loadingNum / capacityNum) * 100));
                displayText = Math.round(percentage) + '%';
            } else if (!isNaN(loadingNum) && !isNaN(capacityNum) && capacityNum === 0 && loadingNum === 0) {
                percentage = 0; displayText = '0%';
            }
            tableHtml += `<tr>
                            <td>${row.slot}</td>
                            <td>${row.productName}</td>
                            <td>${row.price}</td>
                            <td>${row.error}</td>
                            <td>${row.loading}</td>
                            <td>${row.capacity}</td>
                            <td><div class="progress-bar-container" style="height: 18px;"><div class="progress-bar-fill" style="width: ${percentage.toFixed(2)}%; font-size:0.75em;">${displayText}</div></div></td>
                          </tr>`;
        });
    }
    tableHtml += `</tbody></table></div>`;
    return tableHtml;
}
function startAutoUpdateCheck() { 
    autoUpdateCounter = 0;
    clearTimeout(autoUpdateTimeoutId);
    showStatus("Проверка обновления данных на сервере...", "info", (MAX_AUTO_UPDATE_ATTEMPTS + 1) * AUTO_UPDATE_INTERVAL, false); 

    function attemptUpdateCheck() {
        autoUpdateCounter++;
        if (autoUpdateCounter > MAX_AUTO_UPDATE_ATTEMPTS) {
            fetchAllDataForTerminal("not-updated", 'api'); 
            return;
        }
        const token = localStorage.getItem('token');
        const terminalId = terminalIdInput.dataset.selectedTerminalId;
        if (!token || !terminalId) {
            showStatus("Автообновление остановлено: выберите терминал.", "info", 3000);
            return;
        }
        fetch('/api/management/updateData', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token, terminalId: terminalId })
        }).then(res => res.json())
            .then(response => {
                if (response.error || !response.found) {
                    if (autoUpdateCounter < MAX_AUTO_UPDATE_ATTEMPTS) autoUpdateTimeoutId = setTimeout(attemptUpdateCheck, AUTO_UPDATE_INTERVAL);
                    else fetchAllDataForTerminal("not-updated", 'api');
                    return;
                }
                if (response.timestamp && response.timestamp !== originalTimestamp) {
                     fetchAllDataForTerminal("updated", 'api'); 
                } else if (autoUpdateCounter < MAX_AUTO_UPDATE_ATTEMPTS) {
                    autoUpdateTimeoutId = setTimeout(attemptUpdateCheck, AUTO_UPDATE_INTERVAL);
                } else {
                    fetchAllDataForTerminal("not-updated", 'api');
                }
            })
            .catch(error => {
                if (autoUpdateCounter < MAX_AUTO_UPDATE_ATTEMPTS) autoUpdateTimeoutId = setTimeout(attemptUpdateCheck, AUTO_UPDATE_INTERVAL);
                else fetchAllDataForTerminal("not-updated", 'api');
            });
    }
    autoUpdateTimeoutId = setTimeout(attemptUpdateCheck, AUTO_UPDATE_INTERVAL);
}
function handleSavePacketParams(saveButton) { 
    const form = document.getElementById("packetEditForm"); if (!form || !originalPacketData || !originalPacketData.prices) { showStatus("Нет исходных данных для сравнения.", "warning"); return; } const formData = new FormData(form); let resultArr = []; for (let i = 0; i < NUM_SLOTS; i++) { const newPrice = Number(formData.get(`price_${i}`)); if (newPrice !== (originalPacketData.prices[i] || 0)) resultArr.push(`p${i + 1}=${newPrice}`); const newError = Number(formData.get(`error_${i}`)); if (newError !== (originalPacketData.errors[i] || 0)) resultArr.push(`b${i + 1}=${newError}`); } const allowedErrorsVal = Number(formData.get("allowed_errors")); if (allowedErrorsVal !== (originalPacketData.allowed_errors !== null ? originalPacketData.allowed_errors : 0) ) resultArr.push(`bm=${allowedErrorsVal}`); const resultStr = "{" + resultArr.join(";") + (resultArr.length > 0 ? ";" : "") + "}"; strParameter1Input.value = resultStr; const paramsForCommand = getCurrentTerminalParamsForCommand(); if(!paramsForCommand) return; paramsForCommand.str_parameter1 = resultStr; sendCommandAndMonitor(paramsForCommand, saveButton, "Команда с параметрами отправлена. Ожидание обновления данных...", null); 
}
function getCurrentTerminalParamsForCommand() { 
    const token = localStorage.getItem('token');
    const terminalId = terminalIdInput.dataset.selectedTerminalId;
    if (!token || !terminalId) {
        showStatus('Токен и ID терминала обязательны для команды!', 'error');
        return null;
    }
    // Default command for terminal commands: 73 with parameter1=1
    return { token: token, terminalId: terminalId, commandId: 73, parameter1: 1 };
}

function formatVendistaDateTimeForClient(date) { 
  const year = date.getFullYear();
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const seconds = date.getSeconds().toString().padStart(2, '0');
  const milliseconds = date.getMilliseconds().toString().padStart(3, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}.${milliseconds}`;
}

async function sendCommandAndMonitor(commandParams, buttonElement, baseSuccessMessage, postPacketLogUpdateCallback = null) { 
    hideGlobalStatus(); hideFormStatusMessage();
    setLoadingState(true, buttonElement);
    let timestampBeforeCommandSend = new Date().toISOString(); 

    try {
        const response = await fetch('/api/management/sendCommand', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(commandParams)
        }).then(res => res.json());

        setLoadingState(false, buttonElement);
        if (response.error) {
            showStatus(`Ошибка команды: ${response.error}`, 'error');
        } else if (response.status && response.status !== 200 && response.status !== 202) {
            showStatus(`Ошибка команды на сервере: ${response.status} - ${response.body}`, 'error');
        } else {
            showStatus(baseSuccessMessage, 'success', 0, false); 
            startAutoUpdateCheck(); 

            // Start command status polling and trigger sales confirmation when finalized
            const terminalId = commandParams.terminalId;
            const tokenForSales = commandParams.token;
            const issuedProductName = productInput.value;
            monitorCommandStatus(tokenForSales, terminalId, buttonElement, () => {
                if (postPacketLogUpdateCallback) {
                    const numericMachineId = terminalIdInput.dataset.selectedMachineId;
                    if (numericMachineId && issuedProductName && tokenForSales) {
                        pollForSalesConfirmation(tokenForSales, numericMachineId, issuedProductName, timestampBeforeCommandSend);
                    }
                }
            });
        }
    } catch (error) {
        setLoadingState(false, buttonElement);
        showStatus(`Сбой команды: ${error.message}`, 'error');
    }
}

function getSaleStatus(sellType) {
    const errorSensorTypes = [87, 88, 89];
    const errorTimeTypes = [97, 98, 99];
    const successTypes = [1, 2, 3, 4];

    if (successTypes.includes(sellType)) {
        return { text: 'Успешно', className: 'text-success fw-bold' };
    } else if (errorSensorTypes.includes(sellType)) {
        return { text: 'Ошибка датчика', className: 'text-danger' };
    } else if (errorTimeTypes.includes(sellType)) {
        return { text: 'Ошибка времени', className: 'text-warning' };
    } else {
        return { text: `Код ${sellType}`, className: 'text-muted' };
    }
}

function isSuccessfulSellType(t){ return [1,2,3,4].includes(Number(t)); }

async function pollForSalesConfirmation(token, machineId, issuedProductName, timestampBeforeCommand) { 
    hideGlobalStatus(); 
    const dateFromForLog = new Date(new Date(timestampBeforeCommand).getTime() - 2 * 60 * 1000);
    const dateToForLog = new Date(Date.now() + 10 * 60 * 1000); 
    
    const initialPollMsg = `Проверка подтверждения продажи для "${issuedProductName}" (автомат ID: ${machineId}). Запрашиваемый интервал примерно: ${formatTime(dateFromForLog)} - ${formatTime(dateToForLog)}`;
    showStatus(initialPollMsg, 'info', 0); 
    console.log("CLIENT: pollForSalesConfirmation - Начало проверки для", { token, machineId, issuedProductName, timestampBeforeCommand });
    
    salesDebugTableContainer.style.display = 'block';
    salesDebugTableBody.innerHTML = '<tr><td colspan="5">Загрузка данных о продажах...</td></tr>';

    let attempts = 0;
    let saleConfirmed = false; 
    if (salesCheckPollIntervalId) clearInterval(salesCheckPollIntervalId);
    
    const paramsForSalesList = { token, machineId, timestampBeforeCommand };
    lastSalesCheckParams = { token, machineId, issuedProductName, timestampBeforeCommand };

    salesCheckPollIntervalId = setInterval(async () => {
        if (saleConfirmed) {
             clearInterval(salesCheckPollIntervalId);
             salesCheckPollIntervalId = null;
             return;
        }
        attempts++;
        const currentStatusMsg = `Проверка продажи "${issuedProductName}"... (попытка ${attempts}/${SALES_CHECK_MAX_ATTEMPTS})`;
        showStatus(currentStatusMsg, 'info', 0); 

        if (attempts > SALES_CHECK_MAX_ATTEMPTS) {
            clearInterval(salesCheckPollIntervalId);
            salesCheckPollIntervalId = null;
            if (!saleConfirmed) {
                showStatus(`Не удалось подтвердить продажу "${issuedProductName}" через список продаж за ${SALES_CHECK_MAX_ATTEMPTS} попыток. Проверьте вручную.`, 'warning', 20000);
                productInput.value = ""; delete productInput.dataset.itemId;
            }
            return;
        }

        try {
            const salesDataFromServer = await fetch('/api/fetchSalesList', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(paramsForSalesList)
            }).then(res => res.json());
            
            console.log(`CLIENT: Попытка ${attempts}: Получены данные о продажах:`, JSON.stringify(salesDataFromServer));
            
            updateSalesDebugTable(salesDataFromServer);


            if (salesDataFromServer.error) {
                showStatus(`${currentStatusMsg}. Ошибка API продаж: ${salesDataFromServer.error}`, 'warning', 3000, true);
                console.warn(`CLIENT: Попытка ${attempts}: Ошибка API продаж:`, salesDataFromServer.error);
                return; 
            }

            if (Array.isArray(salesDataFromServer) && salesDataFromServer.length > 0) {
                showStatus(`${currentStatusMsg}. Получено ${salesDataFromServer.length} продаж. Проверяем соответствие по названию "${issuedProductName}"...`, 'info', 0, true);
                
                for (const sale of salesDataFromServer) { 
                    const saleTime = new Date(sale.time);
                    const commandTime = new Date(timestampBeforeCommand); 
                    const timeDiffSeconds = (saleTime.getTime() - commandTime.getTime()) / 1000;

                    console.log(`CLIENT: Сравниваем продажу "${sale.product_name || sale.item_name}" (время: ${sale.time}, ID: ${sale.id}) с "${issuedProductName}". Разница времени: ${timeDiffSeconds} сек.`);

                    if ( (sale.product_name && sale.product_name.trim().toLowerCase() === issuedProductName.trim().toLowerCase()) ||
                         (sale.item_name && sale.item_name.trim().toLowerCase() === issuedProductName.trim().toLowerCase()) 
                       ) {
                            if (timeDiffSeconds >= -60 ) { 
                                const ok = isSuccessfulSellType(sale.sell_type);
                                const displaySaleTime = sale.time ? formatTime(sale.time) : 'неизвестно';
                                const saleApiItemId = sale.item_id || sale.product_id || sale.menu_item_id || 'N/A'; 
                                if (ok){
                                    saleConfirmed = true; 
                                    clearInterval(salesCheckPollIntervalId); 
                                    salesCheckPollIntervalId = null;
                                    showStatus(`✅ Товар "${issuedProductName}" (API ID: ${saleApiItemId}) ВЫДАН! Время продажи: ${displaySaleTime}`, 'success', 15000);
                                    productInput.value = ""; delete productInput.dataset.itemId; 
                                    console.log("CLIENT: Продажа подтверждена (Успешно):", sale); 
                                    return; 
                                } else {
                                    const statusObj = getSaleStatus(sale.sell_type);
                                    showStatus(`Для товара "${issuedProductName}" найдена запись продаж, но статус: ${statusObj.text}. Ожидаем успешную продажу...`, 'warning', 5000, true);
                                }
                            } else {
                                console.log(`CLIENT: Найдена продажа товара "${issuedProductName}", но время ${sale.time} слишком раннее по сравнению с временем команды ${timestampBeforeCommand}.`);
                            }
                        }
                    }
                    if (!saleConfirmed) {
                         console.log(`CLIENT: Попытка ${attempts}: Товар "${issuedProductName}" пока не найден среди ${salesDataFromServer.length} продаж в нужном временном диапазоне.`);
                    }
                } else {
                     console.log(`CLIENT: Попытка ${attempts}: Продажи не найдены или ответ не массив.`, salesDataFromServer);
                }
            } catch (error) {
                showStatus(`${currentStatusMsg}. Сбой при проверке продаж: ${error.message}`, 'error', 3000, true);
                console.error(`CLIENT: Попытка ${attempts}: Сбой при проверке продаж:`, error);
            }
        }, SALES_CHECK_POLL_TIME_MS);
    }
    

saveAllMachinesToCsvBtn.addEventListener('click', () => { 
        hideGlobalStatus(); hideFormStatusMessage();
        salesDebugTableContainer.style.display = 'none';
        if (allMachinesReportContainer.children.length === 0) { showStatus("Нет данных для сохранения. Сначала сформируйте отчет по всем автоматам.", "warning"); return; } let csvContent = "Автомат;Адрес;Отсек;Наименование;Цена (руб);Ошибка;Остаток;Вместимость;% Остатка;Доп. ошибки;UART;Время данных\n"; Array.from(allMachinesReportContainer.children).forEach(machineBlock => { if (!machineBlock.classList.contains('machine-report-block')) return; const titleElement = machineBlock.querySelector('.machine-title'); const machineFullName = titleElement ? titleElement.textContent.trim() : 'Неизвестный автомат'; let machineName = machineFullName; let machineAddress = ''; const addressMatch = machineFullName.match(/\(([^)]+)\)$/); if (addressMatch && addressMatch[1]) { machineAddress = addressMatch[1].replace("Адрес не указан", "").trim(); machineName = machineFullName.substring(0, machineFullName.lastIndexOf('(')).trim(); } else { machineAddress = '';} const table = machineBlock.querySelector('.product-table-readonly'); const otherParamsDiv = machineBlock.querySelector('.other-params-readonly'); let allowedErrors = 'N/A', uartSpeed = 'N/A', dataTimestamp = 'N/A'; if (otherParamsDiv) { const paramsText = otherParamsDiv.textContent; const errMatch = paramsText.match(/Доп.ошибок: ([^|]+)/); const uartMatch = paramsText.match(/UART: ([^|]+)/); const timeMatch = paramsText.match(/Время: (.*)$/); if (errMatch) allowedErrors = errMatch[1].trim(); if (uartMatch) uartSpeed = uartMatch[1].trim(); if (timeMatch) dataTimestamp = timeMatch[1].trim(); } const parseErrorP = machineBlock.querySelector('.machine-data-content > p[style*="color: var(--danger-color)"], .machine-data-content > p[style*="color: var(--warning-color)"]'); if (table) { const rows = table.querySelectorAll('tbody tr'); rows.forEach(row => { const cells = row.querySelectorAll('td'); if (cells.length >= 7 && cells[0].textContent.trim() !== "-") { const slot = cells[0].textContent.trim(); const productName = `"${cells[1].textContent.trim()}"`; const price = cells[2].textContent.trim(); const error = cells[3].textContent.trim(); const loading = cells[4].textContent.trim(); const capacity = cells[5].textContent.trim(); const percentage = cells[6].textContent.trim(); csvContent += `"${machineName}";"${machineAddress}";${slot};${productName};${price};${error};${loading};${capacity};"${percentage}";${allowedErrors};${uartSpeed};"${dataTimestamp}"
`; } }); } else if (parseErrorP) { csvContent += `"${machineName}";"${machineAddress}";"Ошибка: ${parseErrorP.textContent.trim()}";;;;;;;;
`; } else { csvContent += `"${machineName}";"${machineAddress}";"Нет данных для отображения в таблице";;;;;;;;
`; } }); const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' }); const link = document.createElement("a"); const url = URL.createObjectURL(blob);
 link.setAttribute("href", url);
 link.setAttribute("download", "all_machines_report.csv"); link.style.visibility = 'hidden'; document.body.appendChild(link); link.click(); document.body.removeChild(link);
});
document.addEventListener('DOMContentLoaded', () => {
  (function(){
    var saved = localStorage.getItem('compactTables') === '1';
    document.body.classList.toggle('compact-tables', saved);
    var sw = document.getElementById('compactTablesSwitch_ts');
    if (sw) {
      sw.checked = saved;
      sw.addEventListener('change', function(e){
        var v = e.target.checked;
        document.body.classList.toggle('compact-tables', v);
        localStorage.setItem('compactTables', v ? '1' : '0');
      });
    }
  })();
 
    if (!localStorage.getItem('token')) {
        window.location.href = 'login.html';
        return;
    }
    
    loadMachineListFromServer();

    terminalIdInput.addEventListener('input', (event) => {
        populateMachineDropdown(event.target.value.trim());
        machineDropdownMenu.style.display = 'block';
        terminalDropdownBtn.setAttribute('aria-expanded', 'true');
        updateTerminalSelectionUI();
    });

    terminalDropdownBtn.addEventListener('click', () => toggleDropdown(machineDropdownMenu, terminalDropdownBtn));
    productDropdownBtn.addEventListener('click', () => toggleDropdown(productsDropdownMenu, productDropdownBtn));

    if (terminalClearBtn) {
        terminalClearBtn.addEventListener('click', () => {
            const wasOpen = machineDropdownMenu && machineDropdownMenu.style.display === 'block';
            clearTerminalSelection();
            populateMachineDropdown(terminalIdInput.value.trim());
            if (wasOpen) { machineDropdownMenu.style.display = 'block'; }
            terminalIdInput.focus();
        });
    }

    document.addEventListener('click', (event) => {
        if (terminalDropdownBtn && machineDropdownMenu && !machineDropdownMenu.contains(event.target) && event.target !== terminalIdInput && event.target !== terminalDropdownBtn) {
            hideDropdown(machineDropdownMenu, terminalDropdownBtn);
        }
        if (productDropdownBtn && productsDropdownMenu && !productsDropdownMenu.contains(event.target) && event.target !== productInput && event.target !== productDropdownBtn) {
            hideDropdown(productsDropdownMenu, productDropdownBtn);
        }
    });

    // Manual refresh button for command status
    const refreshBtn = document.getElementById('refreshCommandStatusBtn');
    if (refreshBtn){
        refreshBtn.addEventListener('click', async () => {
            const tid = terminalIdInput && terminalIdInput.dataset && terminalIdInput.dataset.selectedTerminalId;
            if (tid) {
                await updateCommandStatusDisplay(tid);
                await refreshSalesDebugNow();
            } else {
                showStatus('Сначала выберите терминал', 'warning');
            }
        });
    }

    updateReportBtn.addEventListener('click', () => {
        hideGlobalStatus(); hideFormStatusMessage();
        salesDebugTableContainer.style.display = 'none';
        if (terminalIdInput.dataset.selectedTerminalName) {
            fetchAllDataForTerminal(null, 'api');
        } else {
            showStatus("Сначала выберите терминал из списка для обновления с API.", "warning");
        }
    });

    // Initialize clear button state on load
    updateTerminalSelectionUI();
    if (terminalIdInput && terminalIdInput.dataset && terminalIdInput.dataset.selectedTerminalId) {
        try{ updateCommandStatusDisplay(terminalIdInput.dataset.selectedTerminalId); }catch(_){ }
    }
    



    if (!terminalIdInput.dataset.selectedTerminalName) {
        packetFormContainer.innerHTML = "<div class='packet-section'><p>Выберите терминал для отображения данных или воспользуйтесь кнопками для пакетных операций.</p></div>";
    }

    // Stop polling on page hide/unload
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopAllPolling(); });
    window.addEventListener('beforeunload', stopAllPolling);

    issueProductBtn.addEventListener('click', async () => { 
        hideGlobalStatus(); hideFormStatusMessage();
        salesDebugTableContainer.style.display = 'none'; 
        salesDebugTableBody.innerHTML = '';


        const itemIdForCommand = productInput.dataset.itemId; 
        const productNameForCheck = productInput.value;    
        const numericMachineId = terminalIdInput.dataset.selectedMachineId; 

        if (!itemIdForCommand) { showStatus('Выберите товар (не найден ID для команды)!', 'warning'); return; }
        if (!productNameForCheck) { showStatus('Выберите товар (не найдено имя для проверки)!', 'warning'); return; }
        if (!numericMachineId) { showStatus('ID автомата не определен (числовой). Выберите автомат из списка.', 'warning'); return; } 
        
        const params = getCurrentTerminalParamsForCommand();
        if (!params) return;

        // Pre-flight: prevent duplicate dispense while previous is pending
        try{
            const hist = await fetch('/api/management/commandHistory', {
                method:'POST', headers:{'Content-Type':'application/json'},
                body: JSON.stringify({ token: params.token, terminalId: params.terminalId })
            }).then(r=>r.json());
            if (hist && hist.items && hist.items.length){
                const lastDispense = hist.items.find(cmd => cmd && typeof cmd.str_parameter1 === 'string' && cmd.str_parameter1.startsWith('{gm='));
                if (lastDispense && lastDispense.state !== 1 && lastDispense.state !== 4){
                    showStatus(`Предыдущая команда на выдачу еще выполняется (статус: "${lastDispense.state_name}"). Повторная выдача заблокирована.`, 'warning', 10000);
                    return;
                }
            }
        }catch(e){ /* ignore preflight errors; allow send */ }
        
        const timestampBeforeCommandClient = new Date().toISOString();

        params.str_parameter1 = `{gm=${itemIdForCommand};}`;
        if (window.__setStrParameter1) { window.__setStrParameter1(params.str_parameter1); } else { strParameter1Input.value = (params.str_parameter1 ?? ''); }
        strParameter1Input.style.backgroundColor = '#d4edda';
        setTimeout(() => { strParameter1Input.style.backgroundColor = ''; }, 700);

        sendCommandAndMonitor(params, issueProductBtn, `Команда "Выдать ${productNameForCheck}" (ID для команды:${itemIdForCommand}) отправлена. Ожидание обновления данных...`, 
            (token, machineId, productName) => pollForSalesConfirmation(token, machineId, productName, timestampBeforeCommandClient)
        );
    });

    sendCommandBtn.addEventListener('click', () => {
        hideGlobalStatus(); hideFormStatusMessage();
        salesDebugTableContainer.style.display = 'none';
        const params = getCurrentTerminalParamsForCommand(); if (!params) return;
        params.str_parameter1 = strParameter1Input.value.trim();
        if (!params.str_parameter1) { showStatus('Введите параметр 1!', 'warning'); return; }
        sendCommandAndMonitor(params, sendCommandBtn, "Команда отправлена. Ожидание обновления данных...", null);
    });

    checkStatusCommandBtn.addEventListener('click', () => {
        hideGlobalStatus(); hideFormStatusMessage();
        salesDebugTableContainer.style.display = 'none';
        const params = getCurrentTerminalParamsForCommand(); if (!params) return;
        params.str_parameter1 = "{zapros}";
        if (window.__setStrParameter1) { window.__setStrParameter1(params.str_parameter1); } else { strParameter1Input.value = (params.str_parameter1 ?? ''); }
        sendCommandAndMonitor(params, checkStatusCommandBtn, "Команда {zapros} отправлена. Ожидание обновления данных...", null);
    });

    const bulkZaprosBtn = document.getElementById('bulkZaprosBtn');
    const syncStatesBtn = document.getElementById('syncStatesBtn');

    if (bulkZaprosBtn) {
        bulkZaprosBtn.addEventListener('click', async () => {
            showStatus("Отправка запроса {zapros} на все терминалы...", "info", 0);
            setLoadingState(true, bulkZaprosBtn);
            try {
                const result = await fetch('/api/management/terminals/bulk-zapros', { 
                    method: 'POST', 
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ token: localStorage.getItem('token') })
                }).then(res => res.json());

                if (result.success) {
                    showStatus(result.message || 'Команда успешно отправлена.', 'success');
                } else {
                    throw new Error(result.error || 'Неизвестная ошибка');
                }
            } catch (e) {
                showStatus(`Ошибка при отправке массовой команды: ${e.message}`, 'error');
            } finally {
                setLoadingState(false, bulkZaprosBtn);
            }
        });
    }

    if (syncStatesBtn) {
        syncStatesBtn.addEventListener('click', async () => {
            showStatus("Синхронизация состояний с базой данных...", "info", 0);
            setLoadingState(true, syncStatesBtn);
            try {
                                const result = await fetch('/api/management/terminals/sync-states', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ token: localStorage.getItem('token'), ownerId: localStorage.getItem('owner_id') })
                                }).then(res => res.json());
                if (result.success) {
                    showStatus(result.message || 'Синхронизация завершена.', 'success');
                } else {
                    throw new Error(result.error || 'Неизвестная ошибка');
                }
            } catch (e) {
                showStatus(`Ошибка при синхронизации состояний: ${e.message}`, 'error');
            } finally {
                setLoadingState(false, syncStatesBtn);
            }
        });
    }
});


function __enhanceAllTablesOnPage(){
  try { 
    var wrapNodes = document.querySelectorAll('.table-responsive, table');
    wrapNodes.forEach(function(w){
      var el = w.closest('.table-responsive') || w;
      if (window.enhanceTable) window.enhanceTable(el);
    });
  } catch(e){}
}
document.addEventListener('DOMContentLoaded', function(){
  __enhanceAllTablesOnPage();
});
