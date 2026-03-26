(function(){
  function normalize(s){ return (s||'').toString().toLowerCase().normalize('NFKD'); }
  function attachHotSearchTo(container, placeholder){
    try{
      if(!container) return;
      var table = container.querySelector('table');
      if(!table || !table.tBodies || !table.tBodies[0]) return;
      // Avoid duplicate toolbar
      if(container.querySelector('.unified-toolbar')) return;

      var tb = table.tBodies[0];
      var wrap = document.createElement('div');
      wrap.className = 'unified-toolbar';
      wrap.innerHTML = '<div class="unified-search"><span class="ico">⌕</span><input type="search" placeholder="'+(placeholder||'Поиск…')+'"></div>';
      container.insertBefore(wrap, container.firstChild);

      var input = wrap.querySelector('input');
      var rows = Array.from(tb.rows||[]);

      function apply(){
        var q = normalize(input.value);
        rows.forEach(function(tr){
          var txt = normalize(tr.innerText);
          var match = (!q || txt.indexOf(q) !== -1);
          tr.style.display = match ? '' : 'none';
        });
      }
      input.addEventListener('input', apply);
    }catch(e){ /* no-op */ }
  }

  // Public hook
  window.__unifiedHotSearch = { attachHotSearchTo: attachHotSearchTo };
})();