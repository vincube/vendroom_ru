// === Mobile extras (RU clean) ===
// - Масштабы интерфейса, таблиц, модалок (через CSS-переменные)
// - Ресайзер столбцов таблиц с сохранением в localStorage (cw:...)
// - Кнопки FAB: Фильтры, Обновить, Меню + пункт «Масштаб»
// - Простая панель «Масштаб» + экспорт/импорт настроек

;(function(){
  'use strict';

  function $all(sel, root){ return Array.from((root||document).querySelectorAll(sel)); }
  function userId(){ try{ return localStorage.getItem('user_id'); }catch(_){ return null; } }
  function userKey(base){ try{ var u=userId(); return u? (base+':u'+u) : base; }catch(_){ return base; } }
  function clamp(v,a,b){ v=+v||0; return Math.max(a, Math.min(b, v)); }
  function isMobile(){ try{ return matchMedia('(max-width: 900px)').matches; }catch(e){ return true; } }

  // ---------- Масштабы ----------
  window.applyScales = function(){
    try{
      var uiStored  = localStorage.getItem(userKey('uiScale'))  ?? localStorage.getItem('uiScale');
      var tblStored = localStorage.getItem(userKey('tableScale')) ?? localStorage.getItem('tableScale');
      var modStored = localStorage.getItem(userKey('modalFontScale')) ?? localStorage.getItem('modalFontScale');
      var ui  = clamp(parseFloat(uiStored!=null?uiStored:1.00)||1.00, 0.50, 3.00);
      // Default table scale a bit smaller on mobile when not explicitly set
      var tblDefault = isMobile() ? 0.85 : 1.00;
      var tbl = clamp(parseFloat(tblStored!=null?tblStored:tblDefault)||tblDefault, 0.60, 2.40);
      var mod = clamp(parseFloat(modStored!=null?modStored:1.00)||1.00, 0.50, 2.40);
      var root=document.documentElement;
      root.style.setProperty('--ui-mult', String(ui));
      root.style.setProperty('--table-font-mult', String(tbl));
      root.style.setProperty('--modal-font-mult', String(mod));
      root.style.setProperty('--modal-scale', String(mod));
    }catch(e){}
  };
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', window.applyScales); else window.applyScales();

  // Re-apply scales when switching between desktop/mobile emulation without reload
  try{
    var mq = window.matchMedia && window.matchMedia('(max-width: 900px)');
    if (mq && mq.addEventListener) mq.addEventListener('change', function(){ try{ window.applyScales(); }catch(_){ } });
    else if (mq && mq.addListener) mq.addListener(function(){ try{ window.applyScales(); }catch(_){ } });
  }catch(_){ }
  try{ window.addEventListener('resize', function(){ try{ window.applyScales(); }catch(_){ } }); }catch(_){ }

  // --- Defaults loader (applies once, dynamic from server) ---
  async function __applyDefaults(force){
    try{
      var flagKey='uiDefaultsApplied_v2';
      if (!force && localStorage.getItem(flagKey)==='1') return;
      let resp;
      // Try API endpoint first, fallback to static file in /public
      try{
        let r = await fetch('/api/ui/defaults', { headers:{'Accept':'application/json'} });
        if (!r.ok) throw new Error('api not ok');
        resp = await r.json();
      }catch(_){
        let r2 = await fetch('/vendroom-ui-config.json', { headers:{'Accept':'application/json'} });
        if (!r2.ok && !force) return; // give up silently if not forced
        try{ resp = await r2.json(); }catch(e){ resp = {}; }
      }
      var sc = resp.scales||{}; ['uiScale','tableScale','modalFontScale','modalScale'].forEach(function(k){ var v=sc[k]; if (v!=null && (force || localStorage.getItem(k)==null || String(localStorage.getItem(k)).length===0)) { try{ localStorage.setItem(userKey(k), String(v)); }catch(_){ } localStorage.setItem(k, String(v)); } });
      var cw = resp.colWidths||{};
      Object.keys(cw).forEach(function(k){
        var v = cw[k];
        // write original key
        if (force || localStorage.getItem(k)==null){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(_){ } }
        // also add mode-specific aliases if missing (cw:m: and cw:d:)
        try{
          var m = /^cw:([md]):/.exec(k);
          var hasMode = !!m;
          var baseKey = hasMode ? k.replace(/^cw:[md]:/,'cw:/') : k;
          // ensure cw:m: and cw:d: exist for this base
          ['m','d'].forEach(function(mode){
            var alias = baseKey.replace(/^cw:\//, 'cw:'+mode+':/');
            if (force || localStorage.getItem(alias)==null){ localStorage.setItem(alias, JSON.stringify(v)); }
          });
        }catch(_){ }
      });
      // Apply colPct from defaults if present
      try{
        var cp = resp.colPct || {};
        Object.keys(cp).forEach(function(k){
          var v = cp[k];
          if (force || localStorage.getItem(k)==null){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(_){ } }
        });
      }catch(_){ }
      // Build percentage widths for current page from cw if colPct is missing
      try{
        var pathNow = location.pathname;
        Object.keys(cw).forEach(function(k){
          var m = /^cw:(?:[md]:)?(\/[^:]+):(.*)$/.exec(k);
          if (!m) return; var p = m[1], sel = m[2];
          
          // Only set if not already present
          var pctKey = 'colPct:'+p+':'+sel;
          if (localStorage.getItem(pctKey)!=null && !force) return;
          var arr = cw[k]; if (!Array.isArray(arr)) return;
          var sum = arr.reduce(function(a,b){ var v=+b||0; return a + (v>0?v:0); }, 0);
          if (sum<=0) return;
          var pct = arr.map(function(v){ var n=+v||0; return Math.max(0.5, (n>0 ? (n*100/sum) : 0)); });
          var total = Math.round(pct.reduce(function(a,b){return a+b;},0)*100)/100;
          var diff = Math.round((100-total)*100)/100; pct[pct.length-1] += diff;
          try{ localStorage.setItem(pctKey, JSON.stringify({ pct: pct })); }catch(_){ }
        });
      }catch(_){ }
      if (resp.colResizeEnabled!=null && (force || localStorage.getItem('colResizeEnabled')==null)){ localStorage.setItem('colResizeEnabled', String(resp.colResizeEnabled)); }
      localStorage.setItem(flagKey,'1');
      window.applyScales && window.applyScales();
      try{ if (window.applyAll) window.applyAll(); }catch(_){ }
      try{ if (window.TableResizer && window.TableResizer.applyAll) window.TableResizer.applyAll(); }catch(_){ }
    }catch(_){ }
  }
  __applyDefaults(false);

  // ---------- Переключатель ресайза столбцов ----------
  function colEnabled(){ try{ var v=localStorage.getItem('colResizeEnabled'); if(v===null){ localStorage.setItem('colResizeEnabled','0'); return false; } return v!=='0'; }catch(_){ return false; } }
  function setColEnabled(on){ try{ localStorage.setItem('colResizeEnabled', on?'1':'0'); }catch(_){ } }
  window.colResizeEnabled = colEnabled; window.setColResizeEnabled = setColEnabled;
  try{ document.body.classList.toggle('colres-off', !colEnabled()); }catch(_){ }

  // ---------- Сохранение ширин столбцов ----------
  function keyForTable(tbl){
    try{
      var id = tbl.id ? ('#'+tbl.id) : '';
      if (!id){ var idx=1, n=tbl; while(n.previousElementSibling){ if (n.previousElementSibling.tagName==='TABLE') idx++; n=n.previousElementSibling; } id = 'table:nth-of-type('+idx+')'; }
      var mode = (isMobile() ? 'm' : 'd');
      return 'cw:'+mode+':'+location.pathname+':'+id;
    }catch(_){ return 'cw:table'; }
  }
  function saveWidths(tbl, arr){ try{ localStorage.setItem(keyForTable(tbl), JSON.stringify(arr)); }catch(_){ } }
  function loadWidths(tbl){ try{ var raw=localStorage.getItem(keyForTable(tbl)); var v=raw && JSON.parse(raw); return Array.isArray(v)?v:null; }catch(_){ return null; } }
  function ensureColGroup(tbl){
    var cg = tbl.querySelector('colgroup.__auto');
    var columnCount = (tbl.tHead && tbl.tHead.rows[0]) ? tbl.tHead.rows[0].cells.length : (tbl.rows[0] ? tbl.rows[0].cells.length : 0);
    if (!cg){ cg=document.createElement('colgroup'); cg.className='__auto'; tbl.insertBefore(cg, tbl.firstChild); }
    while (cg.children.length < columnCount){ cg.appendChild(document.createElement('col')); }
    while (cg.children.length > columnCount){ cg.removeChild(cg.lastChild); }
    return cg;
  }
  function setColWidth(tbl, colIndex, w){
    var cg = ensureColGroup(tbl);
    var col = cg.children[colIndex]; if (!col) return;
    col.style.width = Math.max(24, Math.round(w))+'px';
  }
  function measureHeaderWidths(tbl){
    var ths = (tbl.tHead && tbl.tHead.rows[0]) ? tbl.tHead.rows[0].cells : (tbl.rows[0] ? tbl.rows[0].cells : []);
    var out = [];
    for (var i=0;i<ths.length;i++){ out.push(Math.max(24, Math.round(ths[i].getBoundingClientRect().width))); }
    return out;
  }
  function applyWidths(tbl, arr){ if (!arr) return; ensureColGroup(tbl); for (var c=0;c<arr.length;c++){ var w=+arr[c]||0; if (w>0) setColWidth(tbl, c, w); } }

  // ---------- Ресайзер столбцов (грипсы) ----------
  function removeGrips(tbl){ try{ tbl.querySelectorAll('.col-grip').forEach(function(n){ n.remove(); }); tbl.__gripsReady=false; }catch(_){ } }
  function addGrips(tbl){
    if (!colEnabled()){ removeGrips(tbl); return; }
    var header = (tbl.tHead && tbl.tHead.rows[0]) ? tbl.tHead.rows[0] : (tbl.querySelector('tr')||null);
    if (!header) return; var cells = header.children; if (!cells || !cells.length) return;
    // Создаём colgroup и выставляем стартовые ширины (если нет сохранённых)
    var saved = loadWidths(tbl); if (!saved){ applyWidths(tbl, measureHeaderWidths(tbl)); } else { applyWidths(tbl, saved); }
    for (var i=0;i<cells.length;i++)(function(idx){
      var th=cells[idx]; th.style.position='relative'; if (th.querySelector('.col-grip')) return;
      var g=document.createElement('div'); g.className='col-grip'; g.style.cssText='position:absolute;top:0;right:0;width:10px;height:100%;cursor:col-resize;user-select:none;touch-action:none;z-index:3;'; th.appendChild(g);
      var startX=0, startW=0, neighbor=(idx<cells.length-1)?idx+1:(idx>0?idx-1:null), MINW=24, guide=null;
      function startGuide(x){ guide=document.createElement('div'); guide.style.cssText='position:fixed;top:0;bottom:0;left:'+x+'px;border-left:2px solid #3b82f6;z-index:2147483000;pointer-events:none;'; document.body.appendChild(guide); }
      function moveGuide(x){ if (guide) guide.style.left = x+'px'; }
      function stopGuide(){ if (guide){ guide.remove(); guide=null; } }
      function currentColWidths(){ var cg=ensureColGroup(tbl); var arr=[]; for (var i2=0;i2<cg.children.length;i2++){ var cs=cg.children[i2].style.width; var w=parseFloat(cs)||measureHeaderWidths(tbl)[i2]||0; arr.push(w); } return arr; }
      function move(ev){ if (ev && ev.cancelable) ev.preventDefault(); var x=(ev.touches&&ev.touches[0])?ev.touches[0].clientX:ev.clientX; var dx=x-startX; var nw=Math.max(MINW, Math.round(startW+dx)); moveGuide(x);
        var container = tbl.closest('.table-container'); var scrollMode = container && container.classList.contains('table-mode-scroll');
        if (scrollMode || neighbor==null){ setColWidth(tbl, idx, nw); }
        else { var widths=currentColWidths(); var n0=widths[neighbor]; var delta=nw-startW; delta=Math.min(delta, n0-MINW); delta=Math.max(delta, MINW-startW); setColWidth(tbl, idx, startW+delta); setColWidth(tbl, neighbor, n0-delta); }
      }
      function up(){ document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.removeEventListener('touchmove', move); document.removeEventListener('touchend', up); stopGuide(); var widths=currentColWidths(); saveWidths(tbl, widths); document.body.classList.remove('col-resizing'); th.classList.remove('col-highlight'); }
      g.addEventListener('mousedown', function(ev){ ev.preventDefault(); startX=ev.clientX; startW=parseFloat(getComputedStyle(th).width); document.body.classList.add('col-resizing'); th.classList.add('col-highlight'); document.addEventListener('mousemove', move); document.addEventListener('mouseup', up); });
      g.addEventListener('mousedown', function(ev){ startGuide(ev.clientX); });
      g.addEventListener('touchstart', function(ev){ startX=ev.touches[0].clientX; startW=parseFloat(getComputedStyle(th).width); startGuide(startX); document.body.classList.add('col-resizing'); th.classList.add('col-highlight'); document.addEventListener('touchmove', move, {passive:false}); document.addEventListener('touchend', up); }, {passive:true});
    })(i);
  }

  function applyAll(){
    // Передаём управление современному процентному ресайзеру, если он подключён
    if (window.TableResizer && typeof window.TableResizer.applyAll==='function'){ window.TableResizer.applyAll(); return; }
    // Фолбэк: выключаем старые грипсы
    $all('th .col-grip').forEach(function(n){ try{ n.remove(); }catch(_){ } });
  }
  window.applyAll = applyAll; window.__colDragEnable = applyAll;
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', applyAll); else applyAll();
  window.addEventListener('resize', applyAll, {passive:true}); window.addEventListener('orientationchange', applyAll, {passive:true});
  try{ var mo=new MutationObserver(function(muts){ for (var i=0;i<muts.length;i++){ var added=Array.from(muts[i].addedNodes||[]); if (added.some(function(n){ return (n.tagName==='TABLE') || (n.querySelector && n.querySelector('table')); })){ applyAll(); break; } } }); mo.observe(document.documentElement, {childList:true, subtree:true}); }catch(_){ }

  // Shortcut на десктопе: Ctrl/Cmd+Shift+R — включить/выключить ресайз
  document.addEventListener('keydown', function(e){ try{ if (isMobile()) return; var key=(e.key||'').toLowerCase(); if ((e.ctrlKey||e.metaKey) && e.shiftKey && key==='r'){ setColEnabled(!colEnabled()); applyAll(); e.preventDefault(); } }catch(_){ } }, {passive:false});

  // ---------- Панель «Масштаб» ----------
  if (isMobile() && !window.__openScaleSheet){
    var back=document.createElement('div'); back.className='scale-sheet-back'; back.hidden=true;
    var sheet=document.createElement('div'); sheet.className='scale-sheet';
    sheet.innerHTML = '<div class="hdr"><div class="ttl">Масштаб</div><button type="button" class="btn-close" aria-label="Закрыть"></button></div>'+
                       '<div class="rows"></div>'+
                       '<div class="bar"><button type="button" class="btn btn-light btn-sm" data-act="reset">Сброс</button><div class="spacer"></div><button type="button" class="btn btn-primary btn-sm" data-act="close">Готово</button></div>';
    document.body.appendChild(back); document.body.appendChild(sheet);
    var rows = sheet.querySelector('.rows');
    // Переключатель ресайза
    var rowToggle=document.createElement('div'); rowToggle.className='row row-colres';
    rowToggle.innerHTML='<div class="lab">Перетаскивание столбцов</div><div class="ctrl"><label class="colres-switch"><input type="checkbox" class="colres-toggle"><span>Вкл</span></label><div class="val state">Вкл</div></div>';
    rows.appendChild(rowToggle);
    var chk=rowToggle.querySelector('.colres-toggle'), state=rowToggle.querySelector('.state'); chk.checked=!!colEnabled(); state.textContent=chk.checked?'Вкл':'Выкл';
    chk.addEventListener('change', function(){ setColEnabled(chk.checked); state.textContent=chk.checked?'Вкл':'Выкл'; try{ document.body.classList.toggle('colres-off', !chk.checked); }catch(_){ } applyAll(); });
    // Слайдеры масштабов
    function mkRow(label, key, min, max, step, defv){
      var row=document.createElement('div'); row.className='row';
      row.innerHTML='<div class="lab">'+label+'</div><div class="ctrl"><button type="button" class="minus">−</button><input type="range" min="'+min+'" max="'+max+'" step="'+step+'"><button type="button" class="plus">+</button><div class="val">×1.00</div></div>';
      rows.appendChild(row);
      var rng=row.querySelector('input'), minus=row.querySelector('.minus'), plus=row.querySelector('.plus'), val=row.querySelector('.val');
      var kU = userKey(key);
      var v = parseFloat(localStorage.getItem(kU) ?? localStorage.getItem(key)); if(!isFinite(v)) v=defv;
      rng.value=String(v); val.textContent='×'+(+v).toFixed(2);
      function setVal(nv){ nv=Math.max(min, Math.min(max, nv)); rng.value=String(nv); val.textContent='×'+(+nv).toFixed(2); try{ localStorage.setItem(kU, String(nv)); localStorage.setItem(key, String(nv)); }catch(_){ } window.applyScales && window.applyScales(); }
      rng.addEventListener('input', function(){ setVal(parseFloat(rng.value||defv)); }, {passive:true});
      minus.addEventListener('click', function(){ setVal((+rng.value||defv) - step*5); });
      plus.addEventListener('click', function(){ setVal((+rng.value||defv) + step*5); });
      return row;
    }
    mkRow('Масштаб интерфейса','uiScale',0.60,3.00,0.01,1.00);
    mkRow('Масштаб таблиц','tableScale',0.60,2.40,0.01,1.00);
    mkRow('Масштаб модальных окон','modalFontScale',0.50,2.40,0.01,1.00);
    function close(){ back.hidden=true; sheet.classList.remove('on'); }
    sheet.querySelector('.btn-close').addEventListener('click', close); back.addEventListener('click', close);
    sheet.querySelector('[data-act="close"]').addEventListener('click', close);
    sheet.querySelector('[data-act="reset"]').addEventListener('click', async function(){
      try{
        // Очистить масштабы и ширины
        ['uiScale','tableScale','modalFontScale','modalScale'].forEach(function(k){ try{ localStorage.removeItem(k); localStorage.removeItem(userKey(k)); }catch(_){ } });
        try{ var keys=[]; for (var i=0;i<localStorage.length;i++){ var k=localStorage.key(i); if (k && (k.indexOf('cw:')===0 || k.indexOf('colPct:')===0)) keys.push(k); } keys.forEach(function(k){ localStorage.removeItem(k); }); }catch(_){ }
        // Загрузить дефолтный конфиг и применить как обычный импорт
        let cfg=null;
        try{
          let r = await fetch('/api/ui/defaults', { headers:{'Accept':'application/json'} });
          if (!r.ok) throw new Error('api not ok');
          cfg = await r.json();
        }catch(_){
          let r2 = await fetch('/vendroom-ui-config.json', { headers:{'Accept':'application/json'} });
          if (!r2.ok) throw new Error('fallback not ok');
          cfg = await r2.json();
        }
        // Применить через applyCfg (как обычный импорт)
        if (window.__applyUiCfg) window.__applyUiCfg(cfg);
        if (window.applyScales) window.applyScales();
        try{ if (window.applyAll) window.applyAll(); }catch(_){ }
        try{ if (window.TableResizer && window.TableResizer.applyAll) window.TableResizer.applyAll(); }catch(_){ }
      }catch(_){ }
    });
    // Экспорт/Импорт
    try{
      var bar = sheet.querySelector('.bar'); var _file=document.createElement('input'); _file.type='file'; _file.accept='application/json'; _file.hidden=true; bar.prepend(_file);
      var btnExp=document.createElement('button'); btnExp.type='button'; btnExp.className='btn btn-outline-secondary btn-sm me-2'; btnExp.textContent='Экспорт';
      var btnImp=document.createElement('button'); btnImp.type='button'; btnImp.className='btn btn-outline-secondary btn-sm me-2'; btnImp.textContent='Импорт';
      bar.prepend(btnImp); bar.prepend(btnExp);
      function collectCfg(){ var cfg={scales:{},colWidths:{},colPct:{},colResizeEnabled:null}; try{cfg.scales.uiScale=localStorage.getItem(userKey('uiScale'))||localStorage.getItem('uiScale')||''; cfg.scales.tableScale=localStorage.getItem(userKey('tableScale'))||localStorage.getItem('tableScale')||''; cfg.scales.modalFontScale=localStorage.getItem(userKey('modalFontScale'))||localStorage.getItem('modalFontScale')||''; cfg.scales.modalScale=localStorage.getItem(userKey('modalScale'))||localStorage.getItem('modalScale')||''; var en=localStorage.getItem('colResizeEnabled'); if(en!=null) cfg.colResizeEnabled=en;}catch(_){ } try{ for (var i=0;i<localStorage.length;i++){ var k=localStorage.key(i); if (k && k.indexOf('cw:')===0){ try{ cfg.colWidths[k]=JSON.parse(localStorage.getItem(k)||'null'); }catch(_){ } } if (k && k.indexOf('colPct:')===0){ try{ cfg.colPct[k]=JSON.parse(localStorage.getItem(k)||'null'); }catch(_){ } } } }catch(_){ } return cfg; }
      function applyCfg(cfg){ if(!cfg||typeof cfg!=='object') return; try{ if(cfg.scales){ if(cfg.scales.uiScale){ localStorage.setItem(userKey('uiScale'),cfg.scales.uiScale); localStorage.setItem('uiScale',cfg.scales.uiScale); } if(cfg.scales.tableScale){ localStorage.setItem(userKey('tableScale'),cfg.scales.tableScale); localStorage.setItem('tableScale',cfg.scales.tableScale); } if(cfg.scales.modalFontScale){ localStorage.setItem(userKey('modalFontScale'),cfg.scales.modalFontScale); localStorage.setItem('modalFontScale',cfg.scales.modalFontScale); } if(cfg.scales.modalScale){ localStorage.setItem(userKey('modalScale'),cfg.scales.modalScale); localStorage.setItem('modalScale',cfg.scales.modalScale); } } if(cfg.colResizeEnabled!=null) localStorage.setItem('colResizeEnabled', String(cfg.colResizeEnabled)); }catch(_){ } try{ if(cfg.colWidths){ Object.keys(cfg.colWidths).forEach(function(k){ try{ localStorage.setItem(k, JSON.stringify(cfg.colWidths[k])); }catch(_){ } }); } if(cfg.colPct){ var u=userId(); Object.keys(cfg.colPct).forEach(function(k){ try{ var rest=k.replace(/^colPct:(?:u[^:]*:)?/,''); var k2 = 'colPct'+(u?':u'+u:'')+':'+rest; localStorage.setItem(k2, JSON.stringify(cfg.colPct[k])); }catch(_){ } }); } }catch(_){ } try{ window.applyScales && window.applyScales(); window.applyAll && window.applyAll(); if (window.TableResizer && window.TableResizer.applyAll) window.TableResizer.applyAll(); }catch(_){ } }
      try{ window.__applyUiCfg = applyCfg; }catch(_){ }
      btnExp.addEventListener('click', function(){ try{ var cfg=collectCfg(); var blob=new Blob([JSON.stringify(cfg,null,2)], {type:'application/json'}); var a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='vendroom-ui-config.json'; document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1200); }catch(e){ alert('Не удалось экспортировать: '+e); } });
      btnImp.addEventListener('click', function(){ _file.click(); });
      // Импорт2: подтянуть конфиг по умолчанию без выбора файла
      // Импорт2 отключён (заменён логикой Сброса)
      _file.addEventListener('change', function(){ var f=_file.files && _file.files[0]; if(!f) return; var fr=new FileReader(); fr.onload=function(){ try{ var cfg=JSON.parse(String(fr.result||'{}')); applyCfg(cfg); alert('Импорт успешно применён'); }catch(e){ alert('Некорректный файл: '+e); } }; fr.readAsText(f,'utf-8'); _file.value=''; });
    }catch(_){ }
    window.__openScaleSheet = function(){ back.hidden=false; sheet.classList.add('on'); };
  }

  // ---------- FAB (Фильтры/Обновить/Меню) ----------
  if (isMobile() && !document.getElementById('fab-container')){
    window.__toggleFilters = function(){ try{ var el=null; var trig=document.querySelector('.nav-link.active [data-bs-toggle="offcanvas"][data-bs-target], [data-bs-toggle="offcanvas"][data-bs-target*="filter"]'); if (trig){ var tgt=trig.getAttribute('data-bs-target'); el=tgt && document.querySelector(tgt); } if (!el && window.__currentFiltersId){ el=document.querySelector(window.__currentFiltersId); } if (!el){ el=document.querySelector('.offcanvas[id*="filter" i]'); } if (el){ var isShown=el.classList.contains('show'); if (window.bootstrap && window.bootstrap.Offcanvas){ var oc=window.bootstrap.Offcanvas.getOrCreateInstance(el); if (isShown) oc.hide(); else oc.show(); } else { if (isShown){ el.classList.remove('show'); el.style.visibility='hidden'; } else { el.classList.add('show'); el.style.visibility='visible'; } } return true; } }catch(_){ } return false; };
    var wrap=document.createElement('div'); wrap.id='fab-container'; wrap.className='fab-container';
    wrap.innerHTML = ''+
      '<button id="fab-filters" type="button" class="fab-btn" title="Фильтры" aria-label="Фильтры"><i class="bi bi-funnel-fill"></i></button>'+
      '<button id="fab-refresh" type="button" class="fab-btn" title="Обновить" aria-label="Обновить">↻</button>'+
      '<button id="fab-menu" type="button" class="fab-btn" title="Меню" aria-label="Меню">☰</button>';
    document.body.appendChild(wrap);
    var f=document.getElementById('fab-filters'); if (f) f.addEventListener('click', function(e){ if (e && e.cancelable) e.preventDefault(); window.__toggleFilters && window.__toggleFilters(); });
    var r=document.getElementById('fab-refresh');
    if (r) r.addEventListener('click', function(e){
      if (e && e.cancelable) e.preventDefault();
      try{
        // Always mirror the top nav "Обновить" button first (runSilentDbSync + refreshActiveTab)
        var navRefresh = document.getElementById('nav-refresh-link');
        if (navRefresh){
          navRefresh.click();
          try{ window.__lastRefreshAt = Date.now(); }catch(_){}
          if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
          return;
        }
        // Prefer scoped refresh of active view
        if (window.__refreshActiveView && window.__refreshActiveView()){ try{ window.__lastRefreshAt=Date.now(); }catch(_){} if (e && e.stopImmediatePropagation) e.stopImmediatePropagation(); return; }
        // On dashboard: refresh only the active table/tab, not whole page
        var page = (document.body && document.body.getAttribute('data-page')) || '';
        if (String(page).toLowerCase()==='dashboard'){
          var active = document.querySelector('#nav-tab .nav-link.active');
          var id = active && active.id;
          if (id){
            if (id==='nav-sales-tab' && typeof window.handleLoadSales==='function') { try{ window.__lastRefreshAt=Date.now(); }catch(_){} window.handleLoadSales(); if (e && e.stopImmediatePropagation) e.stopImmediatePropagation(); return; }
            if (id==='nav-sales-list-tab' && typeof window.handleLoadSalesList==='function') { try{ window.__lastRefreshAt=Date.now(); }catch(_){} window.handleLoadSalesList(); if (e && e.stopImmediatePropagation) e.stopImmediatePropagation(); return; }
            if (id==='nav-events-tab' && typeof window.handleLoadEvents==='function') { try{ window.__lastRefreshAt=Date.now(); }catch(_){} window.handleLoadEvents(); if (e && e.stopImmediatePropagation) e.stopImmediatePropagation(); return; }
            if (id==='nav-refunds-tab' && typeof window.handleLoadRefunds==='function') { try{ window.__lastRefreshAt=Date.now(); }catch(_){} window.handleLoadRefunds(); if (e && e.stopImmediatePropagation) e.stopImmediatePropagation(); return; }
            if (id==='nav-machines-tab' && typeof window.loadMachinesReport==='function') { try{ window.__lastRefreshAt=Date.now(); }catch(_){} window.loadMachinesReport(); if (e && e.stopImmediatePropagation) e.stopImmediatePropagation(); return; }
          }
          // No handler found — do nothing (avoid full reload on dashboard)
          return;
        }
        // For other pages, fallback to safe reload
        try{ location.reload(); }catch(_){}
      }catch(_){ }
    });

    var pop=document.createElement('div'); pop.id='fab-pop'; pop.className='fab-pop'; pop.hidden=true; pop.innerHTML='<div class="fab-card"></div>'; document.body.appendChild(pop);
    function links(){ var arr=[]; try{ document.querySelectorAll('#nav-tab .nav-link').forEach(function(a){ var txt=(a.textContent||'').trim(); var href=a.getAttribute('data-bs-target')||a.getAttribute('href')||''; if (txt && href) arr.push({txt:txt, href:href}); }); }catch(_){ }  if (!arr.length){ arr=[
      {txt:'Продажи (Сводка)', href:'dashboard.html#sales-summary'},
      {txt:'Продажи (база)', href:'dashboard.html#sales-list-db'},
      {txt:'Банк (возвраты)', href:'dashboard.html#refunds'},
      {txt:'Автоматы', href:'dashboard.html#machines'},
      {txt:'Создание', href:'creation.html'},
      {txt:'Управл.', href:'timesheet.html'},
      {txt:'Журнал движений', href:'inventory_log.html'},
      {txt:'Маршруты', href:'route_journal.html'},
      {txt:'Настройки', href:'settings.html'}
    ]; } return arr; }
    function openMenu(){ var card=pop.querySelector('.fab-card'); card.innerHTML=''; var hdr=document.createElement('div'); hdr.className='fab-sec-hdr'; hdr.textContent='Навигация'; card.appendChild(hdr); links().forEach(function(it){ var b=document.createElement('button'); b.type='button'; b.className='fab-menu-item'; (function(){ var label=it.txt||''; try{ var hrefL=String(it.href||'').toLowerCase(); if (hrefL.indexOf('settings.html')>=0) label='Настройки'; else if (hrefL.indexOf('#nav-management')>=0 || hrefL.indexOf('timesheet')>=0) label='Управл.'; else if (hrefL.indexOf('#nav-machines')>=0) label='Автоматы'; else if (hrefL.indexOf('creation.html')>=0 || hrefL.indexOf('#nav-creation')>=0) label='Создание'; }catch(_){ } b.textContent=label||it.txt||''; })(); b.addEventListener('click', function(){ pop.hidden=true; document.body.classList.remove('fab-menu-open'); if ((it.href||'').charAt(0)==='#'){ if (it.href==='#open-settings'){ if (window.__openScaleSheet) window.__openScaleSheet(); else location.href='settings.html'; return; } var tab=document.querySelector('#nav-tab .nav-link[href="'+it.href+'"], #nav-tab .nav-link[data-bs-target="'+it.href+'"]'); if (tab){ tab.click(); return; } } location.href=it.href; }); card.appendChild(b); }); var sep=document.createElement('div'); sep.className='fab-sep'; card.appendChild(sep); var scaleBtn=document.createElement('button'); scaleBtn.type='button'; scaleBtn.className='fab-menu-item'; scaleBtn.textContent='Масштаб'; scaleBtn.addEventListener('click', function(){ pop.hidden=true; document.body.classList.remove('fab-menu-open'); if (window.__openScaleSheet) window.__openScaleSheet(); }); card.appendChild(scaleBtn); pop.hidden=false; document.body.classList.add('fab-menu-open'); }
    var m=document.getElementById('fab-menu');
    if (m){
      function handleFabMenuClick(e){
        if (e && e.cancelable) e.preventDefault();
        if (pop.hidden) openMenu();
        else { pop.hidden=true; document.body.classList.remove('fab-menu-open'); }
      }
      function handleDocClick(e){
        var t=e.target;
        if (t.closest('#fab-menu')||t.closest('#fab-pop')) return;
        pop.hidden=true;
        document.body.classList.remove('fab-menu-open');
      }
      m.addEventListener('click', handleFabMenuClick);
      document.addEventListener('click', handleDocClick);
      try{
        window.__disableLegacyFabMenu = function(){
          try{ m.removeEventListener('click', handleFabMenuClick); }catch(_){}
          try{ document.removeEventListener('click', handleDocClick); }catch(_){}
        };
      }catch(_){}
    }
  }
})();
