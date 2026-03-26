/**
 * creation_utils.js
 * Вспомогательные функции для интерфейса создания/редактирования.
 * Не зависят от состояния приложения.
 */

// --- UI Helpers ---

function showStatus(message, type = 'info', duration = 7000, keepExisting = false) {
    try { console.log(`Status (${type}): ${message}`); } catch (_){ }

    // Normalize: short-lived info messages if duration is 0
    if (type === 'info' && (duration === 0 || duration === undefined || duration === null)) {
        duration = 3000;
    }

    const isMobile = (function(){
      try { return window.matchMedia && window.matchMedia('(max-width: 900px)').matches; } catch(_){ return true; }
    })();

    // Desktop: inline alert under the Back-to-Reports button
    if (!isMobile) {
        const container = document.getElementById('pcStatusContainer');
        if (container) {
            container.style.display = '';
            const alert = document.createElement('div');
            const t = (type === 'danger') ? 'danger' : (type === 'error') ? 'danger' : type;
            alert.className = `alert alert-${t} my-2`;
            alert.textContent = message;
            container.appendChild(alert);
            if (duration > 0) {
                setTimeout(() => {
                    try { alert.remove(); } catch(_){ }
                    try { if (!container.children.length) container.style.display = 'none'; } catch(_){ }
                }, duration);
            }
            return;
        }
    }

    // Mobile (and fallback): floating toast
    const notification = document.createElement('div');
    const mapped = (type === 'danger') ? 'danger' : (type === 'error') ? 'danger' : type;
    notification.className = `alert alert-${mapped} status-popup`;
    notification.textContent = message;

    Object.assign(notification.style, {
        position: 'fixed',
        top: '20px',
        right: '20px',
        zIndex: '1050',
        padding: isMobile ? '10px 14px' : '15px 20px',
        borderRadius: '6px',
        boxShadow: '0 2px 10px rgba(0,0,0,0.2)',
        opacity: '0',
        transition: 'opacity 0.5s ease-in-out',
        fontSize: isMobile ? '12px' : ''
    });

    document.body.appendChild(notification);

    setTimeout(() => { notification.style.opacity = '1'; }, 10);

    if (duration > 0) {
        setTimeout(() => {
            notification.style.opacity = '0';
            notification.addEventListener('transitionend', () => notification.remove());
        }, duration);
    }
}

function hideGlobalStatus() {
    const g = document.getElementById('globalStatusMessage');
    if (g) {
        if (g.timeoutId) clearTimeout(g.timeoutId);
        g.classList.add('hidden');
    }
}

function setLoadingState(isLoading, buttonElement = null, loadingText = 'Загрузка...') {
    hideGlobalStatus();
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
        if (d.getTime() === 0 || (d.getUTCFullYear() === 1970 && d.getUTCMonth() === 0 && d.getUTCDate() === 1))
            if (timeStr.includes("0001-01-01") || timeStr.includes("1970-01-01T00:00:00")) return "неизвестно";
        const z = n => String(n).padStart(2, '0');
        return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
    } catch (e) { return timeStr; }
}

// --- Dropdown Helpers ---

function anyDropdownVisible(){
  try{
    return !!document.querySelector('.dropdown-menu[style*="display: block"], .product-row-dropdown.show');
  }catch(_){ return false; }
}

function ensurePageScrollForDropdown(show, extraHeight){
  try{
    var spacer = document.getElementById('creation-page-scroll-spacer');
    if (show){
      if (!spacer){
        spacer = document.createElement('div');
        spacer.id = 'creation-page-scroll-spacer';
        spacer.style.pointerEvents = 'none';
        var container = document.querySelector('body[data-page="creation"] .main-container') || document.body;
        container.appendChild(spacer);
      }
      var viewportH = Math.max(window.innerHeight || 0, 0);
      var requested = Number.isFinite(extraHeight) ? extraHeight : 0;
      var desired = Math.max(260, Math.floor(viewportH * 0.7), requested);
      spacer.style.height = desired + 'px';
    } else {
      if (spacer && !anyDropdownVisible()) spacer.remove();
    }
  }catch(_){ }
}

function toggleDropdown(dropdownMenu, button) {
  hideGlobalStatus();
  const isExpanded = dropdownMenu.style.display === 'block';
  dropdownMenu.style.display = isExpanded ? 'none' : 'block';
  if(button) button.setAttribute('aria-expanded', String(!isExpanded));
  ensurePageScrollForDropdown(!isExpanded);
}

