
(function(){

  function currentPageId(){
    var el = document.body;
    var id = (el && el.getAttribute('data-page')) || '';
    if (id) return id;
    var p = (location.pathname || '').split('/').pop().toLowerCase();
    if (!p) return 'index';
    return p.replace('.html','') || 'index';
  }

  
  /* __goDashboardTab robust */
  window.__goDashboardTab = function(key){
    try{
      key = String(key||'').toLowerCase();
      if (key.includes('sales') && key.includes('list')) key = 'sales-list';
      else if (key.includes('refund')) key = 'refunds';
      else if (key.includes('bank')) key = 'refunds';
      else if (key.includes('machine') || key.includes('autom') || key.includes('terminal')) key = 'terminals';
      else if (key==='list' || key==='список') key = 'sales-list';
      else if (key==='sales-list') key = 'sales-list';
      else if (key==='sales' || key==='продажи' || key==='sales-summary' || key==='overview' || key==='обзор') key = 'overview';
      var pageId = (document.body && document.body.getAttribute('data-page')) || '';
      if (!pageId){ var p=(location.pathname||'').split('/').pop().toLowerCase(); pageId=(p&&p.replace('.html',''))||'index'; }
      if (pageId !== 'dashboard'){ location.href = 'dashboard.html#'+key; return; }
      function clickCandidates(selectors){
        for (var i=0;i<selectors.length;i++){ var el=document.querySelector(selectors[i]); if (el){ el.click(); return true; } }
        return false;
      }
      if (key==='sales-list'){
        var ok = clickCandidates(['#nav-sales-list-tab','[data-bs-target="#nav-sales-list"]','a[href="#nav-sales-list"]','button#nav-sales-list-tab']);
        if (!ok){
          var tabs = document.querySelectorAll('[data-bs-toggle="tab"],[role="tab"]');
          for (var j=0;j<tabs.length;j++){ var t=(tabs[j].textContent||'').toLowerCase(); if (t.includes('список')){ tabs[j].click(); return; } }
        }
      } else if (key==='sales-summary'){
        clickCandidates(['#nav-sales-tab','[data-bs-target="#nav-sales"]','a[href="#nav-sales"]','button#nav-sales-tab']);
      }
    }catch(e){}
  };
  document.addEventListener('DOMContentLoaded', function(){
    try{
      var pageId = (document.body && document.body.getAttribute('data-page')) || '';
      if (!pageId){ var p=(location.pathname||'').split('/').pop().toLowerCase(); pageId=(p&&p.replace('.html',''))||'index'; }
      if (pageId==='dashboard' && location.hash){
        var key = location.hash.slice(1);
        window.__goDashboardTab && window.__goDashboardTab(key);
        try{ history.replaceState(null,'', location.pathname); }catch(_){}
      }
    }catch(e){}
  });
  
  /* DASHBOARD TAB NAV MAP */
  function __dashNormalizeKey(label){
    try{ label = String(label||'').toLowerCase(); }catch(_){ label=''; }
    if (label.includes('sales-list-db')) return 'sales-list-db';
    // normalize russian/english variants
    if (label.includes('список') || label.includes('list')) return 'sales-list';
    if (label.includes('обзор') || label.includes('overview') || label.includes('сводк') || label==='продажи' || label.includes('summary') || label.includes('sales')) return 'overview';
    if (label.includes('возврат') || label.includes('бан') || label.includes('refund')) return 'refunds';
    if (label.includes('событ') || label.includes('event')) return 'events';
    if (label.includes('терминал') || label.includes('terminal')) return 'terminals';
    if (label.includes('автомат') || label.includes('machine') || label.includes('autom')) return 'machines';
    return 'overview';
  }
  var __DASH_TABS = {
    'overview':      ['#nav-overview-tab','[data-bs-target="#nav-overview"]','a[href="#nav-overview"]','button#nav-overview-tab'],
    'sales-summary': ['#nav-sales-tab','[data-bs-target="#nav-sales"]','a[href="#nav-sales"]','button#nav-sales-tab'],
    'sales-list':    ['#nav-sales-list-tab','[data-bs-target="#nav-sales-list"]','a[href="#nav-sales-list"]','button#nav-sales-list-tab'],
    'sales-list-db': ['#nav-sales-list-db-tab','[data-bs-target="#nav-sales-list-db"]','a[href="#nav-sales-list-db"]','button#nav-sales-list-db-tab'],
    'refunds':       ['#nav-refunds-tab','[data-bs-target="#nav-refunds"]','a[href="#nav-refunds"]','button#nav-refunds-tab'],
    'events':        ['#nav-events-tab','[data-bs-target="#nav-events"]','a[href="#nav-events"]','button#nav-events-tab'],
    'terminals':     ['#nav-terminals-tab','[data-bs-target="#nav-terminals"]','a[href="#nav-terminals"]','button#nav-terminals-tab'],
    'machines':      ['#nav-machines-tab','[data-bs-target="#nav-machines"]','a[href="#nav-machines"]','button#nav-machines-tab']
  };
  function __dashFindTabEl(key){ 
    var sels = __DASH_TABS[key] || [];
    for (var i=0;i<sels.length;i++){ var el = document.querySelector(sels[i]); if (el) return el; }
    // fallback: text search
    var txtMap = {'overview':'обзор','sales-list':'список','sales-summary':'сводк','refunds':'возврат','events':'событ','terminals':'терминал'};
    var needle = txtMap[key] || '';
    var tabs = document.querySelectorAll('[data-bs-toggle="tab"],[role="tab"],.nav-link,button');
    for (var j=0;j<tabs.length;j++){ var t=(tabs[j].textContent||'').toLowerCase(); if (needle && t.includes(needle)) return tabs[j]; }
    return null;
  }
  window.__goDashboardTab = function(key){
    try{
      key = __dashNormalizeKey(key);
      var pageId = (document.body && document.body.getAttribute('data-page')) || '';
      if (!pageId){ var p=(location.pathname||'').split('/').pop().toLowerCase(); pageId=(p&&p.replace('.html',''))||'index'; }
      if (pageId !== 'dashboard'){ location.href = 'dashboard.html#'+key; return; }
      var el = __dashFindTabEl(key);
      if (el){
        try{ var Tab = window.bootstrap && window.bootstrap.Tab; if (Tab) { new Tab(el).show(); } else { el.click(); } }catch(_){ try{ el.click(); }catch(__){} }
      }
    }catch(e){}
  };
  document.addEventListener('DOMContentLoaded', function(){ 
    try{ 
      var pageId=(document.body&&document.body.getAttribute('data-page'))||''; 
      if(!pageId){ var p=(location.pathname||'').split('/').pop().toLowerCase(); pageId=(p&&p.replace('.html',''))||'index'; }
      if(pageId==='dashboard' && location.hash){ var key=location.hash.slice(1); window.__goDashboardTab && window.__goDashboardTab(key); try{ history.replaceState(null,'', location.pathname); }catch(_){}} 
    }catch(e){}
  });

  function shouldShowDock(isMobile){
    try{
      var key = isMobile ? 'showBottomDock' : 'showBottomDockDesktop';
      var show = localStorage.getItem(key);
      if (show === null || show === undefined) return true; // default on
      return show === '1' || show === 'true';
    }catch(e){}
    return true;
  }

  function buildDock(){
    var isMob = false;
    try{ isMob = window.matchMedia && window.matchMedia('(max-width: 900px)').matches; }catch(_){ isMob = true; }
    var __page = currentPageId();
    if (__page === 'index' || __page === 'login') return; // no dock on index/login
    if (!shouldShowDock(isMob)) return;
    var dock = document.createElement('nav');
    dock.className = 'bottom-dock';
    var page = __page;
    function li(href, label, icon, id){
      var a = document.createElement('a');
      a.href = href;
      a.dataset.id = id;
      a.innerHTML = '<div class="icon">'+icon+'</div><div class="label">'+label+'</div>';
      if (page === id) a.classList.add('active');
      return a;
    }
    
// -- R18: canonical items
dock.innerHTML = '';
(function(){
  var addedCount = 0;
  function add(href,label,icon,key){
    var el=li(href,label,icon,key);
    dock.appendChild(el);
    addedCount++;
    if (href.startsWith('dashboard.html#')){
      el.addEventListener('click', function(e){
        e.preventDefault();
        window.__goDashboardTab && window.__goDashboardTab(key);
      });
    }
  }
  add('dashboard.html#overview', 'Обзор', '📊', 'overview');
  add('dashboard.html#sales-list-db', 'Список', '📋', 'sales-list-db');
  add('dashboard.html#refunds', 'Банк', '💳', 'refunds');
  add('dashboard.html#machines', 'Автоматы', '🤖', 'machines');
  add('inventory_log.html', 'Журнал', '📖', 'inventory_log');
  add('route_journal.html', 'Маршрут', '🗺️', 'route_journal');
  add('creation.html', 'Создание', '✏️', 'creation');
  add('timesheet.html', 'Управл.', '⚙️', 'timesheet');
  try{ dock.style.setProperty('--dock-count', String(addedCount)); }catch(_){ }
})();

    document.body.appendChild(dock);
    document.body.classList.add('with-bottom-dock');
  }

  // compact-hard toggle via localStorage
  function applyCompactHard(){
    try{
      var hard = localStorage.getItem('compactHard');
      if (hard === '1' || hard === 'true'){
        document.documentElement.classList.add('compact-hard');
        document.body.classList.add('compact-hard');
      } else {
        document.documentElement.classList.remove('compact-hard');
        document.body.classList.remove('compact-hard');
      }
    }catch(e){}
  }

  function init(){
    applyCompactHard();
    buildDock();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();


;(function(){
  try{
    var two = localStorage.getItem('filtersTwoCols');
    var on = (two===null) ? true : (two==='1'||two==='true');
    if (!on){
      document.documentElement.classList.add('no-2cols');
      document.body.classList.add('no-2cols');
    } else {
      document.documentElement.classList.remove('no-2cols');
      document.body.classList.remove('no-2cols');
    }
  }catch(e){}
})();
