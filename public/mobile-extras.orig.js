
// === Safety helpers & polyfills (v15) ===
;(function(){
  try{
    if (typeof Element !== 'undefined'){
      if (!Element.prototype.matches){
        Element.prototype.matches = Element.prototype.msMatchesSelector || Element.prototype.webkitMatchesSelector;
      }
      if (!Element.prototype.closest){
        Element.prototype.closest = function(selector){
          var el = this;
          while (el){
            if (el.matches && el.matches(selector)) return el;
            el = el.parentElement || el.parentNode;
          }
          return null;
        };
      }
    }
  }catch(e){}
  window._evtClosest = function(ev, selector){
    try{
      var t = ev && ev.target ? ev.target : null;
      if (t && typeof t.closest === 'function'){ return t.closest(selector); }
      if (ev && typeof ev.composedPath === 'function'){
        var path = ev.composedPath();
        for (var i=0; i<path.length; i++){
          var n = path[i];
          if (n && n.nodeType === 1 && (n.matches ? n.matches(selector) : (n.msMatchesSelector && n.msMatchesSelector(selector)))) return n;
        }
      }
      var el = (t && t.nodeType===1) ? t : (t && t.parentElement) || null;
      while (el){
        if (el.matches && el.matches(selector)) return el;
        if (el.msMatchesSelector && el.msMatchesSelector(selector)) return el;
        el = el.parentElement || el.parentNode;
      }
    }catch(err){}
    return null;
  };
})();


