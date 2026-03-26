// Clean single-pass pinch/scroll behavior for dashboard tables
;(function(){
  function lock(el){
    if (!el || el.__pinchLocked) return;
    el.__pinchLocked = true;
    var prevent = function(e){ if (e && e.cancelable) e.preventDefault(); };
    el.addEventListener('gesturestart', prevent, {passive:false});
    el.addEventListener('gesturechange', prevent, {passive:false});
    el.addEventListener('gestureend', prevent, {passive:false});
    el.addEventListener('touchmove', function(e){
      try{ if ((e.touches||[]).length > 1 && e.cancelable) e.preventDefault(); }catch(_){}
    }, {passive:false});
  }
  function mark(containerSel, options){
    var root = document.querySelector(containerSel); if (!root) return;
    root.classList.add('dash-table-wrap');
    var tbl = root.querySelector('table'); if (tbl) tbl.classList.add('dash-fit-table');
    if (options && options.lock){
      lock(root); if (tbl) lock(tbl);
    }
  }
  function scan(){
    // Sales (Summary): allow page pinch-zoom (no lock)
    mark('#sales-result-container', { lock:false });
    // Allow pinch on Sales List and Events too (users expect manual zoom here)
    mark('#sales-list-result-container', { lock:false });
    mark('#events-result-container', { lock:false });
    // Keep Refunds conservative (can be toggled later if needed)
    mark('#refunds-result-container', { lock:true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan); else scan();
  document.addEventListener('shown.bs.tab', function(){ setTimeout(scan, 50); });
  try{ var mo=new MutationObserver(function(){ scan(); }); mo.observe(document.body, {childList:true, subtree:true}); }catch(e){}
})();
