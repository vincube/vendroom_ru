// Cleaned, single-load version. Provides:
// - window.__refreshActiveView()
// - FAB: refresh, reports menu, filters toggle

(function(){
  'use strict';
  function findActivePane(){
    return document.querySelector('.tab-content .tab-pane.active.show, .tab-content .tab-pane.active, .tab-content .tab-pane.show') || document;
  }
  function submitFirstForm(pane){
    var form = pane.querySelector('form');
    if (!form) return false;
    try{
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else { var btn=form.querySelector('[type="submit"]')||document.createElement('button'); if(!btn.type) btn.type='submit'; form.appendChild(btn); btn.click(); if(btn.parentNode===form) form.removeChild(btn); }
      return true;
    }catch(_){ return false; }
  }
  function clickKnownRefresh(pane){
    // Include Overview refresh button so mobile FAB doesn't show a false failure toast
    var els = pane.querySelectorAll('#refreshOverview, #refreshMachinesBtn, .btn-refresh, [data-action="refresh"]');
    for (var i=0;i<els.length;i++){ try{ els[i].click(); return true; }catch(_){}}
    return false;
  }
  window.__refreshActiveView = function(){
    var pane = findActivePane();
    if (submitFirstForm(pane)) return true;
    if (clickKnownRefresh(pane)) return true;
    var ctrl = pane.querySelector('.controls');
    if (ctrl){ var btn = ctrl.querySelector('button, input[type="submit"]'); if (btn){ try{ btn.click(); return true; }catch(_){}} }
    return false;
  };

  function initRefreshFab(){
    var refreshBtn = document.getElementById('fab-refresh');
    if (!refreshBtn) return;
    function toast(){ var x=document.createElement('div'); x.className='mini-toast'; x.textContent='Не удалось выполнить обновление'; document.body.appendChild(x); setTimeout(function(){x.classList.add('show');},20); setTimeout(function(){x.classList.remove('show');},1500); setTimeout(function(){x.remove();},2000); }
    refreshBtn.addEventListener('click', function(){ if (!window.__refreshActiveView || !window.__refreshActiveView()) toast(); });
  }

  function initReportsFab(){
    var reportsBtn = document.getElementById('fab-reports');
    var menu = document.getElementById('reports-fab-menu');
    if (!reportsBtn || !menu) return;
    function hideMenu(){ menu.hidden = true; document.body.classList.remove('fab-menu-open'); }
    function toggleMenu(){ menu.hidden = !menu.hidden; document.body.classList.toggle('fab-menu-open', !menu.hidden); }
    reportsBtn.addEventListener('click', toggleMenu);
    menu.addEventListener('click', function(e){
      var btn = e.target.closest('.fab-menu-item');
      if (!btn) { hideMenu(); return; }
      var href = btn.getAttribute('data-href');
      var action = btn.getAttribute('data-action');
      var target = btn.getAttribute('data-target');
      hideMenu();
      if (href) { window.location.href = href; return; }
      if (action === 'logout') { try{ if (typeof logout==='function'){ logout(); return; } }catch(_){} try{ localStorage.clear(); sessionStorage.clear(); }catch(_){} window.location.href='login.html'; return; }
      if (target) {
        var tabBtn = document.querySelector('#nav-tab .nav-link[data-bs-target="'+target+'"], #nav-tab a.nav-link[href="'+target+'"]');
        if (tabBtn) tabBtn.click();
        setTimeout(function(){ try{
          var active = document.querySelector('#nav-tab .nav-link.active');
          var id = active && active.id; if (!id) return;
          if (id==='nav-sales-tab' && typeof window.handleLoadSales==='function') window.handleLoadSales();
          else if (id==='nav-sales-list-tab' && typeof window.handleLoadSalesList==='function') window.handleLoadSalesList();
          else if (id==='nav-events-tab' && typeof window.handleLoadEvents==='function') window.handleLoadEvents();
          else if (id==='nav-refunds-tab' && typeof window.handleLoadRefunds==='function') window.handleLoadRefunds();
          else if (id==='nav-machines-tab' && typeof window.loadMachinesReport==='function') window.loadMachinesReport();
        }catch(_){}} ,50);
      }
    });
    document.addEventListener('click', function(e){ if (!menu.hidden){ var inMenu = e.target.closest('#reports-fab-menu, #fab-reports'); if (!inMenu) hideMenu(); } });
  }

  function initFiltersFab(){
    var filtersBtn = document.getElementById('fab-filters');
    if (!filtersBtn) return;
    filtersBtn.addEventListener('click', function(){
      var id = window.__currentFiltersId; if (!id) return;
      var el = document.getElementById(id); if (!el) return;
      var oc = (window.bootstrap && window.bootstrap.Offcanvas) ? window.bootstrap.Offcanvas.getOrCreateInstance(el) : null;
      if (!oc) return;
      if (el.classList.contains('show')) oc.hide(); else oc.show();
    });
  }

  function init(){ initRefreshFab(); initReportsFab(); initFiltersFab(); }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