(function(){
  function $(s,r){ return (r||document).querySelector(s); }
  function $all(s,r){ return Array.from((r||document).querySelectorAll(s)); }
  function isMobile(){ return matchMedia('(max-width:900px)').matches; }
  var PAGE = (location.pathname||"/").replace(/\/+/g,'/');
  function key(k){ return "scale:"+PAGE+":"+k; }

  function computeAutoScale(){
    var BASE = 1280;
    var vw = window.innerWidth || BASE;
    var s = vw/BASE; if (!isFinite(s)||s<=0) s = 1;
    return Math.max(0.6, Math.min(1.0, s));
  }

  
function getScale(name, def){
  var pg = (location.pathname.split('/').pop()||'index.html').toLowerCase();
  var candidates = [
        'scale:' + (location.pathname||'/').replace(/\/+/g,'/') + ':' + name,
'scale:'+pg+':'+name,
    (name==='uiScale'   ? 'scaleUI:'+pg   : null),
    (name==='tableScale'? 'scaleTable:'+pg: null),
    (name==='modalScale'? 'scaleModal:'+pg: null),
    (name==='modalScale'? 'modalFontScale': null),
    name
  ].filter(Boolean);
  for (var i=0; i<candidates.length; i++){
    var raw = localStorage.getItem(candidates[i]);
    var v = parseFloat(raw);
    if (isFinite(v) && v>0) return v;
  }
  return def;
}

  function setScale(name, v){
    v = Math.max(0.5, Math.min(3.0, parseFloat(v)||1));
    localStorage.setItem(key(name), String(v));
  }

  function applyScales(){
  var clamp = function(v, lo, hi){ v=parseFloat(v); if(!isFinite(v)) return lo; if(v<lo) return lo; if(v>hi) return hi; return v; };

    var auto = computeAutoScale();
    var ui = clamp(getScale('uiScale', 1), 0.8, 3.0);
    var tbl = clamp(getScale('tableScale', 1), 0.55, 1.8);
    var mod = clamp(getScale('modalScale', 0.45), 0.6, 2.0);
    var root = document.documentElement;
    root.style.setProperty('--auto-scale', String(auto));
    root.style.setProperty('--user-ui-scale', String(ui));
    root.style.setProperty('--table-font-mult', String(tbl));
    root.style.setProperty('--ui-mult', String(ui));
    root.style.setProperty('--table-mult', String(tbl));
    root.style.setProperty('--modal-font-mult', String((ui||1) * (mod || 0.5)));
    localStorage.setItem('uiScale', String(ui));
    if (window.__applyDesktopScale) window.__applyDesktopScale();
  }

  function buildScalePanel(){
    var back = document.createElement('div'); back.className = 'scale-panel-back';
    var panel = document.createElement('div'); panel.className = 'scale-panel';
    panel.innerHTML = [
      '<div class="hdr"><div>Настройка масштаба</div><button type="button" class="btn-close close-btn">✕</button></div>',
      '<div class="mb-2">Шрифт таблиц <span id="sp-table-val" class="text-muted"></span></div>',
      '<input id="sp-table" type="range" min="0.55" max="1.8" step="0.05" class="form-range mb-3" />',
      '<div class="mb-2">Шрифт интерфейса <span id="sp-ui-val" class="text-muted"></span></div>',
      '<input id="sp-ui" type="range" min="0.8" max="3.0" step="0.05" class="form-range mb-3" />',
      '<div class="mb-2">Шрифт всплывающих панелей <span id="sp-modal-val" class="text-muted"></span></div>',
      '<input id="sp-modal" type="range" min="0.20" max="3.0" step="0.05" class="form-range mb-3" />',
      '<div class="form-check form-switch mb-2"><input id="sp-dock" class="form-check-input" type="checkbox" /><label for="sp-dock" class="form-check-label ms-2">Нижний док-бар</label></div>',
      '<div class="mt-2"><a href="settings.html" class="link-primary">Расширенные настройки…</a></div>'
    ].join('');
    document.body.appendChild(back); document.body.appendChild(panel);

    function open(){ back.classList.add('open'); panel.classList.add('open'); }
    function close(){ back.classList.remove('open'); panel.classList.remove('open'); }

    back.addEventListener('click', close);
    var cbtn = panel.querySelector('.close-btn'); if (cbtn) cbtn.addEventListener('click', close);

    var spTbl = panel.querySelector('#sp-table');
    var spUi = panel.querySelector('#sp-ui');
    var spMod = panel.querySelector('#sp-modal');
    var tv = panel.querySelector('#sp-table-val');
    var uv = panel.querySelector('#sp-ui-val');
    var mv = panel.querySelector('#sp-modal-val');

    // Dock bar toggle
    try{
      var spDock = panel.querySelector('#sp-dock');
      if (spDock){
        var dock = localStorage.getItem('showBottomDock');
        var dockOn = (dock===null) ? true : (dock==='1'||dock==='true');
        spDock.checked = dockOn;
        spDock.addEventListener('change', function(){
          localStorage.setItem('showBottomDock', spDock.checked ? '1':'0');
          setTimeout(function(){ location.reload(); }, 50);
        });
      }
    }catch(e){}


    function sync(){
      spTbl.value = String(getScale('tableScale',1));
      spUi.value  = String(getScale('uiScale',1));
      spMod.value = String(getScale('modalScale', 0.45));
      if (tv) tv.textContent = '×' + Number(spTbl.value).toFixed(2);
      if (uv) uv.textContent = '×' + Number(spUi.value).toFixed(2);
      if (mv) mv.textContent = '×' + Number(spMod.value).toFixed(2);
    }
    sync(); applyScales();

    spTbl.addEventListener('input', function(){ setScale('tableScale', spTbl.value); if (tv) tv.textContent='×'+Number(spTbl.value).toFixed(2); applyScales(); });
    spUi.addEventListener('input', function(){ setScale('uiScale',  spUi.value); if (uv) uv.textContent='×'+Number(spUi.value).toFixed(2); applyScales(); });
    spMod.addEventListener('input', function(){ setScale('modalScale', spMod.value); if (mv) mv.textContent='×'+Number(spMod.value).toFixed(2); applyScales(); });

    window.__openScalePanel = open;
    return {open:open, close:close, node:panel, back:back};
  }

  function ensureFabMenuPosition(){
    var menu = document.getElementById('reports-fab-menu');
    if (menu){ menu.style.right = '16px'; menu.style.bottom = '86px'; menu.style.zIndex = 2147483601; }
  }

  function injectMenuItem(){
    // If we have FAB reports menu, append a "Настройка масштаба" item dynamically
    document.addEventListener('click', function(e){
      var btn = _evtClosest(e, '#fab-reports'); if (!btn) return;
      setTimeout(function(){
        var card = document.querySelector('#reports-fab-menu .fab-menu-card');
        if (!card) return;
        if (card.querySelector('[data-scale-item]')) return;
        var hr = document.createElement('div'); hr.style.height='1px'; hr.style.background='#e5e7eb'; hr.style.margin='6px 0';
        var it = document.createElement('button'); it.type='button'; it.setAttribute('data-scale-item','1'); it.textContent='Настройка масштаба';
        it.addEventListener('click', function(){ if (window.__openScalePanel) window.__openScalePanel(); });
        card.appendChild(hr); card.appendChild(it);
      }, 20);
    });
  }

  function boot(){
    if (!isMobile()) return;
    applyScales();
    buildScalePanel();
    ensureFabMenuPosition();
    injectMenuItem();
    window.addEventListener('resize', applyScales, {passive:true});
  }

  if (document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', boot); } else { boot(); }
})();



// === Column width editor & responsive engine (v11) ===
(function(){
  function $all(s, r){ return Array.from((r||document).querySelectorAll(s)); }
  function pageKey(){ var p=(location.pathname||'/').split('/').pop()||'index.html'; return p.toLowerCase(); }
  function detectType(label){
    var t=(label||'').toLowerCase();
    if (/(^|\s)(id|ид)\b/.test(t)) return 'id';
    if (/кол-во|колич|qty|шт\.?|шт\b/.test(t)) return 'qty';
    if (/сумм|итог|руб|₽|нал\b|без ?нал|оплата|стоим|price|amount|total/.test(t)) return 'money';
    if (/дата|время|time|date/.test(t)) return 'datetime';
    if (/товар|наимен|product|item/.test(t)) return 'product';
    if (/адрес|address|место|автомат|терминал|машин/.test(t)) return 'address';
    if (/статус|status|результат/.test(t)) return 'status';
    if (/коммент|примеч/.test(t)) return 'comment';
    return 'name';
  }
  var DEFAULT_MIN = { id:4, qty:4, money:8, datetime:11, name:14, product:14, address:20, status:8, comment:18 };
  var WEIGHT      = { address:2, id:1, qty:1, money:1, datetime:1, name:1, product:1, status:1, comment:1 };

  function measureChPx(el){
    var test = document.createElement('div');
    test.style.cssText = 'position:absolute;visibility:hidden;width:10ch;padding:0;margin:0;';
    el.appendChild(test);
    var px = test.getBoundingClientRect().width / 10;
    test.remove();
    if (!isFinite(px) || px<=0) px = parseFloat(getComputedStyle(el).fontSize)||10;
    return px;
  }
  function makeSelectorFor(tbl){
    if (tbl.id) return '#'+tbl.id;
    if (tbl.classList.length) return 'table.'+Array.from(tbl.classList).join('.');
    var idx = 1, node = tbl;
    while (node.previousElementSibling){ if (node.previousElementSibling.tagName==='TABLE') idx++; node = node.previousElementSibling; }
    return 'table:nth-of-type('+idx+')';
  }
  function loadUserMin(selector){
    try{ var raw = localStorage.getItem('colMin:'+pageKey()+':'+selector); if (!raw) return null; var o=JSON.parse(raw); if (o&&Array.isArray(o.columns)) return o.columns; }catch(e){} return null;
  }
  function saveUserMin(selector, arr){
    try{ localStorage.setItem('colMin:'+pageKey()+':'+selector, JSON.stringify({columns:arr})); }catch(e){}
  }
  function loadUserPct(selector){
    try{ var raw = localStorage.getItem('colPct:'+pageKey()+':'+selector); if (!raw) return null; var o=JSON.parse(raw); if (o&&Array.isArray(o.pct)) return o.pct; }catch(e){} return null;
  }
  function saveUserPct(selector, arr){
    try{ localStorage.setItem('colPct:'+pageKey()+':'+selector, JSON.stringify({pct:arr})); }catch(e){}
  }
  function collectTables(){
    return $all('table').filter(function(t){ return t.tHead && t.tHead.rows && t.tHead.rows.length; });
  }

  function calcDistribution(tbl){
    var pctOverride = null;
    var hdr = tbl.tHead.rows[0];
    var selector = makeSelectorFor(tbl);
    pctOverride = loadUserPct(selector);
    var n = hdr ? hdr.cells.length : 0; if (!n) return;
    if (pctOverride && Array.isArray(pctOverride) && pctOverride.length===n){
      var arr = pctOverride.map(function(v){ return Math.max(0, Number(v)||0); });
      var sum = arr.reduce(function(a,b){return a+b;},0) || 1;
      arr = arr.map(function(v){ return v/sum*100; });
      for (var i=0;i<n;i++){
        var w = arr[i];
        for (var r=0;r<tbl.tBodies.length;r++){
          var body = tbl.tBodies[r];
          for (var tr of Array.from(body.rows)){ var td = tr.cells[i]; if (td) td.style.width = w.toFixed(2)+'%'; }
        }
        var th = hdr.cells[i]; if (th) th.style.width = w.toFixed(2)+'%';
      }
      return;
    }
    var types = Array.from(hdr.cells).map(function(th){ return th.dataset.colType || detectType((th.textContent||'').trim()); });
    var um = loadUserMin(selector) || [];
    var mins = types.map(function(tp,i){ var v=um[i]; if (v==null) v=DEFAULT_MIN[tp]||10; return Math.max(2, Number(v)||10); });
    var chpx = measureChPx(tbl);
    var pxMin = mins.map(function(ch){ return ch*chpx; });
    var weights = types.map(function(tp){ return WEIGHT[tp]||1; });
    var totalW = tbl.getBoundingClientRect().width;
    if (!isFinite(totalW) || totalW<=0) totalW = (tbl.parentElement||document.body).getBoundingClientRect().width||320;
    var remainingIdx = Array.from({length:n},(_,i)=>i);
    var remainingW = totalW;
    var resultPx = new Array(n).fill(0);
    for (var loop=0; loop<5*n; loop++){
      if (!remainingIdx.length) break;
      var sumWeight = remainingIdx.reduce(function(s,i){ return s + (weights[i]||1); }, 0) || 1;
      var changed = false;
      for (var k=0; k<remainingIdx.length; k++){
        var i = remainingIdx[k];
        var share = (weights[i]||1)/sumWeight;
        var alloc = remainingW * share;
        if (alloc < pxMin[i]){
          resultPx[i] += pxMin[i];
          remainingW -= pxMin[i];
          remainingIdx.splice(k,1); k--;
          changed = true;
        }
      }
      if (!changed){
        remainingIdx.forEach(function(i){
          var share = (weights[i]||1)/sumWeight;
          var alloc = remainingW * share;
          resultPx[i] += alloc;
        });
        remainingIdx = [];
      }
      if (remainingW <= 1) break;
    }
    var toPercent = function(px){ return Math.max(0, (px/totalW)*100); };
    var widths = resultPx.map(toPercent);
    var sumW = widths.reduce(function(a,b){return a+b;},0);
    if (sumW>100){ var coef = 100/sumW; widths = widths.map(function(w){ return w*coef; }); }
    for (var i=0;i<n;i++){
      var w = widths[i];
      for (var r=0;r<tbl.tBodies.length;r++){
        var body = tbl.tBodies[r];
        for (var tr of Array.from(body.rows)){ var td = tr.cells[i]; if (td) td.style.width = w.toFixed(2)+'%'; }
      }
      var th = hdr.cells[i]; if (th) th.style.width = w.toFixed(2)+'%';
    }
  }

  function applyAll(){
    collectTables().forEach(function(tbl){
      calcDistribution(tbl);
      var hdr = tbl.tHead.rows[0]; if (!hdr) return;
      Array.from(hdr.cells).forEach(function(th, idx){
        var type = th.dataset.colType || detectType((th.textContent||'').trim());
        if (type==='datetime'){
          for (var b=0;b<tbl.tBodies.length;b++){
            for (var tr of Array.from(tbl.tBodies[b].rows)){
              var td = tr.cells[idx]; if (!td) continue;
              var raw = (td.textContent||'').trim();
              var nn = raw.replace(/,\s*/,"\n").replace(/(\d{2}:\d{2}:\d{2})\.\d+/, "$1");
              if (nn!==raw) td.textContent = nn;
              td.style.whiteSpace = 'pre-wrap';
            }
          }
        }
      });
    });
  }
  window.__applyColWidths = applyAll;

  function buildColsPanel(){
    var back = document.createElement('div'); back.className = 'cols-panel-back';
    var panel = document.createElement('div'); panel.className = 'cols-panel';
    var tables = collectTables();
    var html = '<div class="hdr"><div>Ширина таблиц</div><button type="button" class="btn-close close-btn">✕</button></div>';
    if (!tables.length){ html += '<div class="muted">Таблицы не найдены на странице.</div>'; }
    tables.forEach(function(tbl){
      var sel = makeSelectorFor(tbl);
      var hdr = tbl.tHead.rows[0];
      html += '<div class="tbl-block"><div class="tbl-name">'+sel+
              ' <div class="tbl-actions">'+
              '<button type="button" class="btn btn-sm btn-outline-secondary cols-pct" data-table="'+sel+'">Сетка&nbsp;%</button> '+
              '<button type="button" class="btn btn-sm btn-outline-danger cols-reset" data-table="'+sel+'">Сбросить</button>'+
              '</div></div>';
      html += '<div class="grid">';
      var types = Array.from(hdr.cells).map(function(th){ return th.dataset.colType || detectType((th.textContent||'').trim()); });
      var um = loadUserMin(sel) || [];
      for (var i=0; i<hdr.cells.length; i++){
        var label = (hdr.cells[i].textContent||'').trim();
        var tp = types[i];
        var cur = um[i]!=null ? um[i] : (DEFAULT_MIN[tp]||10);
        html += '<label class="col-item">'
              +   '<div class="c-label">'+(i+1)+'. '+label+' <span class="c-type">('+tp+')</span></div>'
              +   '<input class="c-input" data-table="'+sel+'" data-idx="'+i+'" type="number" min="2" max="60" step="1" value="'+cur+'"/>'
              +   '<span class="c-suf">ch</span>'
              + '</label>';
      }
      html += '</div></div>';
    });
    html += '<div class="actions">'
         +  '<div class="d-grid gap-2">'
         +  '  <button type="button" class="btn btn-primary" id="cols-save">Сохранить и применить</button>'
         +  '  <div class="d-flex gap-2">'
         +  '    <button type="button" class="btn btn-outline-secondary flex-fill" id="cols-export">Экспорт JSON</button>'
         +  '    <label class="btn btn-outline-secondary flex-fill mb-0">Импорт JSON<input id="cols-import" type="file" accept="application/json" hidden></label>'
         +  '  </div>'
         +  '</div>'
         +  '</div>';
    panel.innerHTML = html;
    document.body.appendChild(back); document.body.appendChild(panel);

    function open(){ back.classList.add('open'); panel.classList.add('open'); }
    function close(){ back.classList.remove('open'); panel.classList.remove('open'); }
    back.addEventListener('click', close);
    var cbtn = panel.querySelector('.close-btn'); if (cbtn) cbtn.addEventListener('click', close);

    panel.addEventListener('input', function(e){
      var inp = _evtClosest(e, '.c-input'); if (!inp) return;
      var sel = inp.getAttribute('data-table'); var idx = parseInt(inp.getAttribute('data-idx'),10);
      var all = Array.from(panel.querySelectorAll('.c-input[data-table="'+sel+'"]'));
      var arr = []; for (var i=0;i<all.length;i++){ arr[i] = Math.max(2, Number(all[i].value)||10); }
      saveUserMin(sel, arr);
      window.__applyColWidths && window.__applyColWidths();
    });
    panel.addEventListener('click', function(e){
      var btnPct = _evtClosest(e, '.cols-pct');
      if (btnPct){
        var sel = btnPct.getAttribute('data-table');
        var tbl = document.querySelector(sel);
        if (!tbl || !tbl.tHead) { alert('Таблица не найдена: '+sel); return; }
        var n = tbl.tHead.rows[0].cells.length;
        var current = loadUserPct(sel) || new Array(n).fill(0);
        var dlg = document.createElement('div'); dlg.className = 'pct-editor';
        var html2 = '<div class="pct-row"><div class="pct-title">Сетка процентов для '+sel+'</div></div>';
        html2 += '<div class="pct-grid">';
        for (var i=0;i<n;i++){ var val = current[i] ? Number(current[i]) : 0; html2 += '<div class="pct-item"><div>'+(i+1)+'</div><input type="number" min="0" max="100" step="1" value="'+val+'" data-idx="'+i+'"><span>%</span></div>'; }
        html2 += '</div><div class="d-flex gap-2 mt-2"><button type="button" class="btn btn-sm btn-primary pct-apply">Применить</button><button type="button" class="btn btn-sm btn-outline-secondary pct-cancel">Отмена</button></div>';
        dlg.innerHTML = html2;
        btnPct.parentElement.appendChild(dlg);
        function closeDlg(){ dlg.remove(); }
        dlg.querySelector('.pct-cancel').addEventListener('click', closeDlg);
        dlg.querySelector('.pct-apply').addEventListener('click', function(){
          var vals = Array.from(dlg.querySelectorAll('input[type="number"]')).map(function(inp){ return Math.max(0, Number(inp.value)||0); });
          var sum = vals.reduce(function(a,b){return a+b;},0);
          if (sum <= 0){ alert('Сумма процентов должна быть > 0'); return; }
          saveUserPct(sel, vals); try{ window.dispatchEvent(new Event('colwidths:changed')); }catch(e){}
          window.__applyColWidths && window.__applyColWidths();
          closeDlg();
        });
        return;
      }
      var btnReset = _evtClosest(e, '.cols-reset');
      if (btnReset){
        var sel2 = btnReset.getAttribute('data-table');
        localStorage.removeItem('colMin:'+pageKey()+':'+sel2);
        localStorage.removeItem('colPct:'+pageKey()+':'+sel2);
        window.__applyColWidths && window.__applyColWidths();
        var inputs = panel.querySelectorAll('.c-input[data-table="'+sel2+'"]');
        inputs.forEach(function(inp){
          var idx = Number(inp.getAttribute('data-idx'))||0;
          var tbl = document.querySelector(sel2);
          var tp = 'name';
          if (tbl && tbl.tHead){ var th = tbl.tHead.rows[0].cells[idx]; if (th){ var label=(th.textContent||'').trim(); tp = detectType(label); } }
          inp.value = DEFAULT_MIN[tp] || 10;
        });
        return;
      }
    });
    var btnExport = panel.querySelector('#cols-export');
    if (btnExport){
      btnExport.addEventListener('click', function(){
        try{
          var dump = {};
          for (var i=0;i<localStorage.length;i++){
            var k = localStorage.key(i);
            if (/^(colMin|colPct):/.test(k)){ dump[k] = localStorage.getItem(k); }
          }
          var blob = new Blob([JSON.stringify(dump, null, 2)], {type:'application/json'});
          var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'table-widths.json'; a.click();
          setTimeout(function(){ URL.revokeObjectURL(a.href); }, 500);
        }catch(err){ console.error(err); }
      });
    }
    var inpImport = panel.querySelector('#cols-import');
    if (inpImport){
      inpImport.addEventListener('change', function(){
        var f = inpImport.files && inpImport.files[0]; if (!f) return;
        var rd = new FileReader();
        rd.onload = function(){ try{
          var data = JSON.parse(rd.result||'{}');
          Object.keys(data||{}).forEach(function(k){
            if (/^(colMin|colPct):/.test(k)){ localStorage.setItem(k, data[k]); }
          });
          window.__applyColWidths && window.__applyColWidths();
        }catch(err){ alert('Ошибка импорта: '+err); } };
        rd.readAsText(f);
      });
    }

    window.__openColsPanel = open;
    return {open:open, close:close, node:panel, back:back};
  }

  document.addEventListener('click', function(e){
    var btn = _evtClosest(e, '#sp-cols'); if (!btn) return;
    if (!window.__openColsPanel){ buildColsPanel(); }
    window.__openColsPanel && window.__openColsPanel();
  });

  if (document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', function(){ applyAll(); }); } else { applyAll(); }
  window.addEventListener('resize', function(){ applyAll(); }, {passive:true});
  window.addEventListener('orientationchange', function(){ applyAll(); }, {passive:true});
})();



// === Universal FAB for mobile (v12) ===
(function(){
  function isMobile(){ return matchMedia('(max-width: 900px)').matches; }
  function $(s,r){ return (r||document).querySelector(s); }
  function $all(s,r){ return Array.from((r||document).querySelectorAll(s)); }
  if (!isMobile()) return;
  if ($('#fab-container')) return;
  var wrap = document.createElement('div');
  wrap.id = 'fab-container';
  wrap.className = 'fab-container';
  wrap.innerHTML = '<button id="fab-filters" type="button" class="fab-btn" title="Фильтры">🔎</button>' +
                   '<button id="fab-refresh" type="button" class="fab-btn" title="Обновить">↻</button>' +
                   '<button id="fab-menu" type="button" class="fab-btn" title="Отчёты">≡</button>' +
                   '<button id="fab-settings" type="button" class="fab-btn" title="Настройки">⚙️</button>';
  document.body.appendChild(wrap);
  var menu = document.createElement('div');
  menu.id = 'fab-pop';
  menu.className = 'fab-pop';
  menu.hidden = true;
  menu.innerHTML = '<div class="fab-card"></div>';
  document.body.appendChild(menu);
  function buildMenu(){
    var card = menu.querySelector('.fab-card'); card.innerHTML='';
    var items = [];
    $all('#nav-tab .nav-link').forEach(function(a){ var txt=(a.textContent||'').trim(); var href=a.getAttribute('href')||''; if (txt) items.push({txt:txt, href:href}); });
    if (!items.length){
      $all('a.nav-link,.nav a.nav-link').forEach(function(a){ var txt=(a.textContent||'').trim(); var href=a.getAttribute('href')||''; if (txt&&href) items.push({txt:txt, href:href}); });
    }
    if (!items.length){
      [['Сводка','dashboard.html#nav-sales'],['Список','dashboard.html#nav-sales-list'],['События','dashboard.html#nav-events'],['Возвраты','dashboard.html#nav-refunds']].forEach(function(p){ items.push({txt:p[0], href:p[1]}); });
    }
    items.forEach(function(it){
      var b = document.createElement('button'); b.className='fab-item'; b.type='button'; b.textContent = it.txt;
      b.addEventListener('click', function(){
        if (it.href && it.href.startsWith('#')){
          var t = document.querySelector('#nav-tab .nav-link[href="'+it.href+'"]'); if (t) t.click();
        }else if (it.href){ location.href = it.href; }
        menu.hidden = true;
      });
      card.appendChild(b);
    });
  }
  function openFilters(){
var fa = $('.filters-area') || $('#filtersContainer') || $('.filters') || $('.controls');
if (fa) {
  try { fa.scrollIntoView({behavior:'smooth', block:'start'}); } catch(e){}
  try {
    fa.classList.add('highlight-filters');
    setTimeout(function(){ fa.classList.remove('highlight-filters'); }, 1500);
  } catch(e){}
  try {
    var first = fa.querySelector('select, input, button');
    if (first && first.focus) first.focus();
  } catch(e){}
}
var menu = document.getElementById('reports-fab-menu'); if (menu) menu.hidden = true;
return;
}
  function tryTimesheetRefresh(){
    var fn = window.reloadTimesheet || window.loadTimesheet || window.loadTimesheetData || window.loadTable || window.handleLoad || null;
    if (typeof fn === 'function'){ try{ fn(); return true; }catch(e){ console.warn(e); } }
    return false;
  }
  $('#fab-filters').addEventListener('click', openFilters);
  $('#fab-refresh').addEventListener('click', function(){ if(!tryTimesheetRefresh()) location.reload(); });
  $('#fab-menu').addEventListener('click', function(){
    if (menu.hidden){ buildMenu(); menu.hidden=false; } else { menu.hidden=true; }
  });
  document.addEventListener('click', function(e){
    if (!menu.hidden && !menu.contains(e.target) && e.target!==$('#fab-menu')) menu.hidden=true;
  });
})();



// === Column drag mode (v12) ===
(function(){
  function pageKey(){ var p=(location.pathname||'/').split('/').pop()||'index.html'; return p.toLowerCase(); }
  var origBuild = window.__buildScalePanel;
  window.__buildScalePanel = function(){
    var p = origBuild ? origBuild() : null;
    try{
      var host = document.querySelector('.scale-panel') || document.body;
      var btn = host.querySelector('#sp-cols');
      if (btn && !host.querySelector('#sp-drag-toggle')){
        var wrap = document.createElement('div'); wrap.className='form-check mt-2';
        wrap.innerHTML = '<input class="form-check-input" type="checkbox" id="sp-drag-toggle">'
                       + '<label class="form-check-label" for="sp-drag-toggle">Регулирование ширины пальцем</label>';
        btn.parentElement.insertBefore(wrap, btn.nextSibling);
        var cb = wrap.querySelector('#sp-drag-toggle');
        var key = 'colDragEnabled:'+pageKey();
        var stored = localStorage.getItem(key);
        var def = localStorage.getItem('colDragDefault') || '0';
        cb.checked = (stored===null) ? (def==='1' || def==='true') : (stored==='1');
        cb.addEventListener('change', function(){
          localStorage.setItem(key, cb.checked?'1':'0');
          if (cb.checked) enableDrag(); else disableDrag();
        });
        setTimeout(function(){ cb.dispatchEvent(new Event('change')); }, 0);
      }
    }catch(e){ console.warn('drag-toggle', e); }
    return p;
  };

  function isEnabled(){ return localStorage.getItem('colDragEnabled:'+pageKey())==='1'; }
  function collectTables(){ return Array.from(document.querySelectorAll('table')).filter(function(t){return t.tHead && t.tHead.rows && t.tHead.rows.length;}); }
  function makeSelectorFor(tbl){
    if (tbl.id) return '#'+tbl.id;
    if (tbl.classList.length) return 'table.'+Array.from(tbl.classList).join('.');
    var idx=1, node=tbl; while(node.previousElementSibling){ if (node.previousElementSibling.tagName==='TABLE') idx++; node=node.previousElementSibling; }
    return 'table:nth-of-type('+idx+')';
  }
  function loadPct(sel){
    try{ var p=localStorage.getItem('colPct:'+pageKey()+':'+sel); if (!p) return null; var o=JSON.parse(p); return o && o.pct; }catch(e){ return null; }
  }
  function savePct(sel, arr){
    try{ localStorage.setItem('colPct:'+pageKey()+':'+sel, JSON.stringify({pct:arr})); }catch(e){}
  }
  function currentPct(tbl){
    var sel = makeSelectorFor(tbl);
    var n = tbl.tHead.rows[0].cells.length;
    var cur = loadPct(sel);
    if (cur && cur.length===n) return cur.slice();
    var total = tbl.getBoundingClientRect().width || 1;
    var arr = [];
    var ths = Array.from(tbl.tHead.rows[0].cells);
    for (var i=0;i<n;i++){ var w = ths[i].getBoundingClientRect().width; arr.push(Math.max(0, Math.round(w/total*100))); }
    return arr;
  }

  var disposers = [];
  function enableDrag(){
    disableDrag();
    if (!isEnabled()) return;
    collectTables().forEach(function(tbl){
      var header = (window.getHeaderRow ? window.getHeaderRow(tbl) : (tbl.tHead && tbl.tHead.rows && tbl.tHead.rows[0])) || (function(t){var th=t&&t.querySelector('tr th'); return th? th.closest('tr'): t.querySelector('tr');})(tbl);
      var sel = makeSelectorFor(tbl);
      var n = header.cells.length;
      var pct = currentPct(tbl);
      for (let i=0;i<n;i++){
        var th = header.cells[i];
        var h = document.createElement('div');
        h.className = 'col-handle';
        h.title = 'Потяните, чтобы изменить ширину';
        th.style.position='relative';
        th.appendChild(h);
        var startX=0, startPct = pct.slice(), totalW=0;
        function onStart(ev){
          if (ev && ev.cancelable) ev.preventDefault();
          startX = (ev.touches ? ev.touches[0].clientX : ev.clientX);
          startPct = pct.slice();
          totalW = (tbl.tHead && tbl.tHead.scrollWidth) || tbl.scrollWidth || tbl.getBoundingClientRect().width || 1;
          document.addEventListener('mousemove', onMove);
          document.addEventListener('touchmove', onMove, {passive:false});
          document.addEventListener('mouseup', onEnd);
          document.addEventListener('touchend', onEnd, {passive:false});
        }
        function onMove(ev){
          if (ev.touches) if (ev && ev.cancelable) ev.preventDefault();
          var x = (ev.touches ? ev.touches[0].clientX : ev.clientX);
          var dx = x - startX;
          var dPct = (dx/totalW)*100;
          var j = i;
          var k = (j < n-1) ? j+1 : (j>0 ? j-1 : null);
          if (k===null) return;
          var pNew = startPct.slice();
          pNew[j] = Math.max(0, startPct[j] + dPct);
          pNew[k] = Math.max(0, startPct[k] - dPct);
          var sum = pNew.reduce((a,b)=>a+b,0) || 1;
          pNew = pNew.map(v=> v/sum*100);
          applyPct(tbl, pNew);
          pct = pNew;
        }
        function onEnd(){
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('touchmove', onMove, {passive:false});
          document.removeEventListener('mouseup', onEnd);
          document.removeEventListener('touchend', onEnd);
          savePct(sel, pct.map(v=> Math.round(v)));
          try{ window.dispatchEvent(new Event('colwidths:changed')); }catch(e){}
        }
        h.addEventListener('mousedown', onStart);
        h.addEventListener('touchstart', onStart, {passive:false});
        disposers.push(function(){
          h.removeEventListener('mousedown', onStart);
          h.removeEventListener('touchstart', onStart, {passive:false});
          h.remove();
        });
      }
    });
  }
  function disableDrag(){
    while(disposers.length){ try{ disposers.pop()(); }catch(e){} }
  }
  function applyPct(tbl, arr){
    var n = tbl.tHead.rows[0].cells.length;
    for (var i=0;i<Math.min(n, arr.length); i++){
      var w = Math.max(0, arr[i]);
      var th = tbl.tHead.rows[0].cells[i];
      if (th) th.style.width = w.toFixed(2)+'%';
      for (var b=0;b<tbl.tBodies.length; b++){
        var body = tbl.tBodies[b];
        for (var tr of Array.from(body.rows)){
          var td = tr.cells[i]; if (td) td.style.width = w.toFixed(2)+'%';
        }
      }
    }
  }
  if (document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', function(){ if (isEnabled()) enableDrag(); }); }
  else { if (isEnabled()) enableDrag(); }
  window.addEventListener('resize', function(){ if (isEnabled()) enableDrag(); }, {passive:true});
  window.__colDragEnable = enableDrag;
  window.__colDragDisable = disableDrag;

document.addEventListener('shown.bs.tab', function(e){
  try{
    var t = e && e.target && e.target.getAttribute && e.target.getAttribute('data-bs-target');
    if (t === '#nav-machines'){
      // Force-enable drag on 'Автоматы' page
      try{ var pg=(location.pathname.split('/').pop()||'index.html').toLowerCase(); localStorage.setItem('colDragEnabled:'+pg,'1'); }catch(_){}
      if (window.__colDragEnable) window.__colDragEnable();
      // Re-arm multiple times to catch async table render
      var tries=0; var iv=setInterval(function(){
        tries++;
        if (window.__colDragEnable) window.__colDragEnable();
        // ensure handles exist on machines table specifically
        var mt = document.getElementById('machines-table');
        if (mt && mt.tHead && mt.tHead.rows && mt.tHead.rows[0]){
          var ok = !!mt.tHead.rows[0].querySelector('.col-handle');
          if (ok || tries>10){ clearInterval(iv); }
        }else if (tries>15){ clearInterval(iv); }
      }, 150);
    }
  }catch(_){}
}, {passive:true});
})();


;(function(){
  document.addEventListener('click', function(e){
    var b = e.target && e.target.closest && _evtClosest(e, '#fab-settings');
    if (!b) return;
    if (e && e.cancelable) e.preventDefault();
    if (window.__openScalePanel) window.__openScalePanel();
    else buildScaleFallback();
  }, true);
})();




// [removed duplicate scale fallback to avoid conflicts]



    ;(function(){
      var __SEED_VER='v2'; var seededKey = 'colSeeded:'+__SEED_VER+':'+ (location.pathname.split('/').pop()||'index.html').toLowerCase();
      if (localStorage.getItem(seededKey)==='1') return;
      fetch('table-widths.defaults.json').then(function(r){ if(!r.ok) throw new Error(); return r.json(); }).then(function(data){
        try{
          Object.keys(data||{}).forEach(function(k){
            if (/^(colMin|colPct):/.test(k) && localStorage.getItem(k)==null){
              localStorage.setItem(k, data[k]);
            }
          });
          localStorage.setItem(seededKey, '1');
          if (window.__applyColWidths) window.__applyColWidths();
        }catch(e){}
      }).catch(function(){});
    })();
    


// === Inject extras into ANY font/scale popup (v14) ===
(function(){
  function pageKey(){ var p=(location.pathname||'/').split('/').pop()||'index.html'; return p.toLowerCase(); }
  function once(node){ if (node.__colExtrasInstalled) return true; node.__colExtrasInstalled = true; return false; }
  function ensureControls(panel){
    if (!panel) return;
    if (once(panel)) return;
    try{
      var hasRanges = panel.querySelector('input[type="range"]');

      // export/import buttons for widths right inside popup
      if (!panel.querySelector('.ce-export')){
        var ex = document.createElement('div'); ex.className='block d-grid gap-2 mt-2 ce-export';
        ex.innerHTML = '<button type="button" class="btn btn-outline-secondary" id="ce-export-btn">Экспорт ширин (JSON)</button> '
                     + '<label class="btn btn-outline-secondary mb-0">Импорт ширин<input id="ce-import" type="file" accept="application/json" hidden></label>';
        panel.appendChild(ex);
        var pg = (location.pathname.split('/').pop()||'index.html').toLowerCase();
        ex.querySelector('#ce-export-btn').addEventListener('click', function(){
          try{
            var dump = {};
            for (var i=0;i<localStorage.length;i++){
              var k = localStorage.key(i);
              if (/^(colMin|colPct):/.test(k) && k.indexOf(':'+pg+':')>0){ dump[k] = localStorage.getItem(k); }
            }
            var blob = new Blob([JSON.stringify(dump, null, 2)], {type:'application/json'});
            var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'table-widths_'+pg+'.json'; a.click();
            setTimeout(function(){ URL.revokeObjectURL(a.href); }, 500);
          }catch(err){ console.error(err); }
        });
        ex.querySelector('#ce-import').addEventListener('change', function(){
          var f = this.files && this.files[0]; if (!f) return;
          var rd = new FileReader();
          rd.onload = function(){ try{
            var data = JSON.parse(rd.result||'{}');
            Object.keys(data||{}).forEach(function(k){
              if (/^(colMin|colPct):/.test(k)){ localStorage.setItem(k, data[k]); }
            });
            if (window.__applyColWidths) window.__applyColWidths();
            if (localStorage.getItem('colDragEnabled:'+pg)==='1' && window.__colDragEnable) window.__colDragEnable();
          }catch(e){ alert('Ошибка импорта: '+e); } };
          rd.readAsText(f);
        });
      }
    
      if (!hasRanges) { panel.__colExtrasInstalled = false; return; }
      // header gear
      if (!panel.querySelector('.ce-gear')){
        var hdr = panel.querySelector('.hdr') || panel.querySelector('.modal-header') || panel.querySelector('header') || panel;
        var g = document.createElement('button');
        g.type='button'; g.className='btn btn-light ce-gear'; g.title='Регулировка столбцов';
        /* gear removed */ g.textContent=''; g.style.display='none';
        g.style.margin='6px 0';
        g.addEventListener('click', function(){ if (window.__openColsPanel) window.__openColsPanel(); else document.dispatchEvent(new Event('click', {bubbles:true})); });
        /* gear node not appended */
      }
      // action block at bottom
      if (!panel.querySelector('#sp-cols')){
        var wrap = document.createElement('div'); wrap.className='block mt-2';
        /* width button removed */
        /* width button removed */
      }
      if (!panel.querySelector('#sp-drag-toggle')){
        var wrap2 = document.createElement('div'); wrap2.className='block form-check mt-1';
        wrap2.innerHTML = '<input class="form-check-input" type="checkbox" id="sp-drag-toggle">'
                        + '<label class="form-check-label" for="sp-drag-toggle">Регулирование ширины пальцем</label>';
        panel.appendChild(wrap2);
        var cb = wrap2.querySelector('#sp-drag-toggle');
        cb.checked = localStorage.getItem('colDragEnabled:'+pageKey())==='1';
        cb.addEventListener('change', function(){
          localStorage.setItem('colDragEnabled:'+pageKey(), cb.checked?'1':'0');
          if (cb.checked && window.__colDragEnable) window.__colDragEnable();
          if (!cb.checked && window.__colDragDisable) window.__colDragDisable();
        });
      }
      // live hooks for sliders (preview)
      panel.querySelectorAll('input[type="range"]').forEach(function(r){
        if (r.__liveHook) return;
        r.__liveHook = true;
        r.addEventListener('input', function(){
          if (window.__applyDesktopScale) window.__applyDesktopScale();
          if (window.__applyColWidths) window.__applyColWidths();
        });
      });
      // open columns panel on click
      panel.addEventListener('click', function(e){
        /* width editor disabled */
      });
    }catch(e){ console.warn('inject extras error', e); }
  }
  // try on ready
  function scan(){
    var candidates = Array.from(document.querySelectorAll('.scale-panel, .scale-fallback, #scalePanel, .modal.show, .offcanvas.show, .modal, .offcanvas'));
    candidates.forEach(function(p){ ensureControls(p); });
  }
  if (document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', scan);
  } else { scan(); }
  // observe DOM to catch lazy-created popups
  var mo = new MutationObserver(function(muts){
    for (var m of muts){
      m.addedNodes && m.addedNodes.forEach(function(n){
        if (!(n instanceof HTMLElement)) return;
        if (n.querySelector && (n.matches('.modal, .offcanvas, .scale-panel, .scale-fallback') || n.querySelector('input[type="range"]'))){
          ensureControls(n);
        }
      });
    }
  });
  mo.observe(document.documentElement, {childList:true, subtree:true});
})();



// === Drag engine upgrades (v16) ===
(function(){
  function pageKey(){ var p=(location.pathname||'/').split('/').pop()||'index.html'; return p.toLowerCase(); }
  function isEnabled(){ return localStorage.getItem('colDragEnabled:'+pageKey())==='1'; }
  function $all(s,r){ return Array.from((r||document).querySelectorAll(s)); }

  function getHeaderRow(tbl){
    if (!tbl) return null;
    if (tbl.tHead && tbl.tHead.rows && tbl.tHead.rows.length) return tbl.tHead.rows[0];
    var thCell = tbl.querySelector('tr th');
    if (thCell) return thCell.closest('tr');
    return tbl.querySelector('tr');
  }
  window.getHeaderRow = getHeaderRow;

  window.__collectTablesForDrag = function(){
    return $all('table').filter(function(t){
      var hr = getHeaderRow(t);
      return !!hr && hr.cells && hr.cells.length;
    });
  };

  var enable = window.__colDragEnable;
  var disable = window.__colDragDisable;
  function applyPct(tbl, arr){
    var hr = getHeaderRow(tbl); if (!hr) return;
    var n = hr.cells.length;
    for (var i=0;i<Math.min(n, arr.length); i++){
      var w = Math.max(0, arr[i]);
      var th = hr.cells[i];
      if (th) th.style.width = w.toFixed(2)+'%';
      for (var b=0;b<tbl.tBodies.length; b++){
        var body = tbl.tBodies[b];
        for (var tr of Array.from(body.rows)){
          var td = tr.cells[i]; if (td) td.style.width = w.toFixed(2)+'%';
        }
      }
    }
  }
  window.__applyPctToTable = applyPct;

  function rearm(){
    if (isEnabled() && typeof enable === 'function') enable();
    if (window.__applyColWidths) window.__applyColWidths();
  }

  document.addEventListener('shown.bs.tab', rearm);
  document.addEventListener('click', function(e){
    var a = _evtClosest(e, '.nav-link, [role=\"tab\"], [data-bs-toggle=\"tab\"]');
    if (a){ setTimeout(rearm, 30); }
  }, true);

  var mo = new MutationObserver(function(muts){
    var touched = false;
    for (var m of muts){
      if (m.addedNodes && m.addedNodes.length){
        for (var n of m.addedNodes){
          if (n && n.querySelector && n.querySelector('table')) { touched = true; break; }
        }
      }
      if (touched) break;
    }
    if (touched) setTimeout(rearm, 10);
  });
  mo.observe(document.body, {childList:true, subtree:true});

  window.addEventListener('resize', function(){ if (isEnabled()) setTimeout(rearm, 0); }, {passive:true});
  window.addEventListener('orientationchange', function(){ if (isEnabled()) setTimeout(rearm, 0); }, {passive:true});
})();

// === Optional server sync for widths (disabled by default) ===
;(function(){
  var ENABLE_SYNC = (window.COLWIDTHS_SYNC===true);
  if (!ENABLE_SYNC) return;
  function pageKey(){ return (location.pathname.split('/').pop()||'index.html').toLowerCase(); }
  function userKey(){ try{ return (window.currentUserId || window.USER_ID || window.USER || '').toString(); }catch(e){ return ''; } }
  function composePayload(){
    var out = {};
    var pg = pageKey();
    for (var i=0;i<localStorage.length;i++){
      var k = localStorage.key(i);
      if (/^(colMin|colPct):/.test(k) && k.indexOf(':'+pg+':')>0){
        out[k] = localStorage.getItem(k);
      }
    }
    return out;
  }
  async function syncUp(){
    try{
      var uid = userKey(); if (!uid) return;
      var res = await fetch('/api/col-widths', {method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify({userId: uid, page: pageKey(), data: composePayload()})});
    }catch(e){}
  }
  async function syncDown(){
    try{
      var uid = userKey(); if (!uid) return;
      var res = await fetch('/api/col-widths?userId='+encodeURIComponent(uid)+'&page='+encodeURIComponent(pageKey()));
      if (!res.ok) return;
      var data = await res.json();
      if (data && typeof data==='object'){
        Object.keys(data).forEach(function(k){ localStorage.setItem(k, data[k]); });
        if (window.__applyColWidths) window.__applyColWidths();
        if (window.__colDragEnable && localStorage.getItem('colDragEnabled:'+pageKey())==='1') window.__colDragEnable();
      }
    }catch(e){}
  }
  if (document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', syncDown, {once:true}); } else { syncDown(); }
  window.addEventListener('colwidths:changed', function(){ syncUp(); });
})();


// === Global pointer-based column drag (v18) ===
;(function(){
  function pageKey(){ return (location.pathname.split('/').pop()||'index.html').toLowerCase(); }
  function makeSelectorFor(tbl){
    try{
      if (tbl.id) return '#'+tbl.id;
      if (tbl.classList && tbl.classList.length) return 'table.'+Array.from(tbl.classList).join('.');
      var idx=1, node=tbl; while(node && node.previousElementSibling){ if (node.previousElementSibling.tagName==='TABLE') idx++; node=node.previousElementSibling; }
      return 'table:nth-of-type('+idx+')';
    }catch(e){ return 'table'; }
  }
  function headerRow(tbl){
    if (tbl.tHead && tbl.tHead.rows && tbl.tHead.rows.length) return tbl.tHead.rows[0];
    var th = tbl.querySelector('tr th'); if (th) return th.closest('tr');
    return tbl.querySelector('tr');
  }
  function currentPct(tbl){
    var hr = headerRow(tbl); if (!hr) return [];
    var total = (tbl.getBoundingClientRect().width||1);
    var arr = [];
    for (var i=0;i<hr.cells.length;i++){
      var w = hr.cells[i].getBoundingClientRect().width;
      arr.push( Math.max(0, (w/total)*100) );
    }
    return arr;
  }
  function applyPct(tbl, arr){
    var hr = headerRow(tbl); if (!hr) return;
    try{ tbl.style.tableLayout='fixed'; }catch(e){}
    var n = hr.cells.length;
    for (var i=0;i<Math.min(n, arr.length); i++){
      var w = Math.max(0, arr[i]);
      var th = hr.cells[i];
      if (th) th.style.width = w.toFixed(2)+'%';
      for (var b=0;b<tbl.tBodies.length; b++){
        var body = tbl.tBodies[b];
        for (var tr of Array.from(body.rows)){
          var td = tr.cells[i]; if (td) td.style.width = w.toFixed(2)+'%';
        }
      }
    }
  }
  function savePct(sel, arr){
    try{ localStorage.setItem('colPct:'+pageKey()+':'+sel, JSON.stringify({pct: arr})); }catch(e){}
    try{ window.dispatchEvent(new Event('colwidths:changed')); }catch(e){}
  }
  var dragging = null;
  function onDown(e){
    var t = (e.target && e.target.classList && e.target.classList.contains('col-handle')) ? e.target : null;
    if (!t){ return; }
    if (e && e.cancelable) e.preventDefault();
    var th = t.closest('th'); if (!th) return;
    var tbl = th.closest('table'); if (!tbl) return;
    var hr = headerRow(tbl); if (!hr) return;
    try{ tbl.style.tableLayout='fixed'; }catch(e){}
    var idx = Array.prototype.indexOf.call(hr.cells, th); if (idx<0) return;
    var n = hr.cells.length;
    var pct = currentPct(tbl);
    var startX = e.clientX || (e.touches && e.touches[0].clientX) || 0;
    var totalW = (tbl.tHead && tbl.tHead.scrollWidth) || tbl.scrollWidth || tbl.getBoundingClientRect().width || 1;
    var sel = makeSelectorFor(tbl);
    dragging = {tbl:tbl, idx:idx, n:n, pct:pct, startX:startX, totalW:totalW, sel:sel};
    try{ if (t.setPointerCapture && e.pointerId!=null) t.setPointerCapture(e.pointerId); }catch(_){}
    window.addEventListener('pointermove', onMove, {passive:false});
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
  function onMove(e){
    if (!dragging) return;
    if (e && e.cancelable) e.preventDefault();
    var x = e.clientX || (e.touches && e.touches[0].clientX) || dragging.startX;
    var dx = x - dragging.startX;
    var dPct = (dx/dragging.totalW)*100;
    var j = dragging.idx;
    var k = (j < dragging.n-1) ? j+1 : (j>0 ? j-1 : null);
    if (k===null) return;
    var pNew = dragging.pct.slice();
    pNew[j] = Math.max(0, dragging.pct[j] + dPct);
    pNew[k] = Math.max(0, dragging.pct[k] - dPct);
    var sum = pNew.reduce(function(a,b){return a+b;},0) || 1;
    pNew = pNew.map(function(v){ return v/sum*100; });
    applyPct(dragging.tbl, pNew);
    dragging.pct = pNew;
  }
  function onUp(e){
    if (!dragging) return;
    savePct(dragging.sel, dragging.pct.map(function(v){ return Math.round(v); }));
    window.removeEventListener('pointermove', onMove, {passive:false});
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    dragging = null;
  }
  window.addEventListener('pointerdown', onDown, {passive:false});
})();

// === Responsive font baseline (v19) ===
(function(){
  function clamp(v,min,max){ return Math.max(min, Math.min(max, v)); }
  function computeBasePx(){
    var w = window.innerWidth  || 360;
    var h = window.innerHeight || 640;
    var d = Math.min(w, h);
    var base = Math.round(clamp(d * 0.048, 16, 26));
    var dpr = window.devicePixelRatio || 1;
    if (dpr > 1){
      base = Math.round(base * Math.min(1 + (dpr-1)*0.35, 1.6));
    }
    return base;
  }
  function pageKey(){ return (location.pathname.split('/').pop()||'index.html').toLowerCase(); }
  window.__applyDesktopScale = function(){
    var ui = parseFloat(localStorage.getItem('scaleUI:'+pageKey()) || '1') || 1;
    var tbl = parseFloat(localStorage.getItem('scaleTable:'+pageKey()) || '1') || 1;
    var base = computeBasePx();
    document.documentElement.style.fontSize = base + 'px'; // 1rem
    document.documentElement.style.setProperty('--ui-mult', ui);
    document.documentElement.style.setProperty('--table-mult', tbl);
    if (window.__applyColWidths) window.__applyColWidths();
  };
  function debounced(fn, t){ var tm; return function(){ clearTimeout(tm); tm=setTimeout(fn, t||50); }; }
  var onResize = debounced(function(){ window.__applyDesktopScale && window.__applyDesktopScale(); }, 50);
  if (document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', function(){ window.__applyDesktopScale && window.__applyDesktopScale(); }); }
  else { window.__applyDesktopScale && window.__applyDesktopScale(); }
  window.addEventListener('resize', onResize, {passive:true});
  window.addEventListener('orientationchange', onResize, {passive:true});
})();


// === Safe navigation & link rewrite (v19) ===
(function(){
  var MAP = {'#sales-report':'#nav-sales','#sales-list':'#nav-sales-list','#events':'#nav-events','#refunds':'#nav-refunds'};
  function fixHref(a){
    try{
      var href = a.getAttribute('href')||'';
      if (!href) return;
      if (/^reports\.html/i.test(href)){
        var hash = href.indexOf('#')>=0 ? href.slice(href.indexOf('#')) : '';
        var mapped = MAP[hash] || hash || '';
        a.setAttribute('href', 'dashboard.html' + mapped);
      }
    }catch(e){}
  }
  function scan(){
    document.querySelectorAll('a[href]').forEach(fixHref);
    var brand = document.querySelector('a.brand, .navbar-brand a, a#brand, a[href="reports.html"]');
    if (brand) brand.setAttribute('href', 'dashboard.html');
  }
  if (document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', scan); } else { scan(); }
  document.addEventListener('click', function(e){
    var a = _evtClosest(e, 'a[href]'); if (!a) return;
    fixHref(a);
  }, true);
  (function ensureFabHome(){
    var card = document.querySelector('#fab-pop .fab-card'); if (!card) return;
    var hasHome = Array.prototype.some.call(card.querySelectorAll('.fab-item'), function(b){ return /домой|отчёты/i.test(b.textContent||''); });
    if (!hasHome){
      var b = document.createElement('button'); b.className='fab-item'; b.type='button'; b.textContent='Домой';
      b.addEventListener('click', function(){ location.href='dashboard.html'; });
      card.appendChild(b);
    }
  })();
})();


// === Global pointer drag + handle injection (v20) ===
;(function(){
  function pageKey(){ return (location.pathname.split('/').pop()||'index.html').toLowerCase(); }
  // Enable column drag by default if not set
  try { var __pg = pageKey(); var k='colDragEnabled:'+__pg; if (localStorage.getItem(k)===null) localStorage.setItem(k,'1'); } catch(e){}

  function dragEnabled(){ return localStorage.getItem('colDragEnabled:'+pageKey())==='1'; }
  function headerRow(tbl){
    if (tbl.tHead && tbl.tHead.rows && tbl.tHead.rows.length) return tbl.tHead.rows[0];
    var th = tbl.querySelector('tr th'); if (th) return th.closest('tr');
    return tbl.querySelector('tr');
  }
  function ensureHandles(tbl){
    var hr = headerRow(tbl); if (!hr) return;
    try{ tbl.style.tableLayout='fixed'; }catch(e){}
    for (var i=0;i<hr.cells.length;i++){
      var th = hr.cells[i];
      if (!th) continue;
      if (!th.querySelector('.col-handle')){
        var h = document.createElement('div');
        h.className = 'col-handle';
        h.style.cssText = 'position:absolute;top:0;right:-6px;width:12px;height:100%;cursor:col-resize;';
        th.style.position = 'relative';
        th.appendChild(h);
      }
    }
  }
  function currentPct(tbl){
    var hr = headerRow(tbl); if (!hr) return [];
    var total = (tbl.getBoundingClientRect().width||1);
    var arr = [];
    for (var i=0;i<hr.cells.length;i++){
      var w = hr.cells[i].getBoundingClientRect().width;
      arr.push( Math.max(0, (w/total)*100) );
    }
    var sum = arr.reduce(function(a,b){return a+b;},0)||1;
    return arr.map(function(v){ return v/sum*100; });
  }
  function applyPct(tbl, arr){
    var hr = headerRow(tbl); if (!hr) return;
    try{ tbl.style.tableLayout='fixed'; }catch(e){}
    var n = hr.cells.length;
    for (var i=0;i<Math.min(n, arr.length); i++){
      var w = Math.max(0, arr[i]);
      var th = hr.cells[i];
      if (th) th.style.width = w.toFixed(2)+'%';
      for (var b=0;b<tbl.tBodies.length; b++){
        var body = tbl.tBodies[b];
        for (var r=0; r<body.rows.length; r++){
          var td = body.rows[r].cells[i];
          if (td) td.style.width = w.toFixed(2)+'%';
        }
      }
    }
  }
  function savePct(sel, arr){
    try{ localStorage.setItem('colPct:'+pageKey()+':'+sel, JSON.stringify({pct: arr})); }catch(e){}
    try{ window.dispatchEvent(new Event('colwidths:changed')); }catch(e){}
  }
  function makeSel(tbl){
    if (tbl.id) return '#'+tbl.id;
    if (tbl.classList && tbl.classList.length) return 'table.'+Array.from(tbl.classList).join('.');
    var idx=1, node=tbl; while(node && node.previousElementSibling){ if (node.previousElementSibling.tagName==='TABLE') idx++; node=node.previousElementSibling; }
    return 'table:nth-of-type('+idx+')';
  }
  function collectTables(){
    return Array.from(document.querySelectorAll('table')).filter(function(t){
      var hr = headerRow(t); return !!hr && hr.cells && hr.cells.length>1;
    });
  }

  var drag = null;
  function onPointerDown(e){
    if (!dragEnabled()) return;
    var h = e.target && e.target.classList && e.target.classList.contains('col-handle') ? e.target : null;
    if (!h) return;
    var th = h.closest('th'); if (!th) return;
    var tbl = th.closest('table'); if (!tbl) return;
    var hr = headerRow(tbl); if (!hr) return;
    try{ tbl.style.tableLayout='fixed'; }catch(e){}
    var i = Array.prototype.indexOf.call(hr.cells, th); if (i<0) return;

    if (e && e.cancelable) e.preventDefault();

    var pct = currentPct(tbl);
    drag = {
      tbl: tbl,
      sel: makeSel(tbl),
      i: i,
      n: hr.cells.length,
      startX: e.clientX,
      basePct: pct.slice(),
      totalW: tbl.getBoundingClientRect().width || 1
    };
    h.setPointerCapture && e.pointerId!=null && h.setPointerCapture(e.pointerId);
    window.addEventListener('pointermove', onPointerMove, {passive:false});
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }
  function onPointerMove(e){
    if (!drag) return;
    if (e && e.cancelable) e.preventDefault();
    var dx = (e.clientX - drag.startX);
    var dPct = (dx/drag.totalW)*100;
    var j = drag.i;
    var k = (j < drag.n-1) ? j+1 : (j>0 ? j-1 : null);
    if (k==null) return;
    var pNew = drag.basePct.slice();
    pNew[j] = Math.max(0, drag.basePct[j] + dPct);
    pNew[k] = Math.max(0, drag.basePct[k] - dPct);
    var sum = pNew.reduce(function(a,b){return a+b;},0) || 1;
    pNew = pNew.map(function(v){ return v/sum*100; });
    applyPct(drag.tbl, pNew);
    drag.basePct = pNew;
  }
  function onPointerUp(){
    if (!drag) return;
    savePct(drag.sel, drag.basePct.map(function(v){ return Math.round(v); }));
    window.removeEventListener('pointermove', onPointerMove, {passive:false});
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    drag = null;
  }

  function arm(){
    collectTables().forEach(ensureHandles);
  }

  if (document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', arm); } else { arm(); }
  document.addEventListener('shown.bs.tab', function(){ setTimeout(arm, 30); });
  var mo = new MutationObserver(function(m){ for (var r of m){ if (r.addedNodes && r.addedNodes.length){ setTimeout(arm, 10); break; } } });
  mo.observe(document.body, {childList:true, subtree:true});
  window.addEventListener('pointerdown', onPointerDown, {passive:false});
  window.addEventListener('colDrag:enable', arm);
})();

// === Compact FAB + explicit routes (v20) ===
;(function(){
  function go(h){ location.href = h; }
  function ensureFab(){
    var pop = document.querySelector('#fab-pop'); if (!pop) return;
    var card = pop.querySelector('.fab-card'); if (!card) return;
    var map = [
      ['Продажи (Сводный)','dashboard.html#nav-sales'],
      ['Продажи (Список)','dashboard.html#nav-sales-list'],
      ['События','dashboard.html#nav-events'],
      ['Банк (возвраты)','dashboard.html#nav-refunds'],
      ['Автоматы','dashboard.html#nav-machines'],
      ['Создание/Редактирование','creation.html'],
      ['Управление автоматами','manage-machines.html'],
      ['На главную','dashboard.html'],
      ['Выход','index.html']
    ];
    Array.from(card.querySelectorAll('.fab-item')).forEach(function(btn){
      map.forEach(function(pair){
        if (btn.textContent.trim()===pair[0]){
          btn.onclick = function(){ go(pair[1]); };
        }
      });
    });
  }
  if (document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', ensureFab); } else { ensureFab(); }
})();


// === Robust scale sliders hookup (v21) ===
;(function(){
  function pageKey(){ return (location.pathname.split('/').pop()||'index.html').toLowerCase(); }
  function hookPanel(root){
    if (!root) return;
    var ui = root.querySelector('#sf-ui');
    var tb = root.querySelector('#sf-table');
    function bind(r, key){
      if (!r) return;
      var k = key+':'+pageKey();
      var v = parseFloat(localStorage.getItem(k) || r.value || '1') || 1;
      r.value = v;
      var on = function(ev){
        var val = parseFloat(r.value||'1')||1;
        localStorage.setItem(k, ''+val);
        if (window.__applyDesktopScale) window.__applyDesktopScale();
      };
      r.addEventListener('input', on);
      r.addEventListener('change', on);
    }
    bind(ui, 'scaleUI');
    bind(tb, 'scaleTable');
  }
  hookPanel(document);
  var mo = new MutationObserver(function(muts){
    for (var m of muts){
      m.addedNodes && m.addedNodes.forEach(function(n){
        if (n.querySelector){
          if (n.querySelector('#sf-ui') || n.querySelector('#sf-table')) hookPanel(n);
        }
      });
    }
  });
  mo.observe(document.documentElement, {childList:true, subtree:true});
})();


// === Rebuild FAB menu items explicitly (v21) ===
;(function(){
  function go(h){ location.href = h; }
  var map = [
    ['Продажи (Сводный)','dashboard.html#nav-sales'],
    ['Продажи (Список)','dashboard.html#nav-sales-list'],
    ['События','dashboard.html#nav-events'],
    ['Банк (возвраты)','dashboard.html#nav-refunds'],
    ['Автоматы','dashboard.html#nav-machines'],
    ['Создание/Редактирование','creation.html'],
    ['Управление автоматами','manage-machines.html'],
    ['На главную','dashboard.html'],
    ['Выход','index.html'],
    ['Выход','index.html'],
    ['Настройка масштаба','#open-scale']
  ];
  function build(){
    var pop = document.querySelector('#fab-pop'); if (!pop) return;
    var card = pop.querySelector('.fab-card'); if (!card) return;
    card.innerHTML = '';
    map.forEach(function(p,idx){
      if (idx===5 || idx===8){ var hr=document.createElement('div'); hr.className='fab-sep'; card.appendChild(hr); }
      var b = document.createElement('button');
      b.type='button'; b.className='fab-item'; b.textContent=p[0];
      b.addEventListener('click', function(){
        if (p[1]==='#open-scale'){ var trg=document.querySelector('[data-scale-open]'); if(trg) trg.click(); return; }
        go(p[1]);
      });
      card.appendChild(b);
    });
  }
  if (document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', build); } else { build(); }
})();


// === Fallback applyDesktopScale if missing (v21) ===
if (typeof window.__applyDesktopScale !== 'function'){
  window.__applyDesktopScale = function(){
    var pg = (location.pathname.split('/').pop()||'index.html').toLowerCase();
    var ui = parseFloat(localStorage.getItem('scaleUI:'+pg) || '1') || 1;
    var tb = parseFloat(localStorage.getItem('scaleTable:'+pg) || '1') || 1;
    document.documentElement.style.setProperty('--ui-mult', ui);
    document.documentElement.style.setProperty('--table-mult', tb);
  };
  if (document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', window.__applyDesktopScale); } else { window.__applyDesktopScale(); }
}


// Neutralize legacy filters sheet if present
try{ window.__openFiltersSheet = function(){ try{ var fa=document.querySelector('.filters-area')||document.getElementById('filtersContainer')||document.querySelector('.filters')||document.querySelector('.controls'); if(fa&&fa.scrollIntoView) fa.scrollIntoView({behavior:'smooth', block:'start'}); }catch(e){} }; }catch(e){}


  // Default compact scales for first-time mobile users
  try{
    var isSmallScreen = (window.matchMedia && window.matchMedia('(max-width: 900px)').matches);
    if (isSmallScreen){
      if (!localStorage.getItem('uiScale')) setScale('uiScale','0.95');
      if (!localStorage.getItem('tableFontScale')) setScale('tableScale','0.9');
      if (!localStorage.getItem('modalFontScale')) setScale('modalScale','0.9');
    }
  }catch(e){}
// unified setter to keep compatibility with legacy keys
function setScale(name, val){
  try{
    var pg = (location.pathname.split('/').pop()||'index.html').toLowerCase();
    localStorage.setItem('scale:'+pg+':'+name, String(val));
    if (name==='uiScale')   { localStorage.setItem('scaleUI:'+pg, String(val)); localStorage.setItem('uiScale', String(val)); }
    if (name==='tableScale'){ localStorage.setItem('scaleTable:'+pg, String(val)); localStorage.setItem('tableScale', String(val)); }
    if (name==='modalScale'){ localStorage.setItem('scaleModal:'+pg, String(val)); localStorage.setItem('modalScale', String(val)); localStorage.setItem('modalFontScale', String(val)); }
  }catch(e){}
}