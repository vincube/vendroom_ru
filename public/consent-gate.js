;(function(){
  try{
    function setEnforceFlag(on){ try{ localStorage.setItem('enforceConsentGate', on ? '1' : '0'); }catch{ } }
    window.ConsentGate = window.ConsentGate || {
      enable: setEnforceFlag,
      check: function(){ return Promise.resolve(); }
    };

    const skipConsentGate = (() => {
      try{
        if (localStorage.getItem('enforceConsentGate') === null) localStorage.setItem('enforceConsentGate','1');
        return localStorage.getItem('enforceConsentGate') !== '1';
      }catch{
        return false;
      }
    })();
    if (skipConsentGate) return;

    const page = (document.body && String(document.body.dataset.page||'').toLowerCase()) || '';
    if (page === 'login') return;

    const uid = localStorage.getItem('user_id') || sessionStorage.getItem('user_id');
    if (!uid) return;

    function __check(currentUid){
      return fetch('/api/users/consent-status?user_id='+encodeURIComponent(currentUid), { cache:'no-store' })
        .then(function(r){ return r.ok ? r.json() : { success:false }; })
        .then(function(j){
          try{
            if (!j || j.success !== true || j.consent === true) return;
            // No consent: force logout and redirect to login
            try{ ['token','user_id','owner_id','email'].forEach(function(k){ try{ localStorage.removeItem(k); }catch{ } try{ sessionStorage.removeItem(k); }catch{ } }); }catch{ }
            try{ window.location.href = 'login.html?reason=consent_required'; }catch{ }
          }catch{ }
        })
        .catch(function(){ /* ignore */ });
    }

    window.ConsentGate.enable = setEnforceFlag;
    window.ConsentGate.check = function(){ return __check(uid); };
    __check(uid);
  }catch{ }
})();
