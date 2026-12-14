/*
 * cheeze. ui / progress-wheel (ProgressWheel)
 * Оригинальное колесо прогресса Cheeze: 9 материалов, 8 внешних элементов,
 * вращается внешняя сторона (обод, стержни и элементы), спицы и втулка неподвижны.
 *
 * Геометрия одна на все материалы; меняются только градиенты, блики и огранка.
 * Рейтинг → угол поворота: 250 рейтинга = полный оборот 360° (1,44° за пункт).
 *
 * Использование:
 *   var wheel = CheezeUI.createProgressWheel(host, { label: '…' });
 *   wheel.setRating(progress.rating, { animate: true });
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../core/rating-system'));
  } else {
    root.CheezeUI = root.CheezeUI || {};
    root.CheezeUI.createProgressWheel = factory(root.CheezeCore.rating);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Rating) {
  'use strict';

  var MATERIALS = Rating.MATERIALS;
  var LEVEL = Rating.LEVEL_SIZE;
  var VB = 240;

  var BLADE = 'M 120 104 C 122.6 92 124.6 73 122.9 55 C 122.7 53.2 121.2 52.2 120 52.2 C 118.8 52.2 117.3 53.2 117.1 55 C 115.4 73 117.4 92 120 104 Z';
  var GLINT = 'M 119.2 95 C 118.2 81 119.6 68 121.3 58';
  var STAR = 'M 0 -6 L 1 -1 L 6 0 L 1 1 L 0 6 L -1 1 L -6 0 L -1 -1 Z';

  var wheelSeq = 0;

  function hexToRgb(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgba(hex, a) {
    var c = hexToRgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }

  function mix(a, b, t) {
    var A = hexToRgb(a), B = hexToRgb(b);
    return '#' + [0, 1, 2].map(function (i) {
      return Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0');
    }).join('');
  }

  function polar(radius, deg) {
    var a = (deg - 90) * Math.PI / 180;
    return [120 + radius * Math.cos(a), 120 + radius * Math.sin(a)];
  }

  function stopStr(s) {
    return '<stop offset="' + s[0] + '" stop-color="' + s[1] + '" stop-opacity="' + (s[2] === undefined ? 1 : s[2]) + '"/>';
  }

  function buildDefs(m, id) {
    function L(name, attrs, stops) {
      return '<linearGradient id="' + id(name) + '" ' + attrs + '>' + stops.map(stopStr).join('') + '</linearGradient>';
    }
    function R(name, attrs, stops) {
      return '<radialGradient id="' + id(name) + '" ' + attrs + '>' + stops.map(stopStr).join('') + '</radialGradient>';
    }
    return [
      L('rim', 'x1="0" y1="0" x2="1" y2="1"', [[0, m.c0], [0.22, m.c1], [0.48, m.c2], [0.74, m.c3], [1, m.c4]]),
      L('rimHi', 'x1="0" y1="0" x2="0.9" y2="1"', [[0, m.hiCol, m.hiOp], [0.38, m.hiCol, 0], [1, m.hiCol, 0]]),
      L('rimInner', 'x1="0" y1="0" x2="1" y2="1"', [[0, '#000000', 0.55], [0.42, '#000000', 0], [1, '#000000', 0]]),
      L('spoke', 'x1="0" y1="0" x2="1" y2="0"', [[0, m.c2], [0.2, m.c0], [0.48, m.c1], [0.8, m.c3], [1, m.c4]]),
      L('glint', 'x1="0" y1="1" x2="0" y2="0"', [[0, m.hiCol, 0], [0.45, m.hiCol, m.hiOp * 0.9], [1, m.hiCol, 0]]),
      L('stem', 'x1="0" y1="0" x2="1" y2="0"', [[0, m.c1], [0.45, m.c2], [1, m.c4]]),
      L('hub', 'x1="0" y1="0" x2="1" y2="1"', [[0, m.c0], [0.3, m.c1], [0.58, m.c2], [0.82, m.c3], [1, m.c4]]),
      R('hubCap', 'cx="0.36" cy="0.32" r="0.82"', [[0, m.c0], [0.32, m.c1], [0.68, m.c2], [1, m.c3]]),
      L('hubRing', 'x1="0" y1="0" x2="1" y2="1"', [[0, m.c0], [0.5, m.c2], [1, m.c4]]),
      R('beadOn', 'cx="0.34" cy="0.3" r="0.84"', [[0, m.c0], [0.3, m.c1], [0.66, m.c2], [1, m.c3]]),
      R('beadOff', 'cx="0.38" cy="0.32" r="0.86"', [[0, mix(m.c2, m.c4, 0.35)], [0.55, m.c4], [1, '#07080a']]),
      L('beadRing', 'x1="0" y1="0" x2="1" y2="1"', [[0, m.c0], [0.45, m.c2], [1, m.c4]]),
      R('gloss', 'cx="0.3" cy="0.24" r="0.56"', [[0, '#ffffff', 0.6], [0.45, '#ffffff', 0.1], [1, '#ffffff', 0]])
    ].join('');
  }

  /** Веер из восьми треугольных граней — фирменная огранка Diamond. */
  function facetFan(cx, cy, radius, startDeg) {
    var out = '';
    for (var k = 0; k < 8; k++) {
      var a0 = (startDeg + k * 45 - 90) * Math.PI / 180;
      var a1 = (startDeg + (k + 1) * 45 - 90) * Math.PI / 180;
      var x0 = (cx + radius * Math.cos(a0)).toFixed(2);
      var y0 = (cy + radius * Math.sin(a0)).toFixed(2);
      var x1 = (cx + radius * Math.cos(a1)).toFixed(2);
      var y1 = (cy + radius * Math.sin(a1)).toFixed(2);
      var light = k % 2 === 0;
      var op = light ? (k % 4 === 0 ? 0.34 : 0.2) : 0.17;
      out += '<path d="M ' + cx + ' ' + cy + ' L ' + x0 + ' ' + y0 + ' L ' + x1 + ' ' + y1 + ' Z" ' +
        'fill="' + (light ? '#ffffff' : '#0b2029') + '" fill-opacity="' + op + '" ' +
        'stroke="#ffffff" stroke-opacity="0.16" stroke-width="0.35"/>';
    }
    return out;
  }

  function layerBody(m, id) {
    var k;
    var out = '';

    /* Внешняя сторона: обод, стержни, восемь элементов — вращается */
    out += '<g class="cw-outer">';

    out += '<circle cx="120" cy="120" r="72" fill="none" stroke="url(#' + id('rim') + ')" stroke-width="9.6"/>';
    out += '<circle cx="120" cy="120" r="74.8" fill="none" stroke="url(#' + id('rimHi') + ')" stroke-width="1.7"/>';
    out += '<circle cx="120" cy="120" r="69.3" fill="none" stroke="url(#' + id('rimInner') + ')" stroke-width="1.6"/>';
    out += '<circle cx="120" cy="120" r="66.9" fill="none" stroke="#000000" stroke-opacity="0.42" stroke-width="0.9"/>';
    out += '<circle cx="120" cy="120" r="76.8" fill="none" stroke="#000000" stroke-opacity="0.55" stroke-width="0.9"/>';

    if (m.facet) {
      out += '<circle cx="120" cy="120" r="72" fill="none" stroke="#ffffff" stroke-opacity="0.34" stroke-width="2.2" ' +
        'stroke-linecap="round" stroke-dasharray="10 14 3 11 16 9" transform="rotate(-18 120 120)"/>';
      out += '<circle cx="120" cy="120" r="71.8" fill="none" stroke="#17303b" stroke-opacity="0.36" stroke-width="1.4" ' +
        'stroke-linecap="round" stroke-dasharray="5 19 8 13" transform="rotate(12 120 120)"/>';
    }

    for (k = 0; k < 8; k++) {
      out += '<g transform="rotate(' + (k * 45) + ' 120 120)">' +
        '<rect x="118.1" y="33.6" width="3.8" height="9.4" rx="1.9" fill="url(#' + id('stem') + ')"/>' +
        '<rect x="117.7" y="34.6" width="1.05" height="7.4" rx="0.5" fill="' + m.hiCol + '" opacity="' + (m.hiOp * 0.75).toFixed(2) + '"/>' +
      '</g>';
    }

    for (k = 0; k < 8; k++) {
      var pos = polar(100, k * 45);
      out += '<g class="cw-bead" data-i="' + k + '" transform="translate(' + pos[0].toFixed(2) + ' ' + pos[1].toFixed(2) + ')">' +
        '<circle class="cw-bead__off" r="12.4" fill="url(#' + id('beadOff') + ')"/>' +
        '<circle r="12.4" fill="none" stroke="url(#' + id('beadRing') + ')" stroke-width="1" opacity="' + (m.matte ? 0.4 : 0.6) + '"/>' +
        '<g class="cw-bead__on">' +
          '<circle r="12.4" fill="url(#' + id('beadOn') + ')"/>' +
          (m.facet ? facetFan(0, 0, 12.45, 0) : '') +
          '<circle r="12.2" fill="url(#' + id('gloss') + ')" opacity="' + m.gloss + '"/>' +
          '<circle r="12.4" fill="none" stroke="url(#' + id('beadRing') + ')" stroke-width="1.2"/>' +
          '<path d="M -7.9 -4.3 A 9 9 0 0 1 -1.7 -8.9" fill="none" stroke="' + m.hiCol + '" stroke-opacity="' + (m.hiOp * 0.95).toFixed(2) + '" stroke-width="1.5" stroke-linecap="round"/>' +
        '</g>' +
      '</g>';
    }
    out += '</g>';

    /* Внутренняя сторона: восемь изогнутых спиц и втулка — неподвижны */
    out += '<g class="cw-inner">';
    for (k = 0; k < 8; k++) {
      out += '<g transform="rotate(' + (k * 45) + ' 120 120)">' +
        '<path d="' + BLADE + '" fill="url(#' + id('spoke') + ')"/>' +
        '<path d="' + GLINT + '" fill="none" stroke="url(#' + id('glint') + ')" stroke-width="1.1" stroke-linecap="round"/>' +
      '</g>';
    }
    out += '<circle cx="120" cy="120" r="19" fill="url(#' + id('hub') + ')"/>' +
      '<circle cx="120" cy="120" r="19" fill="none" stroke="#000000" stroke-opacity="0.5" stroke-width="0.9"/>' +
      '<circle cx="120" cy="120" r="17.7" fill="none" stroke="' + m.hiCol + '" stroke-opacity="' + (m.hiOp * 0.45).toFixed(2) + '" stroke-width="1.1"/>' +
      '<circle cx="120" cy="120" r="14" fill="url(#' + id('hubCap') + ')"/>' +
      (m.facet ? facetFan(120, 120, 13.9, 22.5) : '') +
      '<circle cx="120" cy="120" r="14" fill="none" stroke="url(#' + id('hubRing') + ')" stroke-width="1.3"/>' +
      '<path d="M 108.3 115.7 A 12.5 12.5 0 0 1 120 107.5" fill="none" stroke="' + m.hiCol + '" stroke-opacity="' + (m.hiOp * 0.8).toFixed(2) + '" stroke-width="1.5" stroke-linecap="round"/>' +
      '<circle cx="120" cy="120" r="2.7" fill="url(#' + id('hubRing') + ')"/>' +
      '<circle cx="119.2" cy="119.2" r="0.9" fill="' + m.hiCol + '" opacity="' + m.hiOp.toFixed(2) + '"/>' +
    '</g>';

    /* Деликатные искры Diamond (не вращаются) */
    if (m.facet) {
      out += '<g class="cw-sparkles" fill="#ffffff" opacity="0.9">' +
        '<g transform="translate(42 58) scale(0.95)"><path class="cw-sparkle" d="' + STAR + '"/></g>' +
        '<g transform="translate(198 46) scale(0.68)"><path class="cw-sparkle s2" d="' + STAR + '"/></g>' +
        '<g transform="translate(204 170) scale(0.52)"><path class="cw-sparkle s3" d="' + STAR + '"/></g>' +
      '</g>';
    }
    return out;
  }

  /**
   * @param {HTMLElement} host контейнер колеса
   * @param {{label?:string, reducedMotion?:function}} opts
   */
  function createProgressWheel(host, opts) {
    opts = opts || {};
    if (!host) throw new Error('ProgressWheel: не передан контейнер');

    var uid = 'cw' + (++wheelSeq);
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 ' + VB + ' ' + VB);
    svg.setAttribute('class', 'cw');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', opts.label || 'Колесо прогресса Cheeze');

    var defs = '';
    var body = '';
    MATERIALS.forEach(function (m) {
      var id = function (name) { return uid + '-' + m.id + '-' + name; };
      defs += buildDefs(m, id);
      body += '<g class="cw-layer" data-material="' + m.id + '" ' +
        'style="--cw-glow:' + rgba(m.glowCol, m.glowOp) + '">' + layerBody(m, id) + '</g>';
    });
    svg.innerHTML = '<defs>' + defs + '</defs>' + body;
    host.appendChild(svg);

    var layers = Array.prototype.slice.call(svg.querySelectorAll('.cw-layer'));
    var rating = 0;
    var token = 0;
    var timers = [];

    function isReduced() {
      if (typeof opts.reducedMotion === 'function') return !!opts.reducedMotion();
      try {
        return !!(typeof window !== 'undefined' && window.matchMedia &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch (err) { return false; }
    }

    function clearTimers() {
      timers.forEach(clearTimeout);
      timers = [];
    }

    function later(fn, ms, tk) {
      var id = setTimeout(function () {
        if (tk === token) fn();
      }, ms);
      timers.push(id);
      return id;
    }

    function setOuter(angle, duration, easing) {
      layers.forEach(function (layer) {
        var outer = layer.querySelector('.cw-outer');
        if (!outer) return;
        outer.style.transition = duration > 0
          ? 'transform ' + duration + 'ms ' + (easing || 'cubic-bezier(0.22, 0.85, 0.25, 1)')
          : 'none';
        outer.style.transform = 'rotate(' + angle + 'deg)';
      });
    }

    function showMaterial(matId) {
      layers.forEach(function (layer) {
        layer.classList.toggle('is-current', layer.dataset.material === matId);
      });
    }

    function applyBeads(count, pop) {
      layers.forEach(function (layer) {
        var beads = layer.querySelectorAll('.cw-bead');
        Array.prototype.forEach.call(beads, function (bead, i) {
          var wasOn = bead.classList.contains('is-on');
          var on = i < count;
          bead.classList.toggle('is-on', on);
          if (on && pop && !wasOn) {
            bead.classList.remove('is-pop');
            void bead.getBoundingClientRect();
            bead.classList.add('is-pop');
            setTimeout(function () { bead.classList.remove('is-pop'); }, 720);
          } else if (!on) {
            bead.classList.remove('is-pop');
          }
        });
      });
    }

    /**
     * Устанавливает рейтинг и анимирует колесо.
     * opts.animate === false — мгновенно; opts.force — даже если рейтинг не изменился.
     */
    function setRating(next, options) {
      options = options || {};
      next = Rating.clampRating(next);
      var animate = options.animate !== false && !isReduced();
      var prev = rating;

      if (next === prev && !options.force) return;
      var tk = ++token;
      clearTimers();

      var prevMat = Rating.materialFor(prev);
      var nextMat = Rating.materialFor(next);
      var prevLevel = Math.floor(prev / LEVEL);
      var nextLevel = Math.floor(next / LEVEL);
      rating = next;

      /* Мгновенный режим */
      if (!animate) {
        showMaterial(nextMat.id);
        setOuter(next * 1.44, 0);
        applyBeads(Rating.activeStages(next), false);
        return;
      }

      /* Переход на следующий материал: доворот до 360°, смена фактуры, новый цикл */
      if (nextLevel > prevLevel) {
        var boundary = nextLevel * 360;
        var totalDelta = boundary - prev * 1.44;
        var spinMs = nextLevel - prevLevel === 1
          ? Math.max(520, Math.min(1050, 300 + totalDelta * 1.15))
          : 980;

        setOuter(boundary, spinMs, 'cubic-bezier(0.35, 0.15, 0.2, 1)');
        applyBeads(Rating.STAGES, true);

        later(function () {
          setOuter(boundary, 0);
          showMaterial(nextMat.id);
          void svg.getBoundingClientRect();

          applyBeads(0, false);
          var target = next * 1.44;
          var settleMs = Math.max(520, Math.min(1100, 460 + (target - boundary) * 1.5));
          setOuter(target, settleMs, 'cubic-bezier(0.2, 0.85, 0.25, 1)');

          later(function () {
            applyBeads(Rating.activeStages(next), true);
          }, 70, tk);
        }, spinMs + 30, tk);
        return;
      }

      /* Понижение рейтинга (в том числе ниже границы материала) */
      if (nextLevel < prevLevel) {
        showMaterial(nextMat.id);
        setOuter(next * 1.44, 700, 'cubic-bezier(0.2, 0.85, 0.25, 1)');
        applyBeads(Rating.activeStages(next), false);
        return;
      }

      /* Обычное изменение внутри диапазона */
      var angleDelta = Math.abs(next - prev) * 1.44;
      var dur = Math.max(420, Math.min(1000, 380 + angleDelta * 2.6));
      setOuter(next * 1.44, dur, 'cubic-bezier(0.2, 0.85, 0.25, 1)');
      applyBeads(Rating.activeStages(next), true);
    }

    function destroy() {
      token += 1;
      clearTimers();
      if (svg.parentNode) svg.parentNode.removeChild(svg);
    }

    // Начальное состояние — минимальный материал без анимации.
    setRating(0, { animate: false, force: true });

    return {
      el: svg,
      setRating: setRating,
      getRating: function () { return rating; },
      destroy: destroy
    };
  }

  createProgressWheel.rgba = rgba;
  return createProgressWheel;
});
