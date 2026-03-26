// Vendroom UI config loader: applies default UI/table settings from vendroom-ui-config.json
;(function(){
  try{
    var LOADER_KEY = 'vendroom-ui-defaults-applied-v4';
    function applyDefaults(obj, opts){
      opts = opts || {}; var force = !!opts.force;
      if (!obj || typeof obj !== 'object') return;
      Object.keys(obj).forEach(function(k){
        try{
          if (force || localStorage.getItem(k) === null){
            var v = obj[k];
            // Accept plain values or objects (store objects as JSON)
            var str = (v!=null && typeof v === 'object') ? JSON.stringify(v) : String(v);
            localStorage.setItem(k, str);
          }
        }catch(_){ }
      });
    }
    function resetKeys(){
      try{
        var keys = [];
        for (var i=0;i<localStorage.length;i++){
          var k = localStorage.key(i);
          if (!k) continue;
          if (/^(cw:|colPct:|colMin:|uiScale|tableScale|modalFontScale|modalScale|colResizeEnabled)$/.test(k)) keys.push(k);
        }
        keys.forEach(function(k){ try{ localStorage.removeItem(k); }catch(_){ } });
      }catch(_){ }
    }
    function fetchAndApply(force){
      return fetch('/vendroom-ui-config.json', { cache: 'no-store' })
        .then(function(r){ if (!r.ok) throw new Error('config not found'); return r.json(); })
        .then(function(json){ applyDefaults(json, { force: !!force }); return true; })
        .catch(function(){ return false; });
    }

    // Export helper API
    window.VendroomUiConfig = {
      applyDefaults: function(force){ return fetchAndApply(!!force); },
      reset: function(){ resetKeys(); return fetchAndApply(true); }
    };

    // Auto-apply once on first visit (do not override user changes)
    var first = localStorage.getItem(LOADER_KEY) === null;
    if (first){
      fetchAndApply(false).then(function(applied){
        try{ localStorage.setItem(LOADER_KEY, applied ? '1' : '0'); }catch(_){ }
      });
    }
  }catch(_){ }
})();
