// Professional responsive table helper
(function(){
  function isMobile(){ try{ return window.matchMedia && window.matchMedia('(max-width: 900px)').matches; }catch(e){ return false; } }

  function applyProTable(container){
    try{
      if (!container) return;
      var table = container.querySelector('table');
      if (!table) return;
      // Mark container for stacked mobile mode
      if (isMobile()) container.classList.add('pro-stacked');
      table.classList.add('table-pro');
      // Build data-labels from header
      var heads = [];
      var thead = table.tHead && table.tHead.rows && table.tHead.rows[0];
      if (thead){ for (var i=0; i<thead.cells.length; i++){ heads.push((thead.cells[i].textContent||'').trim()); } }
      var bodies = table.tBodies || [];
      for (var b=0;b<bodies.length;b++){
        var rows = bodies[b].rows;
        for (var r=0;r<rows.length;r++){
          var cells = rows[r].cells;
          for (var c=0;c<cells.length;c++){
            if (heads[c]) cells[c].setAttribute('data-label', heads[c]);
          }
        }
      }
      // If any legacy transform present (from autoshrink), clear for stacked mode
      if (isMobile()){
        try{ table.style.transform=''; container.style.height=''; }catch(_){ }
      }
    }catch(e){}
  }

  // Public API
  window.applyProTable = function(target){
    try{
      var el = (typeof target === 'string') ? document.querySelector(target) : target;
      if (!el) return;
      // If a table-container passed, apply directly; else try to find one within
      var containers = el.classList && el.classList.contains('table-container') ? [el] : Array.from(el.querySelectorAll('.table-container'));
      if (!containers.length && el.querySelector) containers = Array.from(el.querySelectorAll('table')).map(function(t){ return t.closest('.table-container')||el; });
      containers.forEach(applyProTable);
    }catch(e){}
  };

  // Fix dashboard tab labels (ensure no mojibake)
  document.addEventListener('DOMContentLoaded', function(){
    try{
      var map = {
        'nav-sales-tab': 'Продажи (Сводка)',
        'nav-sales-list-tab': 'Продажи (Список)',
        'nav-events-tab': 'События',
        'nav-refunds-tab': 'Банк (возвраты)',
        'nav-machines-tab': 'Автоматы'
      };
      Object.keys(map).forEach(function(id){ var el=document.getElementById(id); if (el) el.textContent = map[id]; });
    }catch(e){}

    // Fix bottom dock labels if present
    try{
      var txt = {
        'overview':'Обзор',
        'sales-summary':'Сводка',
        'sales-list':'Список',
        'bank-returns':'Возвраты',
        'machines':'Автоматы',
        'creation':'Создание',
        'management':'Управление'
      };
      var nodes = document.querySelectorAll('.bottom-dock a, nav.bottom-dock a');
      nodes.forEach(function(a){ var id=a.dataset && a.dataset.id; if (!id) return; var icon=a.querySelector('.icon'); var label = a.querySelector('div:last-child'); if (label) label.textContent = txt[id] || label.textContent; });
    }catch(e){}
  });
})();

