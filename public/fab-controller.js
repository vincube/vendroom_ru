
(function(){
  function isMobile(){ return window.matchMedia('(max-width: 900px)').matches; }
  function isDesktop(){ try{ return !isMobile(); }catch(_){ return true; } }
  function pageId(){ try{ var id=(document.body&&document.body.getAttribute('data-page'))||''; if (id) return id.toLowerCase(); var p=(location.pathname||'').split('/').pop().toLowerCase(); return (p&&p.replace('.html',''))||'index'; }catch(_){ return 'index'; } }
  function $(s,r){ return (r||document).querySelector(s); }
  function $all(s,r){ return Array.from((r||document).querySelectorAll(s)); }
  function el(html){ var t=document.createElement('template'); t.innerHTML=html.trim(); return t.content.firstChild; }
  function readSelectedMachine(){
    try{
      if (window.__sm && typeof window.__sm.get === 'function'){
        var sm = window.__sm.get();
        if (sm){
          return {
            id: sm.id || sm.value || null,
            name: sm.name || sm.text || '',
            address: sm.address || '',
            terminalId: sm.terminal_id || sm.terminalId || null
          };
        }
      }
      var select = document.querySelector('#machineId');
      if (select && select.value){
        var opt = select.options[select.selectedIndex];
        return {
          id: select.value,
          name: opt ? (opt.textContent || '').trim() : select.value,
          address: opt && opt.dataset ? opt.dataset.address : ''
        };
      }
    }catch(_){}
    return null;
  }
  function readFiltersSnapshot(){
    var filters = {};
    try{
      var dateFrom = document.querySelector('#dateFrom');
      if (dateFrom) filters.dateFrom = dateFrom.value || null;
      var dateTo = document.querySelector('#dateTo');
      if (dateTo) filters.dateTo = dateTo.value || null;
      var filterText = document.querySelector('#filterText');
      if (filterText) filters.search = filterText.value || null;
      var grouping = document.querySelector('#groupingFilter');
      if (grouping) filters.grouping = !!grouping.checked;
    }catch(_){}
    return filters;
  }
  function getActiveTabInfo(){
    try{
      var tab = document.querySelector('.nav-tabs .nav-link.active');
      if (tab){
        return {
          id: tab.id || tab.getAttribute('data-bs-target') || tab.getAttribute('href'),
          label: (tab.textContent || '').trim()
        };
      }
    }catch(_){}
    return null;
  }
  function getUserSnapshot(){
    try{
      return {
        id: localStorage.getItem('user_id') || null,
        ownerId: localStorage.getItem('owner_id') || null,
        email: localStorage.getItem('email') || null,
        tokenPresent: !!localStorage.getItem('token')
      };
    }catch(_){
      return {};
    }
  }
  function getStatsSnapshot(){
    try{
      var tables = document.querySelectorAll('table');
      if (!tables.length) return null;
      var main = document.querySelector('#sales-result-container table, #sales-list-result-container table') || tables[0];
      return {
        tables: tables.length,
        mainTableRows: main ? main.querySelectorAll('tbody tr').length : 0
      };
    }catch(_){
      return null;
    }
  }
  var contextPushTimer = null;
  function hideFabMenu(){
    try{
      var popup = document.getElementById('fab-popup');
      if (popup){
        popup.hidden = true;
        document.body.classList.remove('fab-menu-open');
      }
    }catch(_){}
  }
  var agentDrawer = null;
  var agentFrame = null;
  var agentPressTimer = null;
  var agentLongPressTriggered = false;
  var agentIgnoreNextClick = false;
  var agentIgnoreTimer = null;
  var agentExpandBtn = null;
  var agentFullscreen = false;
  var LONG_PRESS_DELAY = 420;
  function sendAgentMessage(type, payload, targetWindow){
    var win = targetWindow || (agentFrame && agentFrame.contentWindow);
    if (!win) return;
    try{
      win.postMessage({ source: 'vendroom-shell', type: type, payload: payload }, '*');
    }catch(_){}
  }
  function collectAgentContext(){
    var authToken = null;
    try{
      authToken = localStorage.getItem('token') || sessionStorage.getItem('token');
    }catch(_){}
    return {
      pageId: pageId(),
      title: document.title || '',
      path: (location.pathname || '') + (location.search || ''),
      timestamp: Date.now(),
      activeTab: getActiveTabInfo(),
      selectedMachine: readSelectedMachine(),
      filters: readFiltersSnapshot(),
      user: getUserSnapshot(),
      stats: getStatsSnapshot(),
      capabilities: ['refresh','open-filters','goto-tab','goto-page','set-dates','focus-search'],
      authToken: authToken
    };
  }
  function sendAgentContext(reason, targetWindow){
    var payload = collectAgentContext();
    payload.trigger = reason || 'manual';
    sendAgentMessage('context', payload, targetWindow);
  }
  function scheduleContextPush(reason){
    if (!agentDrawer || !agentDrawer.classList || !agentDrawer.classList.contains('open')) return;
    if (contextPushTimer) clearTimeout(contextPushTimer);
    contextPushTimer = setTimeout(function(){ sendAgentContext(reason || 'change'); }, 250);
  }
  function setInputValue(selector, value){
    var el = document.querySelector(selector);
    if (!el) return false;
    var val = value == null ? '' : value;
    if (el.value === val) return true;
    el.value = val;
    try{
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }catch(_){}
    return true;
  }
  function handleAgentCommand(message, targetWindow){
    var cmd = (message && message.command || '').toLowerCase();
    var args = message && message.args || {};
    var requestId = message && message.requestId;
    function finish(ok, msg, shouldClose){
      sendAgentMessage('command-result', { requestId: requestId, ok: ok, message: msg }, targetWindow);
      if (ok){
        if (shouldClose) hideAgentDrawer();
        scheduleContextPush('command');
      }
    }
    try{
      if (cmd === 'refresh'){
        refreshPage();
        finish(true, 'Обновление запущено', true);
      } else if (cmd === 'open-filters'){
        openFilters();
        finish(true, 'Фильтры открыты', true);
      } else if (cmd === 'goto-tab'){
        if (args && args.tab && window.__goDashboardTab){
          window.__goDashboardTab(args.tab);
          finish(true, 'Вкладка переключена', true);
        } else {
          finish(false, 'Вкладка недоступна');
        }
      } else if (cmd === 'goto-page'){
        if (args && args.href){
          location.href = args.href;
          finish(true, 'Переход выполнен', true);
        } else {
          finish(false, 'Ссылка не указана');
        }
      } else if (cmd === 'set-dates'){
        setInputValue('#dateFrom', args && args.dateFrom);
        setInputValue('#dateTo', args && args.dateTo);
        finish(true, 'Период обновлён', true);
      } else if (cmd === 'focus-search'){
        var el = document.querySelector('#filterText');
        if (el){ el.focus(); finish(true, 'Фильтр активирован', true); }
        else finish(false, 'Поле фильтра не найдено');
      } else {
        finish(false, 'Команда не поддерживается');
      }
    }catch(err){
      finish(false, err && err.message ? err.message : 'Ошибка выполнения команды');
    }
  }
  window.addEventListener('message', function(event){
    var data = event.data || {};
    if (data.source !== 'vendroom-agent') return;
    if (data.type === 'request-context'){
      sendAgentContext(data.payload && data.payload.trigger, event.source);
    } else if (data.type === 'exec-command'){
      handleAgentCommand(data.payload || {}, event.source);
    }
  });
  var supportsPointer = typeof window !== 'undefined' && 'PointerEvent' in window;
  function ensureAgentDrawer(){
    if (agentDrawer && document.body.contains(agentDrawer)) return agentDrawer;
    agentDrawer = document.getElementById('aiagent-drawer');
    if (agentDrawer && document.body.contains(agentDrawer)) return agentDrawer;
    var drawer = el(
      '<div id=\"aiagent-drawer\" class=\"aiagent-drawer\" aria-hidden=\"true\">'
      + '  <div class=\"aiagent-panel-head\">'
      + '    <div class=\"aiagent-panel-title\"><span class=\"badge\" aria-hidden=\"true\"></span><span>Vendroom Agent</span></div>'
      + '    <div class=\"aiagent-panel-actions\">'
      + '      <button type=\"button\" class=\"aiagent-expand\" aria-label=\"Развернуть агента\">развернуть</button>'
      + '      <button type=\"button\" class=\"aiagent-close\" aria-label=\"Скрыть агента\">скрыть</button>'
      + '    </div>'
      + '  </div>'
      + '  <iframe id=\"aiagent-frame\" title=\"Vendroom Agent\" loading=\"lazy\" data-src=\"/aichat?embed=1\"></iframe>'
      + '</div>'
    );
    document.body.appendChild(drawer);
    var closeBtn = drawer.querySelector('.aiagent-close');
    if (closeBtn) closeBtn.addEventListener('click', hideAgentDrawer);
    agentExpandBtn = drawer.querySelector('.aiagent-expand');
    if (agentExpandBtn) {
      agentExpandBtn.addEventListener('click', function(){
        setAgentFullscreen(!agentFullscreen);
      });
    }
    agentDrawer = drawer;
    agentFrame = drawer.querySelector('#aiagent-frame');
    if (agentFrame){
      agentFrame.addEventListener('load', function(){ sendAgentContext('iframe-load'); });
    }
    return drawer;
  }
  function updateAgentExpandLabel(){
    if (!agentExpandBtn) return;
    agentExpandBtn.textContent = agentFullscreen ? 'свернуть' : 'развернуть';
    agentExpandBtn.setAttribute('aria-label', agentFullscreen ? 'Свернуть агента' : 'Развернуть агента');
  }
  function setAgentFullscreen(nextValue){
    var drawer = ensureAgentDrawer();
    if (!drawer) return;
    agentFullscreen = !!nextValue;
    drawer.classList.toggle('fullscreen', agentFullscreen);
    document.body.classList.toggle('aiagent-fullscreen', agentFullscreen);
    updateAgentExpandLabel();
  }
  function loadAgentFrame(){
    var drawer = ensureAgentDrawer();
    if (!drawer) return;
    if (!agentFrame) agentFrame = drawer.querySelector('#aiagent-frame');
    if (agentFrame && !agentFrame.getAttribute('src')){
      var src = agentFrame.getAttribute('data-src') || '/aichat?embed=1';
      agentFrame.setAttribute('src', src);
    }
  }
  function openAgentDrawer(){
    var drawer = ensureAgentDrawer();
    if (!drawer) return;
    loadAgentFrame();
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden','false');
    document.body.classList.add('aiagent-open');
    updateAgentExpandLabel();
    hideFabMenu();
    sendAgentContext('drawer-open');
  }
  function hideAgentDrawer(){
    if (!agentDrawer) return;
    setAgentFullscreen(false);
    agentDrawer.classList.remove('open');
    agentDrawer.setAttribute('aria-hidden','true');
    document.body.classList.remove('aiagent-open');
  }
  function isAgentOpen(){
    return !!(agentDrawer && agentDrawer.classList.contains('open'));
  }
  document.addEventListener('keydown', function(e){
    if (e && e.key === 'Escape' && isAgentOpen()){
      hideAgentDrawer();
    }
  });
  function attachAgentHandlers(button){
    if (!button || button.__aiAgentHandlersAttached) return;
    button.__aiAgentHandlersAttached = true;
    function scheduleIgnore(){
      agentIgnoreNextClick = true;
      if (agentIgnoreTimer){
        clearTimeout(agentIgnoreTimer);
        agentIgnoreTimer = null;
      }
      agentIgnoreTimer = setTimeout(function(){
        agentIgnoreNextClick = false;
        agentIgnoreTimer = null;
      }, 600);
    }
    function clearTimer(){
      if (agentPressTimer){
        clearTimeout(agentPressTimer);
        agentPressTimer = null;
      }
    }
    function startPress(e){
      if (!e) return;
      var type = e.type;
      if (type === 'mousedown' && e.button !== 0) return;
      if (type === 'touchstart' && e.touches && e.touches.length > 1) return;
      clearTimer();
      agentLongPressTriggered = false;
      agentPressTimer = setTimeout(function(){
        agentLongPressTriggered = true;
        openAgentDrawer();
      }, LONG_PRESS_DELAY);
    }
    function endPress(e){
      if (agentPressTimer){
        clearTimeout(agentPressTimer);
        agentPressTimer = null;
      }
      if (agentLongPressTriggered){
        if (e && e.cancelable){
          e.preventDefault();
          e.stopPropagation();
        }
        scheduleIgnore();
      }
      agentLongPressTriggered = false;
    }
    button.addEventListener('mousedown', startPress);
    button.addEventListener('mouseup', endPress);
    button.addEventListener('mouseleave', endPress);
    button.addEventListener('touchstart', startPress, { passive: false });
    button.addEventListener('touchend', endPress, { passive: false });
    button.addEventListener('touchcancel', endPress, { passive: false });
    button.addEventListener('contextmenu', function(e){
      if (e && e.cancelable){
        e.preventDefault();
        e.stopPropagation();
      }
    });
  }
  function ensureFab(){
    if (!(isMobile() || isDesktop())) return;
    var pid = pageId(); if (pid==='index' || pid==='login') return; // no FAB on index/login
    if ($('#fab-container')) return;
    // On desktop: only two buttons (Refresh, Menu). On mobile: include Filters.
    var showFilters = isMobile();
    var html = '<div id="fab-container" class="fab-container">'
             + (showFilters ? '  <button id="fab-filters" class="fab-btn" title="Фильтры"><i class="bi bi-funnel-fill"></i></button>' : '')
             + '  <button id="fab-refresh" class="fab-btn" title="Обновить">↻</button>'
             + '  <button id="fab-menu" class="fab-btn" title="Меню">≡</button>'
             + '</div>';
    document.body.appendChild(el(html));
    if (!document.getElementById('fab-popup')){
      var pop = el('<div id="fab-popup" class="fab-menu" hidden><div class="fab-menu-card"></div></div>');
      document.body.appendChild(pop);
    }
  }
  function openFilters(){
    if (window.__openFiltersSheet){ window.__openFiltersSheet(); return; }
    var fa = $('.filters-area') || $('#filtersContainer') || $('.filters') || $('.controls') || $('form');
    if (fa){ fa.scrollIntoView({behavior:'smooth', block:'start'}); }
  }
  function refreshPage(){
    try{ if (window.__refreshActiveView && window.__refreshActiveView()) return; }catch(_){ }
    var btn = Array.from(document.querySelectorAll('button, a')).find(function(b){ return /обнов|refresh/i.test((b.textContent||'').trim()); });
    if (btn) { try{ btn.click(); return; }catch(e){} }
    location.reload();
  }
  function buildMenu(){
    var menuWrap = document.querySelector('#fab-popup .fab-menu-card');
    if (!menuWrap) return;
    menuWrap.innerHTML = '';
    function add(text, href, onClick){
      var a = document.createElement('a');
      a.className = 'fab-menu-item btn btn-light';
      a.href = href || '#';
      a.textContent = text;
      if (onClick){ a.addEventListener('click', function(e){ e.preventDefault(); onClick(); hideMenu(); }); }
      menuWrap.appendChild(a);
      return a;
    }
    function sep(){ var d=document.createElement('div'); d.className='fab-menu-sep'; menuWrap.appendChild(d); }
    function hideMenu(){ try{ var mw=document.getElementById('fab-popup'); if (mw) mw.hidden=true; document.body.classList.remove('fab-menu-open'); }catch(_){ } }

    // Desired order:
    // Обновить • Продажи (Сводка) • Продажи (база) • Банк (возвраты) • Автоматы • Журнал движений • Журнал маршрутов • Создание(редактирование) • Управление автоматами • Настройки
    add('Обновить','#', function(){ try{ if (window.__refreshActiveView && window.__refreshActiveView()) return; }catch(_){ } try{ var b=[].slice.call(document.querySelectorAll('button,a')).find(function(x){return /обнов|refresh/i.test((x.textContent||'').trim());}); if(b){b.click();return;} }catch(_){ } location.reload(); });
    add('Продажи (Сводка)','dashboard.html#sales-summary', function(){ try{ window.__goDashboardTab && window.__goDashboardTab('sales-summary'); }catch(_){ location.href='dashboard.html#sales-summary'; } });
    add('Продажи (база)','dashboard.html#sales-list-db', function(){ try{ window.__goDashboardTab && window.__goDashboardTab('sales-list-db'); }catch(_){ location.href='dashboard.html#sales-list-db'; } });
    add('Банк (возвраты)','dashboard.html#refunds', function(){ try{ window.__goDashboardTab && window.__goDashboardTab('refunds'); }catch(_){ location.href='dashboard.html#refunds'; } });
    add('Автоматы','dashboard.html#machines', function(){ try{ window.__goDashboardTab && window.__goDashboardTab('machines'); }catch(_){ location.href='dashboard.html#machines'; } });
    add('Журнал движений','inventory_log.html');
    add('Журнал маршрутов','route_journal.html');
    add('Создание (редактирование)','creation.html');
    add('Управление автоматами','timesheet.html');
    add('Настройки','settings.html');
  }
  function wire(){
    ensureFab(); buildMenu();
    var mobile = false;
    try{ mobile = isMobile(); }catch(_){ mobile = false; }
    var bF = $('#fab-filters'), bR = $('#fab-refresh'), bM = $('#fab-menu');
    if (bF) bF.addEventListener('click', openFilters);
    if (bR) bR.addEventListener('click', refreshPage);
    // Toggle our desktop/mobile-agnostic popup menu
    var popup = document.getElementById('fab-popup');
    if (bM){
      attachAgentHandlers(bM);
      if (!mobile && popup){
        bM.addEventListener('click', function(e){
          if (agentIgnoreNextClick){
            agentIgnoreNextClick = false;
            if (agentIgnoreTimer){ clearTimeout(agentIgnoreTimer); agentIgnoreTimer = null; }
            if (e && e.cancelable) e.preventDefault();
            return;
          }
          if (e && e.cancelable){
            e.preventDefault();
            e.stopPropagation();
          }
          popup.hidden = !popup.hidden;
          document.body.classList.toggle('fab-menu-open', !popup.hidden);
        });
        document.addEventListener('click', function(e){
          if (!popup || popup.hidden) return;
          var inside = e.target.closest('#fab-popup, #fab-menu');
          if (!inside){
            popup.hidden = true;
            document.body.classList.remove('fab-menu-open');
          }
        });
      }
    }
  }
  document.addEventListener('change', function(){ scheduleContextPush('change'); }, true);
  document.addEventListener('input', function(){ scheduleContextPush('input'); }, true);
  window.addEventListener('hashchange', function(){ scheduleContextPush('hashchange'); });
  function boot(){
    if (!(isMobile() || isDesktop())) return;
    if (!document.querySelector('link[href*="fab.css"]')){ var l=document.createElement('link'); l.rel='stylesheet'; l.href='fab.css'; document.head.appendChild(l); }
    wire();
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
