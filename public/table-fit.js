// Table fit strategies for mobile: scale or fixed
;(function(){
  'use strict';

  var MAP = {
    '#sales-result-container': 'scale',
    // For Sales List prefer fixed layout to avoid conflicts with pinch zoom
    '#sales-list-result-container': 'fixed'
  };

  function isMobile(){ try{ return (window.matchMedia && window.matchMedia('(max-width: 900px)').matches) || false; }catch(e){ return true; } }

  function fitScale(container){
    var t = container.querySelector('table'); if (!t) return;
    var wrap = container.classList.contains('dash-table-wrap') ? container : (t.parentElement || container);
    // reset
    t.style.transform=''; wrap.style.minHeight=''; t.style.width=''; t.style.tableLayout='auto';
    Array.from(t.querySelectorAll('th,td')).forEach(function(c){ c.style.width=''; c.style.minWidth=''; c.style.maxWidth=''; c.style.whiteSpace='normal'; c.style.wordBreak='break-word'; c.style.overflowWrap='anywhere'; });
    var apply = function(){
      try{
        var cw = Math.max(0, wrap.clientWidth||0), fw = t.scrollWidth||0;
        if (fw>cw && cw>0){
          var s = cw/fw;
          t.style.transformOrigin='top left';
          t.style.transform='scale('+s+')';
          var rect=t.getBoundingClientRect();
          // rect.height already includes the current CSS transform scale
          // Setting minHeight to rect.height prevents extra blank scroll regions
          wrap.style.minHeight = Math.ceil(rect.height) + 'px';
        } else { t.style.transform=''; wrap.style.minHeight=''; }
      }catch(_){ }
    };
    apply();
    // observe resize
    try{
      var ro = new (window.ResizeObserver || function(){ return function(){}; }) (function(){ apply(); });
      ro.observe(wrap);
      window.addEventListener('orientationchange', function(){ setTimeout(apply, 120); }, {passive:true});
    }catch(_){ window.addEventListener('resize', apply, {passive:true}); }
  }

  function fitFixed(container){
    var t = container.querySelector('table'); if (!t) return;
    t.style.tableLayout='fixed'; t.style.width='100%';
    Array.from(t.querySelectorAll('th,td')).forEach(function(c){ c.style.whiteSpace='normal'; c.style.wordBreak='break-word'; c.style.overflowWrap='anywhere'; });
  }

  function applyOne(sel){
    var el = document.querySelector(sel); if (!el) return;
    if (!isMobile()) return; // only mobile behavior here
    var mode = MAP[sel] || '';
    if (mode==='scale') fitScale(el);
    else if (mode==='fixed') fitFixed(el);
  }

  function applyAll(){ Object.keys(MAP).forEach(applyOne); }

  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', applyAll); else applyAll();
  document.addEventListener('shown.bs.tab', function(){ setTimeout(applyAll, 60); });
  try{
    var mo=new (window.MutationObserver || function(){ return function(){}; }) (function(){ applyAll(); });
    mo.observe(document.body, {childList:true, subtree:true});
  }catch(_){ }
})();
