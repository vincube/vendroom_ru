(function(){
  function strip(){
    try{ var el = document.getElementById('invlog-font-override'); if (el && el.parentNode) el.parentNode.removeChild(el); }catch(_){ }
  }
  // Remove immediately and on DOM ready
  try{ strip(); }catch(_){ }
  try{ document.addEventListener('DOMContentLoaded', strip); }catch(_){ }
  // Watch for any reinsertion and remove
  try{
    var mo = new MutationObserver(function(){ strip(); });
    mo.observe(document.head || document.documentElement, { childList:true, subtree:false });
  }catch(_){ }
  // Ensure applyScales does not re-inject inline font style
  try{
    var orig = window.applyScales;
    window.applyScales = function(){ try{ if (typeof orig === 'function') orig(); } finally { strip(); } };
  }catch(_){ }
})();

