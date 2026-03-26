
// Modified table-tools.js
// The original implementation injected "Вписать" and "100%" buttons to allow users
// to manually scale wide tables on mobile. This customised version removes the
// visible toolbar entirely and instead automatically scales tables to fit the
// available width on small screens. The current scale is tracked so that
// resizing the window preserves the fit. Pinch‑to‑zoom support is retained via
// the helper functions defined later in this file.

(function(){
  /**
   * Enhance a table container by scaling its contents on mobile devices so the
   * entire table fits within the available width. The original implementation
   * injected UI buttons for "Вписать" and "100%" – those have been removed to
   * provide a cleaner mobile interface. Instead, the table is auto‑scaled on
   * page load and on resize events.
   *
   * @param {HTMLElement} container A wrapper element that contains the table.
   */
  window.enhanceTable = function(container){
    if (container.dataset.enhanced === '1') return;
    var table = container.querySelector('table');
    if (!table) return;
    container.dataset.enhanced = '1';
    table.classList.add('table-fit-target');
    var currentScale = 1; try{ if (!container.dataset.minScale) container.dataset.minScale = '1'; }catch(e){}

    // Apply a CSS transform to the table and adjust the container height as needed.
    function applyScale(s){
      currentScale = s;
      table.style.transform = (s === 1) ? '' : ('scale(' + s + ')');
      if (s !== 1) {
        // ensure the container has enough height for the scaled table
        var rawH = table.offsetHeight;
        container.style.height = (rawH * s) + 'px';
      } else {
        container.style.height = '';
      }
    }

    // Compute a scale factor that fits the table into the available container width.
    function fitToWidth(){
      var tableWidth = table.scrollWidth;
      var avail = container.clientWidth;
      if (tableWidth <= 0 || avail <= 0) return;
      var scale = avail / tableWidth;
      if (scale > 1) scale = 1; // never upscale beyond 100%
      applyScale(scale);
      try { container.dataset.minScale = String(scale || 1); } catch(e) {}
    }

    // On small screens, automatically fit the table when it first appears.
    if (window.matchMedia('(max-width: 767.98px)').matches && !document.body.hasAttribute('data-no-table-autoshrink')){
      // Use a timeout so layout has settled before measuring widths.
      setTimeout(function(){ fitToWidth(); }, 0);
    }

    // On resize, maintain the current scaling for mobile devices.
    window.addEventListener('resize', function(){
      if (window.matchMedia('(max-width: 767.98px)').matches && currentScale !== 1){
        fitToWidth();
      }
    });
  };

  // Enhance any existing .table-responsive wrappers after the page loads.
  document.addEventListener('DOMContentLoaded', function(){
    var list = Array.prototype.slice.call(document.querySelectorAll('.table-responsive'));
    list.forEach(function(wrap){
      window.enhanceTable(wrap);
    });
  });
})();


  // --- Pinch-to-zoom for tables ---
  function enablePinch(container, target){
    var baseScale = 1;
    var startDist = 0;
    var isPinching = false;

    function getDist(touches){
      var dx = touches[0].clientX - touches[1].clientX;
      var dy = touches[0].clientY - touches[1].clientY;
      return Math.hypot(dx, dy);
    }

    container.addEventListener('touchstart', function(e){
      if (e.touches.length === 2){
        isPinching = true;
        startDist = getDist(e.touches);
        var m = target.style.transform || '';
        var found = /scale\(([^)]+)\)/.exec(m);
        baseScale = found ? parseFloat(found[1]) : 1;
        container.classList.add('pinch-active');
      }
    }, {passive: true});

    container.addEventListener('touchmove', function(e){
      if (isPinching && e.touches.length === 2){
        var dist = getDist(e.touches);
        var factor = dist / startDist;
        var scale = Math.max(parseFloat(container.dataset.minScale||'1'), Math.min(3, baseScale * factor));
        target.style.transform = 'scale(' + scale + ')';
      }
    }, {passive: true});

    container.addEventListener('touchend', function(e){
      if (e.touches.length < 2){
        isPinching = false;
        container.classList.remove('pinch-active');
      }
    });
  }

  (function(){
    var _enh = window.enhanceTable;
    window.enhanceTable = function(container){
      _enh(container);
      var table = container.querySelector('table');
      if (!table) return;
      // auto-fit on mobile is handled in the modified enhanceTable implementation;
      // we no longer rely on a visible "fit" button here.
      enablePinch(container, table);
    };
  })();


  // PointerEvents-based pinch/zoom that allows shrinking below 1
  function enablePinchPE(container, target){
    if (!window.PointerEvent) return;
    var pointers = new Map();
    var startDist = 0;
    var baseScale = 1;

    function dist(){
      var pts = Array.from(pointers.values());
      var dx = pts[0].clientX - pts[1].clientX;
      var dy = pts[0].clientY - pts[1].clientY;
      return Math.hypot(dx, dy);
    }
    function currentScale(){
      var m = target.style.transform || '';
      var found = /scale\(([^)]+)\)/.exec(m);
      return found ? parseFloat(found[1]) : 1;
    }

    container.addEventListener('pointerdown', function(e){
      if (e.pointerType !== 'touch') return;
      container.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, e);
      if (pointers.size === 2){
        startDist = dist();
        baseScale = currentScale();
        container.classList.add('pinch-active');
      }
    });
    container.addEventListener('pointermove', function(e){
      if (e.pointerType !== 'touch') return;
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, e);
      if (pointers.size === 2){
        var scale = Math.max(0.5, Math.min(3, baseScale * (dist()/startDist)));
        target.style.transform = 'scale(' + scale + ')';
      }
    });
    function end(e){
      if (e.pointerType !== 'touch') return;
      pointers.delete(e.pointerId);
      if (pointers.size < 2){
        container.classList.remove('pinch-active');
      }
    }
    container.addEventListener('pointerup', end);
    container.addEventListener('pointercancel', end);
    container.addEventListener('lostpointercapture', end);
  }

  (function(){
    var __enh_old = window.enhanceTable;
    window.enhanceTable = function(container){
      __enh_old(container);
      var table = container.querySelector('table');
      if (!table) return;
      enablePinchPE(container, table);
    };
  })();
