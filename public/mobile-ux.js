
(function(){
  function enhanceAllTables(){
    try{
      var wraps = document.querySelectorAll('.table-responsive');
      if (!wraps.length) {
        var tables = document.querySelectorAll('table');
        tables.forEach(function(tb){
          var wrap = tb.closest('.table-responsive') || tb.parentElement || tb;
          if (window.enhanceTable) window.enhanceTable(wrap);
        });
      } else {
        wraps.forEach(function(wrap){
          if (window.enhanceTable) window.enhanceTable(wrap);
        });
      }
    }catch(e){}
  }
  document.addEventListener('DOMContentLoaded', enhanceAllTables);
  // Observe dynamic inserts
  try{
    var obs = new MutationObserver(function(muts){
      var need = false;
      muts.forEach(function(m){
        if (m.addedNodes && m.addedNodes.length){
          m.addedNodes.forEach(function(n){
            if (!need && (n.nodeType===1) && (n.matches && (n.matches('.table-responsive, table') || n.querySelector && n.querySelector('table')))){
              need = true;
            }
          });
        }
      });
      if (need) enhanceAllTables();
    });
    obs.observe(document.body, {childList:true, subtree:true});
  }catch(e){}
})();
