(function(window){
  function ready(fn){
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn);
    } else {
      fn();
    }
  }

  function getPlaceholder(el){
    const direct =
      el.getAttribute('data-placeholder')
      || el.getAttribute('placeholder')
      || (el.querySelector('option[value=\"\"]') ? el.querySelector('option[value=\"\"]').textContent : '');
    if (direct && String(direct).trim()) return direct;
    return 'Select an option';
  }

  function resolveDropdownParent($el){
    if (!$el || !$el.length || !window.jQuery) return undefined;
    const $modal = $el.closest('.modal');
    if ($modal.length) return $modal;
    const $canvas = $el.closest('.offcanvas');
    if ($canvas.length) return $canvas;
    return window.jQuery('body');
  }

  function splitOptions(options){
    if (!options) return { stored: {}, transient: {} };
    const { dropdownParent, placeholder, ...rest } = options;
    const stored = Object.assign({}, rest);
    if (placeholder !== undefined) stored.placeholder = placeholder;
    const transient = {};
    if (dropdownParent !== undefined) transient.dropdownParent = dropdownParent;
    if (placeholder !== undefined) transient.placeholder = placeholder;
    return { stored, transient };
  }

  function applyVendistaSelect(el, options){
    if (!window.jQuery || !window.jQuery.fn || !window.jQuery.fn.select2) {
      return;
    }
    const $el = window.jQuery(el);
    if (!$el.length) return;

    if ($el.hasClass('select2-hidden-accessible')) {
      try { $el.select2('destroy'); } catch (_) {}
    }

    const dataset = el.dataset || {};
    const sizeModifier = dataset.size || dataset.selectSize || dataset.selectVariant || '';
    const allowClearAttr = dataset.allowClear;
    const minimumResultsAttr = dataset.minResultsForSearch || dataset.searchThreshold;
    const searchEnabledAttr = dataset.searchEnabled;
    const isMultiple = el.multiple;

    const selectionClasses = ['vendista-select2'];
    const dropdownClasses = ['vendista-select2-dropdown'];
    if (sizeModifier) {
      selectionClasses.push(`vendista-select2--${sizeModifier}`);
      dropdownClasses.push(`vendista-select2--${sizeModifier}`);
    }

    let allowClearDefault = !isMultiple;
    if (allowClearAttr !== undefined) {
      allowClearDefault = allowClearAttr !== 'false';
    }

    const defaults = {
      theme: 'bootstrap-5',
      width: '100%',
      allowClear: allowClearDefault,
      dropdownAutoWidth: true,
      selectionCssClass: selectionClasses.join(' '),
      dropdownCssClass: dropdownClasses.join(' ')
    };

    if (minimumResultsAttr !== undefined) {
      const parsed = parseInt(minimumResultsAttr, 10);
      if (!Number.isNaN(parsed)) defaults.minimumResultsForSearch = parsed;
    } else if (searchEnabledAttr === 'false') {
      defaults.minimumResultsForSearch = Infinity;
    }

    const { stored, transient } = splitOptions(options);
    if (options) {
      el.__vendistaSelectOptions = Object.assign({}, el.__vendistaSelectOptions || {}, stored);
    } else if (!el.__vendistaSelectOptions) {
      el.__vendistaSelectOptions = {};
    }

    const effectiveStored = el.__vendistaSelectOptions || {};
    const placeholder = transient.placeholder !== undefined
      ? transient.placeholder
      : (effectiveStored.placeholder !== undefined ? effectiveStored.placeholder : getPlaceholder(el));

    const dropdownParent = transient.dropdownParent !== undefined
      ? transient.dropdownParent
      : resolveDropdownParent($el);

    const finalOptions = Object.assign({}, defaults, effectiveStored, {
      placeholder
    });
    if (dropdownParent) {
      finalOptions.dropdownParent = dropdownParent;
    }

    $el.select2(finalOptions);

    const $container = $el.next('.select2-container');
    if ($container.length) {
      $container.addClass('vendista-select2');
      if (sizeModifier) {
        $container.addClass(`vendista-select2--${sizeModifier}`);
      }
    }
  }

  function autoInitSelects(root){
    if (!root) root = document;
    const nodes = root.querySelectorAll('select.vendista-select');
    nodes.forEach(node => applyVendistaSelect(node));
  }

  function tagTable(table){
    if (!table) return;
    table.classList.add('vendista-table');
    if (!table.parentElement) return;
    if (!table.parentElement.classList.contains('vendista-table-wrap')) {
      const wrapper = table.closest('.table-responsive, .table-container');
      if (wrapper) {
        wrapper.classList.add('vendista-table-wrap');
      } else {
        table.parentElement.classList.add('vendista-table-wrap');
      }
    }
  }

  function autoTagTables(root){
    if (!root) root = document;
    const tables = root.querySelectorAll('table.vendista-table, table[data-v-table]');
    tables.forEach(table => tagTable(table));
  }

  function reinitSelectsInside(container){
    if (!container || !window.jQuery) return;
    window.setTimeout(function(){
      autoInitSelects(container);
    }, 50);
  }

  ready(function(){
    autoInitSelects(document);
    autoTagTables(document);

    document.addEventListener('shown.bs.offcanvas', function(evt){
      reinitSelectsInside(evt.target);
    });
    document.addEventListener('shown.bs.modal', function(evt){
      reinitSelectsInside(evt.target);
    });
  });

  window.VendistaUI = Object.assign(window.VendistaUI || {}, {
    initSelect: applyVendistaSelect,
    initSelectWithin: autoInitSelects,
    refreshSelects: autoInitSelects,
    markTable: tagTable,
    markTablesWithin: autoTagTables,
    refreshAll: function(root){
      autoInitSelects(root || document);
      autoTagTables(root || document);
    }
  });
})(window);

