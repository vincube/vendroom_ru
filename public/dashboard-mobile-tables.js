
(function(){
  function wrapTables(selector){
    try{
      var panes = document.querySelectorAll(selector);
      panes.forEach(function(pane){
        var tables = pane.querySelectorAll('table');
        tables.forEach(function(tbl){
          if (tbl.closest('.table-responsive')) return;
          var wrap = document.createElement('div');
          wrap.className = 'table-responsive'; // bootstrap-friendly
          wrap.style.overflowX = 'auto';
          wrap.style.webkitOverflowScrolling = 'touch';
          tbl.parentNode.insertBefore(wrap, tbl);
          wrap.appendChild(tbl);
        });
      });
    }catch(e){}
  }
  document.addEventListener('DOMContentLoaded', function(){
    wrapTables('.tab-pane[id*="machines"], .tab-pane[id*="events"]');
  });
  // Re-wrap on tab show
  document.addEventListener('shown.bs.tab', function(){ 
    wrapTables('.tab-pane[id*="machines"], .tab-pane[id*="events"]'); 
  });
})();
