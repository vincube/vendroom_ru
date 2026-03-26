// Vendista UI helpers: shared Select2 setup and table utilities
(function (global) {
  if (!global || !global.jQuery) {
    global.VendistaUI = global.VendistaUI || {
      enhanceSelect: function () {},
      refreshSelect: function () {},
      autoInit: function () {},
    };
    return;
  }

  var $ = global.jQuery;
  var DATA_KEY = 'vendistaSelectConfig';

  function parseBool(val, fallback) {
    if (val === undefined) return fallback;
    if (typeof val === 'boolean') return val;
    var str = String(val).toLowerCase();
    if (str === 'false' || str === '0' || str === 'no') return false;
    if (str === 'true' || str === '1' || str === 'yes') return true;
    return fallback;
  }

  function detectDropdownParent($el) {
    var manual = $el.data('dropdown-parent');
    if (manual) {
      var $manual = $(manual);
      if ($manual.length) return $manual;
    }
    var activeHost = $el.closest('.offcanvas.show, .modal.show');
    if (activeHost.length) return activeHost;
    var host = $el.closest('.offcanvas, .modal');
    if (host.length) return host;
    return $(document.body);
  }

  function buildOptions($el, overrides) {
    var base = {
      theme: 'bootstrap-5',
      width: '100%',
      placeholder:
        $el.data('placeholder') ||
        $el.attr('placeholder') ||
        $el.find('option[value=""]').first().text() ||
        '',
      allowClear: null,
    };

    var allowClearAttr = $el.data('allow-clear');
    base.placeholder = base.placeholder ? String(base.placeholder).trim() : '';

    base.allowClear = parseBool(
      allowClearAttr,
      !$el.prop('multiple') && !$el.attr('multiple')
    );

    base.dropdownAutoWidth = parseBool(
      $el.data('dropdown-auto-width'),
      false
    );

    return $.extend(true, base, overrides || {});
  }

  function enhanceSelect(target, overrides) {
    if (!$.fn.select2) return;
    var $targets = $(target);
    if (!$targets.length) return;

    $targets.each(function () {
      var $el = $(this);
      var options = buildOptions($el, overrides);
      options.dropdownParent =
        options.dropdownParent || detectDropdownParent($el);

      var stored = $el.data(DATA_KEY);
      if (stored && $el.hasClass('select2-hidden-accessible')) {
        try {
          $el.select2('destroy');
        } catch (e) {}
      }

      $el.select2(options);
      $el.data(DATA_KEY, { options: options });
    });
    return $targets;
  }

  function refreshSelect(target, forcedParent) {
    if (!$.fn.select2) return;
    var $targets = $(target);
    if (!$targets.length) return;

    $targets.each(function () {
      var $el = $(this);
      if (!$el.hasClass('select2-hidden-accessible')) return;

      var stored = $el.data(DATA_KEY);
      if (!stored || !stored.options) return;

      var desiredParent =
        forcedParent && forcedParent.length
          ? forcedParent
          : detectDropdownParent($el);
      var currentParent = stored.options.dropdownParent;
      if (
        currentParent &&
        desiredParent &&
        currentParent.length &&
        desiredParent.length &&
        currentParent[0] === desiredParent[0]
      ) {
        return;
      }

      var newOptions = $.extend(true, {}, stored.options, {
        dropdownParent: desiredParent,
      });
      try {
        $el.select2('destroy');
      } catch (e) {}
      $el.select2(newOptions);
      $el.data(DATA_KEY, { options: newOptions });
    });
  }

  function autoInit(root) {
    if (!$.fn.select2) return;
    $(root || document)
      .find('select[data-v-select]')
      .each(function () {
        if (!$(this).data(DATA_KEY)) {
          enhanceSelect(this);
        }
      });
  }

  $(function () {
    autoInit(document);
  });

  $(document).on('shown.bs.offcanvas shown.bs.modal', function (event) {
    var $host = $(event.target);
    $host.find('select').each(function () {
      refreshSelect($(this), $host);
    });
  });

  global.VendistaUI = {
    enhanceSelect: enhanceSelect,
    refreshSelect: refreshSelect,
    autoInit: autoInit,
  };
})(window);
