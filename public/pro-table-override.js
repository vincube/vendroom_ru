
(function(){
  function applyMobileFit(table, title){
    try{
      var isMobile = (window.matchMedia && window.matchMedia('(max-width: 900px)').matches);
      if (!isMobile) return;
      // simple hide of secondary columns for sales summary
      if (title === 'Отчет по продажам'){
        var headers = Array.prototype.map.call(table.querySelectorAll('thead th'), function(th){
          return (th.textContent||'').trim().toLowerCase();
        });
        var hideMasks = ['адрес','модель','tid','mid','комментарий'];
        var idxs = [];
        headers.forEach(function(h,i){
          hideMasks.forEach(function(mask){
            if (h.indexOf(mask) !== -1) idxs.push(i);
          });
        });
        idxs = Array.from(new Set(idxs));
        table.querySelectorAll('tr').forEach(function(r){
          idxs.forEach(function(i){ var c = r.children[i]; if (c) c.style.display='none'; });
        });
      }
    }catch(e){}
  }

  var orig = window.renderTable;
  if (!orig) return;
  window.renderTable = function(containerId, result, title){
    orig.call(this, containerId, result, title);
    if (title !== 'Отчет по продажам') return;

    try{
      var container = document.getElementById(containerId);
      if (!container) return;
      container.classList.remove('table-responsive', 'dash-table-wrap');
      container.style.overflowX = 'visible';
      container.style.padding = '0';
      container.style.background = 'transparent';
      container.style.border = 'none';
      container.style.boxShadow = 'none';

      var wrap = container.querySelector('.dash-table-wrap');
      var table = (wrap && wrap.querySelector('table')) || container.querySelector('table');
      if (wrap && table){
        // move table out of wrapper to become standalone
        container.innerHTML = '';
        table.classList.add('pro-table','table','table-striped','table-hover');
        container.appendChild(table);
      } else if (table){
        table.classList.add('pro-table','table','table-striped','table-hover');
      }

      if (table) applyMobileFit(table, title);
    }catch(e){}
  };
})();