function hideDropdown(dropdownMenu, button) {
  if (dropdownMenu) {
    dropdownMenu.style.display = 'none';
    if(button) button.setAttribute('aria-expanded', 'false');
    ensurePageScrollForDropdown(false);
  }
}

// --- Modal Helpers ---

function openModal(el) {
  if (!el) return;
  try {
    el.style.display = 'block';
    el.setAttribute('role','dialog');
    el.setAttribute('aria-modal','true');
    el.setAttribute('aria-hidden','false');
    el.__prevFocus = document.activeElement;
    const focusable = el.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (focusable) focusable.focus();
    el.__onKeyDown = function(ev){ if (ev.key === 'Escape'){ try{ closeModal(el); }catch(_){ } } };
    document.addEventListener('keydown', el.__onKeyDown, true);
    el.__onFocusIn = function(ev){ if (!el.contains(ev.target)) { try{ (focusable||el).focus(); }catch(_){ } } };
    document.addEventListener('focusin', el.__onFocusIn, true);
  } catch(_) { el.style.display = 'block'; }
}

function closeModal(el) {
  if (!el) return;
  try{
    el.style.display = 'none';
    el.setAttribute('aria-hidden','true');
    if (el.__onKeyDown) document.removeEventListener('keydown', el.__onKeyDown, true);
    if (el.__onFocusIn) document.removeEventListener('focusin', el.__onFocusIn, true);
    const pf = el.__prevFocus; delete el.__prevFocus; if (pf && pf.focus) pf.focus();
  }catch(_) { el.style.display = 'none'; }
}

function disableFilterInteractions(disabled){
  try{
    var qs = document.querySelectorAll('.dropdown-btn, .dropdown-input, [data-dropdown]');
    qs.forEach(function(el){
      if (disabled){ el.setAttribute('data-disabled','1'); el.classList.add('disabled'); }
      else { el.removeAttribute('data-disabled'); el.classList.remove('disabled'); }
    });
  }catch(_){}
}

// --- Column Helpers ---

function __isMobile(){ try{ return matchMedia('(max-width: 900px)').matches; }catch(e){ return true; } }
function __userNS(){ try{ var u=localStorage.getItem('user_id'); return u? (':u'+u) : ''; }catch(_){ return ''; } }
function __modeNS(){ return __isMobile() ? ':m' : ':d'; }
function __headersSig(headers){
    try{
      var s = headers.join('|').toLowerCase(); var h=0; for (var j=0;j<s.length;j++){ h=((h<<5)-h) + s.charCodeAt(j); h|=0; }
      var out = (h>>>0).toString(16); while(out.length<8) out='0'+out; return out;
    }catch(_){ return '00000000'; }
}
function __pctKeySig(selector, headers){
    var path = '/creation.html';
    return 'colPct'+__userNS()+__modeNS()+':'+path+':'+selector+':sig-'+__headersSig(headers);
}
function __getPct(selector, headers){
    try{
      var key = __pctKeySig(selector, headers);
      var raw=localStorage.getItem(key);
      if(!raw) return null;
      var o=JSON.parse(raw);
      return (o&&Array.isArray(o.pct))?o.pct:null;
    }catch(_){ return null; }
}
function __colgroupHtml(selector, headers){
    var pct = __getPct(selector, headers);
    var cols = headers.length;
    var html = '<colgroup class="__resz">';
    for (var i=0; i < cols; i++){
        var w = pct && pct[i] != null ? (+pct[i]||0) : (100 / cols);
        html += '<col style="width:'+ w.toFixed(2) +'%">';
    }
    html += '</colgroup>';
    return html;
}

// --- API Helper ---
async function apiCall(endpoint, params){
    const token = localStorage.getItem('token');
    if (!token) {
        // Optional: redirect to login or throw specific error
        // window.location.href='login.html';
        throw new Error('Нет токена: войдите заново.');
    }
    
    const response = await fetch(`/api/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, token })
    });

    const text = await response.text();
    const safeText = text.replace(/^\uFEFF/, ''); // Remove BOM if present

    if (!response.ok){
        if (response.status === 401){
            try{ window.location.href='login.html'; }catch(_){}
        }
        let error = {};
        try{ error = JSON.parse(safeText); }catch(_){}
        throw new Error((error && (error.error || error.message)) || `Ошибка сервера (${response.status}): ${safeText.substring(0, 100)}`);
    }
    
    if (!safeText || !safeText.trim()) return {};
    try {
        return JSON.parse(safeText);
    } catch (e) {
        throw new Error(`Некорректный JSON ответ от сервера: ${safeText.substring(0, 100)}...`);
    }
}
