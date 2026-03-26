// Percent-based table column resizer with colgroup
;(function(){
  'use strict';
  // Bootstrap: hide tables until widths are applied (prevents column jumping)
  (function(){
    try{
      var st = document.createElement('style');
      st.id = 'colpct-boot';
      st.textContent = '.__colpct_boot .table,.__colpct_boot .table-responsive table{visibility:hidden}';
      document.head.appendChild(st);
      document.documentElement.classList.add('__colpct_boot');
    }catch(_){ }
  })();


  function isMobile(){ try{ return matchMedia('(max-width: 900px)').matches; }catch(e){ return true; } }
  function $all(sel, root){ return Array.from((root||document).querySelectorAll(sel)); }
  function colEnabled(){ try{ var v=localStorage.getItem('colResizeEnabled'); return v===null ? true : v!=='0'; }catch(_){ return true; } }
  function hostWidth(tbl){ var host = tbl.closest('.table-container') || tbl.closest('.table-responsive') || tbl.parentElement || tbl; var cs=getComputedStyle(host); var padL=parseFloat(cs.paddingLeft)||0, padR=parseFloat(cs.paddingRight)||0; return Math.max(0, Math.round(host.clientWidth - padL - padR)); }
  function selectorFor(tbl){ if (tbl.id) return '#'+tbl.id; var idx=1, n=tbl; while(n.previousElementSibling){ if (n.previousElementSibling.tagName==='TABLE') idx++; n=n.previousElementSibling; } return 'table:nth-of-type('+idx+')'; }
  function userNS(){ try{ var u=localStorage.getItem('user_id'); return u? (':u'+u) : ''; }catch(_){ return ''; } }
  function modeNS(){ return isMobile() ? ':m' : ':d'; }
  function pctKeyBase(tbl){ return 'colPct'+userNS()+':'+location.pathname+':'+selectorFor(tbl); }
  function pctKeyMode(tbl){ return 'colPct'+userNS()+modeNS()+':'+location.pathname+':'+selectorFor(tbl); }
  function headersSig(tbl){
    try{
      var hdr = (tbl.tHead && tbl.tHead.rows[0]) ? tbl.tHead.rows[0] : (tbl.querySelector('tr')||null);
      var cells = hdr ? (hdr.cells||hdr.children) : [];
      var arr=[]; for (var i=0;i<(cells?cells.length:0);i++){ var t=(cells[i].textContent||'').trim().toLowerCase(); arr.push(t); }
      var s = arr.join('|'); var h=0; for (var j=0;j<s.length;j++){ h=((h<<5)-h) + s.charCodeAt(j); h|=0; }
      var out = (h>>>0).toString(16); while(out.length<8) out='0'+out; return out;
    }catch(_){ return '00000000'; }
  }
  function pctKeySig(tbl){ return pctKeyMode(tbl)+':sig-'+headersSig(tbl); }
  function getPct(tbl){
    try{
      // Try mode+signature first
      var raw=localStorage.getItem(pctKeySig(tbl));
      if(!raw){
        // Fallback to mode-only key
        raw=localStorage.getItem(pctKeyMode(tbl));
        if(!raw){
          // Fallback to legacy (no mode) key
          raw=localStorage.getItem(pctKeyBase(tbl));
        }
      }
      if(!raw) return null;
      var o=JSON.parse(raw);
      return (o&&Array.isArray(o.pct))?o.pct:null;
    }catch(_){ return null; }
  }
  function setPct(tbl, arr){
    try{
      // Save keyed to current mode and header signature
      localStorage.setItem(pctKeySig(tbl), JSON.stringify({ pct: arr }));
    }catch(_){ }
  }
  function ensureColGroup(tbl){ var cg=tbl.querySelector('colgroup.__resz'); var c=(tbl.tHead&&tbl.tHead.rows[0])?tbl.tHead.rows[0].cells.length:(tbl.rows[0]?tbl.rows[0].cells.length:0); if (!cg){ cg=document.createElement('colgroup'); cg.className='__resz'; tbl.insertBefore(cg, tbl.firstChild); } while(cg.children.length<c){ cg.appendChild(document.createElement('col')); } while(cg.children.length>c){ cg.removeChild(cg.lastChild); } return cg; }
  function clampPct(arr){
    var minp = 0.5; var out = arr.map(p => Math.max(minp, +p||0));
    var sum = out.reduce((a,b)=>a+b,0);
    if (sum === 100) return out;
    if (sum > 100){
      // reduce from the rightmost columns first
      var excess = sum - 100;
      for (var i=out.length-1;i>=0 && excess>0;i--){ var can = Math.max(0, out[i]-minp); var take = Math.min(excess, can); out[i]-=take; excess-=take; }
      if (excess>0){ // fallback: distribute over all
        var dec = excess/out.length; for (var j=0;j<out.length;j++){ out[j] = Math.max(minp, out[j]-dec); }
      }
    } else if (sum < 100){
      var deficit = 100 - sum; var inc = deficit/out.length; for (var k=0;k<out.length;k++){ out[k]+=inc; }
    }
    // final rounding preserving 100%
    var rounded = out.map(p=> Math.max(minp, Math.round(p*100)/100));
    var rsum = Math.round(rounded.reduce((a,b)=>a+b,0)*100)/100;
    var diff = Math.round((100 - rsum)*100)/100; rounded[rounded.length-1] += diff;
    return rounded;
  }
  function applyPct(tbl, pct){ var cg=ensureColGroup(tbl); pct=clampPct(pct); for (var i=0;i<cg.children.length && i<pct.length;i++){ cg.children[i].style.width=pct[i].toFixed(2)+'%'; } }
  function measurePct(tbl){
    var ths=(tbl.tHead&&tbl.tHead.rows[0])?tbl.tHead.rows[0].cells:(tbl.rows[0]?tbl.rows[0].cells:[]);
    var n = ths.length||0; if (!n) return [];
    var px=[]; for (var i=0;i<n;i++){ var w=ths[i].getBoundingClientRect().width; px.push(Math.max(24, Math.round(w))); }
    var sum=px.reduce((a,b)=>a+b,0);
    if (sum<=0){ var eq=100/n; return Array.from({length:n},()=>eq); }
    return clampPct(px.map(w=> w*100/sum));
  }
  function currentPct(tbl){ var cg=ensureColGroup(tbl); var out=[]; for (var i=0;i<cg.children.length;i++){ var w=cg.children[i].style.width; var m=/(\d+(?:\.\d+)?)%/.exec(w); out.push(m?parseFloat(m[1]):0); } return out; }
  function redistributePct(pcts, idx, newVal, minPct){ var n=pcts.length, minp=minPct||0.5; var out=pcts.slice(); var delta=newVal-out[idx]; out[idx]=Math.max(minp, Math.min(100, newVal)); delta=out[idx]-pcts[idx]; if (delta>0){ var remain=delta; for (var i=idx+1;i<n && remain>0;i++){ var take=Math.min(remain, Math.max(0, out[i]-minp)); out[i]-=take; remain-=take; } for (var j=idx-1;j>=0 && remain>0;j--){ var take2=Math.min(remain, Math.max(0, out[j]-minp)); out[j]-=take2; remain-=take2; } if (remain>0){ out[idx]-=remain; } } else if (delta<0){ var give=-delta; var receivers=(n-idx-1)||1; for (var k=idx+1;k<n;k++){ out[k]+=give/receivers; } } return clampPct(out); }

  function clearLegacyGrips(root){ $all('th .col-grip', root).forEach(function(n){ try{ n.remove(); }catch(_){ } }); }

  function attachTable(tbl){
    try{
      if (!tbl) return;
      var header = (tbl.tHead && tbl.tHead.rows[0]) ? tbl.tHead.rows[0] : (tbl.querySelector('tr')||null); if (!header) return; var cells=header.cells||header.children;
      // If already initialized but column count changed, allow re-init
      if (tbl.__pctResizer){
        try{ var cg = tbl.querySelector('colgroup.__resz'); if (cg && cells && cg.children.length === cells.length) return; }catch(_){ }
        try{ delete tbl.__pctResizer; }catch(_){ }
      }
      tbl.__pctResizer = true;
      clearLegacyGrips(tbl);
      var stored = getPct(tbl);
      // If stored layout does not match current column count, discard and re-measure
      if (stored && stored.length !== (cells ? cells.length : 0)){
        
        stored = null;
      }
      var pct = stored || measurePct(tbl);
      applyPct(tbl, pct); setPct(tbl, pct);
      for (var i=0;i<cells.length;i++)(function(idx){ var th=cells[idx]; th.style.position='relative'; var grip=document.createElement('div'); grip.className='col-grip2'; grip.style.cssText='position:absolute;top:0;right:0;width:12px;height:100%;cursor:col-resize;user-select:none;touch-action:none;z-index:3;'; th.appendChild(grip);
        var startX=0, startPct=null, hostW=0, minPct=0.5, guide=null;
        function startGuide(x){ guide=document.createElement('div'); guide.style.cssText='position:fixed;top:0;bottom:0;left:'+x+'px;border-left:2px solid #3b82f6;z-index:2147483000;pointer-events:none;'; document.body.appendChild(guide); }
        function moveGuide(x){ if (guide) guide.style.left=x+'px'; }
        function stopGuide(){ if (guide){ guide.remove(); guide=null; } }
        function move(ev){ if (ev && ev.cancelable) ev.preventDefault(); var x=(ev.touches&&ev.touches[0])?ev.touches[0].clientX:ev.clientX; var dx=x-startX; moveGuide(x); var deltaPct = hostW>0 ? (dx/hostW*100) : 0; var next = redistributePct(startPct, idx, startPct[idx]+deltaPct, minPct); applyPct(tbl, next); }
        function up(){ document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.removeEventListener('touchmove', move); document.removeEventListener('touchend', up); stopGuide(); setPct(tbl, currentPct(tbl)); document.body.classList.remove('col-resizing'); th.classList.remove('col-highlight'); }
        grip.addEventListener('mousedown', function(ev){ ev.preventDefault(); startX=ev.clientX; hostW=hostWidth(tbl); minPct=Math.max(0.5, (24/Math.max(1,hostW))*100); startPct=currentPct(tbl); document.body.classList.add('col-resizing'); th.classList.add('col-highlight'); startGuide(startX); document.addEventListener('mousemove', move); document.addEventListener('mouseup', up); });
        grip.addEventListener('touchstart', function(ev){ startX=ev.touches[0].clientX; hostW=hostWidth(tbl); minPct=Math.max(0.5, (24/Math.max(1,hostW))*100); startPct=currentPct(tbl); document.body.classList.add('col-resizing'); th.classList.add('col-highlight'); startGuide(startX); document.addEventListener('touchmove', move, {passive:false}); document.addEventListener('touchend', up); }, {passive:true});
      })(i);
    }catch(_){ } 
  }

  function applyAll(){
    var on = true;
    var roots = [document];
    roots.forEach(function(root){
      clearLegacyGrips(root);
      $all('.table-container table, .table-responsive table, table.table').forEach(function(tbl){
        try{
          attachTable(tbl);
          // Always apply stored percents even when resize disabled
          var pct = getPct(tbl); if (pct) applyPct(tbl, pct);
        }catch(_){ }
      });
    });
  }

  // Run once at startup, then reveal tables (remove boot hide)
  if (document.readyState==='loading') {
    document.addEventListener('DOMContentLoaded', function(){
      try{ applyAll(); }catch(_){ }
      try{ var boot=document.getElementById('colpct-boot'); if (boot&&boot.parentNode) boot.parentNode.removeChild(boot); }catch(_){ }
      try{ document.documentElement.classList.remove('__colpct_boot'); }catch(_){ }
    });
  } else {
    try{ applyAll(); }catch(_){ }
    try{ var boot=document.getElementById('colpct-boot'); if (boot&&boot.parentNode) boot.parentNode.removeChild(boot); }catch(_){ }
    try{ document.documentElement.classList.remove('__colpct_boot'); }catch(_){ }
  }
  var mo = null; try{ mo=new MutationObserver(function(){ applyAll(); }); mo.observe(document.body, {childList:true, subtree:true}); }catch(_){ }

  window.TableResizer = { applyAll: applyAll };
})();



