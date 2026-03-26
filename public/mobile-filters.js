// Single offcanvas for filters on mobile. Moves .controls blocks into
// an offcanvas, excluding those marked with data-mobile-filter="exclude".
// Exposes: window.applyOffcanvasForControls(el), window.processAllControlsForOffcanvas()

(function(){
  'use strict';
  var GLOBAL_OFF_ID = 'filtersOffcanvas';
  var DOC = document;

  function ensureGlobalOffcanvas(){
    var off = DOC.getElementById(GLOBAL_OFF_ID);
    if (!off){
      off = DOC.createElement('div');
      off.className = 'offcanvas offcanvas-end';
      off.id = GLOBAL_OFF_ID;
      off.setAttribute('tabindex','-1');
      off.innerHTML = '<div class="offcanvas-header">'
        + '<h5 class="offcanvas-title">Фильтры</h5>'
        + '<button type="button" class="btn-close text-reset" data-bs-dismiss="offcanvas" aria-label="Close"></button>'
        + '</div><div class="offcanvas-body"></div>';
      DOC.body.appendChild(off);
      off.addEventListener('hidden.bs.offcanvas', function(){
        try{
          var backs = DOC.querySelectorAll('.offcanvas-backdrop.show,.modal-backdrop.show');
          backs.forEach(function(b){ if (b && b.parentNode) b.parentNode.removeChild(b); });
          DOC.body.classList.remove('offcanvas-open','modal-open');
          DOC.body.style.overflow='';
        }catch(_){ }
      });
    }
    return off;
  }

  var CURRENT = { el:null, placeholder:null };

  function moveToOffcanvas(controlsEl){
    if (!controlsEl) return;
    var off = ensureGlobalOffcanvas();
    var body = off.querySelector('.offcanvas-body');

    // Instead of moving the old one back, just hide it if it's different
    if (CURRENT.el && CURRENT.el !== controlsEl) {
        $(CURRENT.el).hide();
    }

    var placeholder = controlsEl.__placeholder;
    if (!placeholder){
      placeholder = DOC.createElement('div');
      placeholder.className = 'controls-placeholder';
      controlsEl.parentNode.insertBefore(placeholder, controlsEl.nextSibling);
      controlsEl.__placeholder = placeholder;
    }

    if (!body.contains(controlsEl)) {
        body.appendChild(controlsEl);
    }
    
    $(controlsEl).show(); // Make sure the new one is visible

    CURRENT.el = controlsEl;
    CURRENT.placeholder = placeholder;
    controlsEl.dataset.offcanvasId = GLOBAL_OFF_ID;
    window.__currentFiltersId = GLOBAL_OFF_ID;
    try{ ['cols-export','cols-import','cols-file','cols-save'].forEach(function(id){ var el=DOC.getElementById(id); if(el) el.classList.add('d-none'); }); }catch(_){ }
  }

  function moveBack(controlsEl){
    if (!controlsEl) return;
    var placeholder = controlsEl.__placeholder;
    if (placeholder && placeholder.parentNode && placeholder.nextSibling !== controlsEl){
      placeholder.parentNode.insertBefore(controlsEl, placeholder.nextSibling);
    }
    if (CURRENT.el === controlsEl){ CURRENT.el=null; CURRENT.placeholder=null; }
  }

  function syncOne(controlsEl){
    try{
      if (window.matchMedia('(max-width: 767.98px)').matches){
        if (!controlsEl.hasAttribute('data-mobile-filter') || controlsEl.getAttribute('data-mobile-filter') !== 'exclude'){
          moveToOffcanvas(controlsEl);
        }
      } else {
        moveBack(controlsEl);
      }
    }catch(_){ }
  }

  function makeOffcanvasForControls(controlsEl){
    if (!controlsEl) return;
    ensureGlobalOffcanvas();
    syncOne(controlsEl);
    window.addEventListener('resize', function(){ syncOne(controlsEl); });
  }

  window.applyOffcanvasForControls = function(el){ if (el) makeOffcanvasForControls(el); };
  window.processAllControlsForOffcanvas = function(){ Array.prototype.slice.call(DOC.querySelectorAll('.controls')).forEach(makeOffcanvasForControls); };

  function init(){ Array.prototype.slice.call(DOC.querySelectorAll('.controls')).forEach(makeOffcanvasForControls); }
  if (DOC.readyState === 'loading') DOC.addEventListener('DOMContentLoaded', init); else init();
})();
