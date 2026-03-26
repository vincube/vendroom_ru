
(function(){
  function isMobile(){ return window.matchMedia('(max-width: 900px)').matches; }
  function $all(s,r){ return Array.from((r||document).querySelectorAll(s)); }
  function chPx(ctxEl){
    var s = document.createElement('span');
    s.textContent='0'; s.style.position='absolute'; s.style.visibility='hidden'; s.style.font='inherit';
    (ctxEl||document.body).appendChild(s);
    var px = s.getBoundingClientRect().width || 8;
    s.remove(); return px;
  }
  function parseMin(v, baseFontPx, chsize){
    if (!v) return 0;
    v = String(v).trim();
    if (/^\d+(\.\d+)?ch$/i.test(v)) return parseFloat(v)*chsize;
    if (/^\d+(\.\d+)?px$/i.test(v)) return parseFloat(v);
    if (/^\d+(\.\d+)?rem$/i.test(v)) return parseFloat(v)*baseFontPx;
    if (/^\d+(\.\d+)?$/.test(v)) return parseFloat(v);
    return 0;
  }
  function ensureColgroup(table, count){
    var cg = table.querySelector('colgroup[data-auto="1"]');
    if (!cg){ cg = document.createElement('colgroup'); cg.setAttribute('data-auto','1'); table.insertBefore(cg, table.firstChild); }
    while (cg.children.length < count){ cg.appendChild(document.createElement('col')); }
    while (cg.children.length > count){ cg.removeChild(cg.lastChild); }
    return cg;
  }
  function collectSpec(table){
    var ths = table.querySelectorAll('thead th');
    if (!ths.length){ ths = table.querySelectorAll('tr:first-child th, tr:first-child td'); }
    var spec = [];
    ths.forEach(function(th){
      var text = (th.textContent||'').trim();
      var fr = parseFloat(th.getAttribute('data-fr')||'NaN');
      var mn = th.getAttribute('data-min')||'';
      var cls = '';
      if (!isFinite(fr)){
        if (/^дата/i.test(text)) {fr=1; mn='10ch';}
        else if (/товар|наименование|продукт/i.test(text)) {fr=3; mn='14ch';}
        else if (/адрес|терминал|автомат/i.test(text)) {fr=3; mn='12ch';}
        else if (/кол-во|шт\.?|количество/i.test(text)) { fr=1; mn='5ch'; cls = 'text-right'; }
        else if (/сумма|итого|нал|безнал|₽|руб/i.test(text)) { fr=2; mn='8ch'; cls = 'text-right'; }
        else {fr=2; mn='10ch';}
      }
      spec.push({fr: fr, min: mn, cls: cls});
      console.log('collectSpec: text=', text, 'cls=', cls);
    });
    console.log('collectSpec: final spec=', spec);
    return spec;
  }
  function applyLayout(table){
    if (!table) return;
    var spec = collectSpec(table);
    if (!spec.length) return;
    var baseFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize)||16;
    var chsize = chPx(table);
    var width = table.parentElement ? table.parentElement.clientWidth : table.clientWidth;
    if (!width || width<100) width = (table.getBoundingClientRect().width||320);
    var minSum = 0, frSum = 0, mins = [];
    spec.forEach(function(c){ var mn = parseMin(c.min, baseFontPx, chsize); mins.push(mn); minSum += mn; frSum += Math.max(0, c.fr); });
    var remain = Math.max(0, width - minSum);
    var cg = ensureColgroup(table, spec.length);
    spec.forEach(function(c, i){
      var share = frSum>0 ? (Math.max(0,c.fr)/frSum) : 0;
      var w = mins[i] + remain*share;
      var col = cg.children[i]; col.style.width = Math.max(24, Math.floor(w)) + 'px';
    });

    Array.from(table.rows).forEach(function(row){
      spec.forEach(function(c, i){
        if (c.cls && row.cells[i]) {
          row.cells[i].classList.add(c.cls);
          console.log('applyLayout: Added class', c.cls, 'to cell', row.cells[i]);
        }
      });
    });

    table.style.tableLayout = 'fixed';
    table.style.width = '100%';
  }
  function applyAll(){
    $all('table').forEach(function(t){
      if (t.querySelector('thead') || t.matches('.table, .data-table, #timesheetTable')) applyLayout(t);
    });
  }
  function debounce(fn, ms){ var to; return function(){ clearTimeout(to); to=setTimeout(fn, ms); }; }
  function boot(){
    if (!isMobile()) return;
    try{ var page=(document.body && document.body.getAttribute('data-page')||'').toLowerCase(); if (page==='dashboard') return; }catch(_){ }
    applyAll();
    window.addEventListener('resize', debounce(applyAll,120), {passive:true});
    window.addEventListener('orientationchange', applyAll, {passive:true});
    window.addEventListener('mdx:scales-changed', applyAll);
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.__applyColumnLayout = applyAll;
})();
