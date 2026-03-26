// Unified, single instance. Scales the app container on narrow desktop displays.
(function () {
  var DESKTOP_WIDTH = 1200;
  function ensureRoot() {
    if (document.getElementById('desktop-scale-root')) return;
    var wrapper = document.createElement('div');
    wrapper.id = 'desktop-scale-root';
    var keep = new Set(['reports-fab-menu']);
    var keepClasses = ['fab-container','fab-menu','scale-panel','scale-panel-back','scale-sheet','scale-sheet-back','modal','offcanvas'];
    var moves = [];
    var children = Array.prototype.slice.call(document.body.children);
    for (var i = 0; i < children.length; i++) {
      var el = children[i];
      var isKeep = keep.has(el.id) || (el.classList && keepClasses.some(function(c){ return el.classList.contains(c); }));
      if (!isKeep) moves.push(el);
    }
    moves.forEach(function (el) { wrapper.appendChild(el); });
    document.body.insertBefore(wrapper, document.body.firstChild);
  }
  function applyScale() {
    var w = window.innerWidth || document.documentElement.clientWidth;
    var desired = Math.min(1, w / DESKTOP_WIDTH);
    var root = document.getElementById('desktop-scale-root'); if (!root) return;
    root.style.width = DESKTOP_WIDTH + 'px';
    root.style.transformOrigin = 'top left';
    root.style.transform = 'scale(' + desired + ')';
    root.style.minHeight = (window.innerHeight / Math.max(desired, 0.7)) + 'px';
  }
  window.__applyDesktopScale = applyScale;
  function init(){
    ensureRoot(); applyScale();
    window.addEventListener('resize', applyScale, {passive:true});
    window.addEventListener('orientationchange', function(){ setTimeout(applyScale, 200); }, {passive:true});
    document.addEventListener('DOMContentLoaded', applyScale);
  }
  if (Math.min(screen.width, screen.height) <= 900) init();
})();

