/*
 * cheeze. ui / rewards
 * Визуальные награды за серии верных ответов: слой поверх карточки
 * приложения, который не перехватывает клики (pointer-events: none)
 * и не мешает нажимать «Дальше».
 *
 * Эффекты:
 *   flash     — короткая золотая вспышка и тонкое кольцо (3 подряд);
 *   particles — мягкий фонтан золотых частиц и подпись (5 подряд);
 *   knight    — конь Cheeze делает ход буквой Г по золотому следу (10 подряд);
 *   festival  — расширенная праздничная сцена с колесом, конём, лучами
 *               и частицами (20 подряд и каждые следующие 20);
 *   calm      — спокойная плашка без движения (reduced motion / эффекты выключены).
 *
 * Новые эффекты добавляются функциями play* и строчкой в trigger().
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CheezeUI = root.CheezeUI || {};
    root.CheezeUI.createRewards = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var GOLD = ['#c9a24b', '#e6c36a', '#a8822f', '#1f1d1a', '#e8c877', '#d9b665'];
  var IVORY = ['#e8c877', '#f5e7c2', '#c9a24b', '#ffffff', '#f3d98f', '#b08a3c', '#fbf6ea'];

  var WHEEL_BLADES =
    '<path d="M12 8.9c.2-2.1 1.4-3.6 3.6-4.3"/>' +
    '<path d="M15.1 12c2.1.2 3.6 1.4 4.3 3.6"/>' +
    '<path d="M12 15.1c-.2 2.1-1.4 3.6-3.6 4.3"/>' +
    '<path d="M8.9 12c-2.1-.2-3.6-1.4-4.3-3.6"/>';

  function wheelMarkup(extraClass) {
    return '<svg class="fx-wheel' + (extraClass ? ' ' + extraClass : '') + '" viewBox="0 0 24 24" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="9.2"/>' + WHEEL_BLADES +
      '<circle class="fx-wheel__dot" cx="12" cy="12" r="1.25"/>' +
    '</svg>';
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function rgba(hex, a) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function prefersReduced() {
    return !!(typeof window !== 'undefined' && window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function createRewards(container) {
    if (!container) {
      return { trigger: function () {}, clear: function () {} };
    }

    var layer = document.createElement('div');
    layer.className = 'rewards';
    layer.setAttribute('aria-hidden', 'true');
    container.appendChild(layer);

    var timers = [];

    function later(fn, ms) {
      var id = setTimeout(function () {
        var idx = timers.indexOf(id);
        if (idx !== -1) timers.splice(idx, 1);
        fn();
      }, ms);
      timers.push(id);
      return id;
    }

    function clear() {
      timers.forEach(function (id) { clearTimeout(id); });
      timers = [];
      layer.innerHTML = '';
    }

    /** Координаты центра якоря (например, плашки с верным ответом) внутри карточки. */
    function anchorPoint(anchor) {
      var box = container.getBoundingClientRect();
      var rect = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
      if (!rect || (!rect.width && !rect.height)) rect = box;
      var x = rect.left - box.left + rect.width / 2;
      var y = rect.top - box.top + rect.height / 2;
      var pad = 28;
      return {
        x: Math.max(pad, Math.min(box.width - pad, x)),
        y: Math.max(pad, Math.min(box.height - pad, y)),
        w: box.width,
        h: box.height
      };
    }

    function spawnParticles(host, x, y, count, opts) {
      opts = opts || {};
      var palette = opts.palette || GOLD;
      var frag = document.createDocumentFragment();
      for (var i = 0; i < count; i++) {
        var p = document.createElement('span');
        var kind = Math.random();
        p.className = 'fx-p ' + (kind < 0.3 ? 'fx-p--dot' : kind < 0.66 ? 'fx-p--spark' : 'fx-p--petal');
        var angle = opts.angle == null
          ? rand(0, Math.PI * 2)
          : opts.angle + rand(-(opts.spread || 0), opts.spread || 0);
        var dist = rand(opts.minDist || 30, opts.maxDist || 120);
        p.style.left = x.toFixed(1) + 'px';
        p.style.top = y.toFixed(1) + 'px';
        p.style.setProperty('--dx', (Math.cos(angle) * dist).toFixed(1) + 'px');
        p.style.setProperty('--dy', (Math.sin(angle) * dist).toFixed(1) + 'px');
        p.style.setProperty('--rot', Math.round(rand(-220, 220)) + 'deg');
        p.style.setProperty('--size', rand(opts.minSize || 4, opts.maxSize || 9).toFixed(1) + 'px');
        p.style.setProperty('--dur', rand(opts.minDur || 0.9, opts.maxDur || 1.5).toFixed(2) + 's');
        p.style.setProperty('--delay', rand(0, opts.stagger || 0).toFixed(2) + 's');
        p.style.background = palette[i % palette.length];
        frag.appendChild(p);
      }
      host.appendChild(frag);
    }

    function spawnTwinkles(host, x, y, count, radius, palette, staggerMax) {
      var frag = document.createDocumentFragment();
      for (var i = 0; i < count; i++) {
        var p = document.createElement('span');
        var angle = rand(0, Math.PI * 2);
        var r = radius * Math.sqrt(Math.random());
        p.className = 'fx-p fx-p--spark fx-p--twinkle';
        p.style.left = (x + Math.cos(angle) * r).toFixed(1) + 'px';
        p.style.top = (y + Math.sin(angle) * r).toFixed(1) + 'px';
        p.style.setProperty('--size', rand(5, 11).toFixed(1) + 'px');
        p.style.setProperty('--dur', rand(0.7, 1.15).toFixed(2) + 's');
        p.style.setProperty('--delay', rand(0.15, staggerMax || 0.95).toFixed(2) + 's');
        p.style.background = palette[i % palette.length];
        frag.appendChild(p);
      }
      host.appendChild(frag);
    }

    function captionEl(streak, title) {
      var cap = document.createElement('div');
      cap.className = 'fx-caption';
      cap.innerHTML =
        '<span class="fx-caption__wheel">' + wheelMarkup() + '</span>' +
        '<span class="fx-caption__text"><strong>' + streak + ' подряд</strong><em>' + title + '</em></span>';
      return cap;
    }

    /* ------------------------------------------------------------------ */
    /* Эффекты                                                             */
    /* ------------------------------------------------------------------ */

    function playFlash(def, streak, pt) {
      var stage = document.createElement('div');
      stage.className = 'fx-stage';
      stage.style.left = pt.x.toFixed(1) + 'px';
      stage.style.top = pt.y.toFixed(1) + 'px';
      stage.innerHTML =
        '<span class="fx-glow"></span>' +
        '<span class="fx-ring"></span>' +
        '<span class="fx-ring fx-ring--late"></span>';
      layer.appendChild(stage);
      later(function () {
        if (stage.parentNode) stage.parentNode.removeChild(stage);
      }, 1300);
    }

    function playParticles(def, streak, pt) {
      var stage = document.createElement('div');
      stage.className = 'fx-stage';
      stage.style.left = pt.x.toFixed(1) + 'px';
      stage.style.top = pt.y.toFixed(1) + 'px';
      stage.innerHTML = '<span class="fx-halo"></span><span class="fx-ring fx-ring--soft"></span>';

      spawnParticles(stage, 0, 0, 22, {
        angle: -Math.PI / 2, spread: 1.3, minDist: 48, maxDist: 165,
        minSize: 4, maxSize: 9, minDur: 1.0, maxDur: 1.7, stagger: 0.14
      });
      spawnParticles(stage, 0, 6, 6, {
        angle: Math.PI / 2, spread: 0.9, minDist: 24, maxDist: 68,
        minSize: 3, maxSize: 6, minDur: 0.8, maxDur: 1.25, stagger: 0.08
      });
      layer.appendChild(stage);

      var cap = captionEl(streak, def.title);
      cap.style.left = pt.x.toFixed(1) + 'px';
      cap.style.top = Math.max(78, pt.y - 98).toFixed(1) + 'px';
      layer.appendChild(cap);

      later(function () {
        if (stage.parentNode) stage.parentNode.removeChild(stage);
        if (cap.parentNode) cap.parentNode.removeChild(cap);
      }, 2050);
    }

    function playKnight(def, streak, pt) {
      var W = 300;
      var H = 264;
      var left = Math.max(4, Math.min(pt.w - W - 4, pt.x - W / 2));
      var top = Math.max(6, Math.min(pt.h - H - 6, pt.y - 190));
      if (pt.h < H + 12) top = Math.max(6, pt.y - 190);

      var stage = document.createElement('div');
      stage.className = 'fx-knight';
      stage.style.left = left.toFixed(1) + 'px';
      stage.style.top = top.toFixed(1) + 'px';
      stage.innerHTML =
        '<span class="fx-knight__glow"></span>' +
        '<svg class="fx-knight__path" viewBox="0 0 300 264" aria-hidden="true">' +
          '<path class="fx-path-line" pathLength="1" d="M84 204 H176 Q188 204 188 192 V150"/>' +
          '<circle class="fx-path-dot" cx="84" cy="204" r="3"/>' +
          '<circle class="fx-path-dot fx-path-dot--end" cx="188" cy="150" r="4"/>' +
        '</svg>' +
        '<span class="fx-knight__piece"><img src="assets/pieces/bN.svg" alt="" draggable="false"></span>' +
        '<span class="fx-ring fx-knight__ring"></span>';
      layer.appendChild(stage);

      var cap = captionEl(streak, def.title);
      cap.classList.add('fx-knight__label');
      stage.appendChild(cap);

      // Золотые брызги в точке приземления коня.
      later(function () {
        if (!stage.parentNode) return;
        spawnParticles(stage, 188, 150, 9, {
          minDist: 18, maxDist: 62, minSize: 3, maxSize: 7,
          minDur: 0.6, maxDur: 1.0, stagger: 0.06
        });
      }, 1020);

      later(function () {
        if (stage.parentNode) stage.parentNode.removeChild(stage);
      }, 2500);
    }

    function playFestival(def, streak, pt) {
      var wrap = document.createElement('div');
      wrap.className = 'fx-festival';
      wrap.innerHTML =
        '<span class="fx-festival__veil"></span>' +
        '<span class="fx-festival__rays"></span>' +
        '<span class="fx-festival__wheel">' + wheelMarkup() + '</span>' +
        '<span class="fx-festival__ring"></span>' +
        '<span class="fx-festival__ring fx-festival__ring--2"></span>' +
        '<span class="fx-festival__ring fx-festival__ring--3"></span>' +
        '<span class="fx-festival__piece"><img src="assets/pieces/wN.svg" alt="" draggable="false"></span>' +
        '<div class="fx-festival__burst"></div>' +
        '<div class="fx-festival__caption">' +
          '<span class="fx-festival__eyebrow">Серия</span>' +
          '<strong>' + streak + ' подряд</strong>' +
          '<em>' + (def.note || def.title) + '</em>' +
        '</div>';
      layer.appendChild(wrap);

      var burst = wrap.querySelector('.fx-festival__burst');
      var cx = pt.w / 2;
      var cy = pt.h * 0.43;

      spawnParticles(burst, cx, cy, 30, {
        palette: IVORY, minDist: 60, maxDist: 250, minSize: 4, maxSize: 10,
        minDur: 1.3, maxDur: 2.4, stagger: 0.25
      });
      spawnParticles(burst, cx, cy, 12, {
        palette: IVORY, angle: -Math.PI / 2, spread: 1.0, minDist: 150, maxDist: 300,
        minSize: 5, maxSize: 12, minDur: 1.6, maxDur: 2.6, stagger: 0.35
      });
      spawnTwinkles(burst, cx, cy, 14, 170, IVORY, 0.95);

      later(function () {
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      }, 3300);
    }

    function calm(def, streak) {
      var badge = document.createElement('div');
      badge.className = 'fx-calm';
      badge.innerHTML =
        '<span class="fx-calm__wheel">' + wheelMarkup() + '</span>' +
        '<span class="fx-calm__text"><strong>' + (def.title || (streak + ' подряд')) + '</strong>' +
        (def.note ? '<em>' + def.note + '</em>' : '') + '</span>';
      layer.appendChild(badge);
      later(function () {
        if (badge.parentNode) badge.parentNode.removeChild(badge);
      }, 2600);
    }

    /* --- Новый материал (каждые 250 рейтинга) --- */

    function playLevelUp(def, streak, pt) {
      var mat = def.material || {};
      var hi = mat.hiCol || '#ffffff';
      var glow = mat.glowCol || '#c9a24b';
      var palette = [mat.c0 || '#e8c877', mat.c1 || '#c9a24b', mat.c2 || '#9a7a32', hi, mat.glowCol || '#f1d992'];

      var stage = document.createElement('div');
      stage.className = 'fx-stage fx-levelup';
      stage.style.left = pt.x.toFixed(1) + 'px';
      stage.style.top = pt.y.toFixed(1) + 'px';
      stage.style.setProperty('--tier-hi', rgba(hi, 0.9));
      stage.style.setProperty('--tier-glow', rgba(glow, 0.5));
      stage.innerHTML =
        '<span class="fx-halo" style="background: radial-gradient(closest-side, ' + rgba(glow, 0.5) + ', ' + rgba(glow, 0.14) + ' 46%, rgba(0,0,0,0) 74%)"></span>' +
        '<span class="fx-ring fx-ring--tier"></span>' +
        '<span class="fx-ring fx-ring--tier fx-ring--late"></span>';
      spawnParticles(stage, 0, 0, 16, {
        palette: palette, angle: -Math.PI / 2, spread: 1.35, minDist: 42, maxDist: 140,
        minSize: 4, maxSize: 9, minDur: 0.95, maxDur: 1.55, stagger: 0.12
      });
      layer.appendChild(stage);

      var cap = document.createElement('div');
      cap.className = 'fx-caption fx-caption--tier';
      cap.style.left = pt.x.toFixed(1) + 'px';
      cap.style.top = Math.max(78, pt.y - 100).toFixed(1) + 'px';
      cap.style.setProperty('--tier-line', rgba(mat.c1 || '#c9a24b', 0.6));
      cap.style.setProperty('--tier-dot', mat.c0 || '#ffffff');
      cap.style.setProperty('--tier-glow', rgba(glow, 0.7));
      cap.innerHTML =
        '<span class="fx-caption__dot"></span>' +
        '<span class="fx-caption__text"><strong>Новый материал · ' + (mat.name || def.title || '') + '</strong>' +
        '<em>' + (mat.range || def.note || '') + '</em></span>';
      layer.appendChild(cap);

      later(function () {
        if (stage.parentNode) stage.parentNode.removeChild(stage);
        if (cap.parentNode) cap.parentNode.removeChild(cap);
      }, 2150);
    }

    /* --- Diamond (2000 рейтинга) --- */

    var GEM_SVG =
      '<svg viewBox="0 0 120 120" aria-hidden="true">' +
        '<polygon points="60,8 102,38 60,114 18,38" fill="#dff3fa" fill-opacity="0.9"/>' +
        '<polygon points="60,8 76,38 60,114 44,38" fill="#ffffff" fill-opacity="0.62"/>' +
        '<polygon points="60,8 44,38 18,38" fill="#ffffff" fill-opacity="0.86"/>' +
        '<polygon points="60,8 76,38 102,38" fill="#9ed3e5" fill-opacity="0.55"/>' +
        '<polygon points="18,38 44,38 60,114" fill="#6fa5ba" fill-opacity="0.42"/>' +
        '<polygon points="102,38 76,38 60,114" fill="#ffffff" fill-opacity="0.3"/>' +
        '<polygon points="18,38 102,38 76,38 44,38" fill="#ffffff" fill-opacity="0.32"/>' +
        '<path d="M18 38 H102 M44 38 L60 8 L76 38 M44 38 L60 114 L76 38" fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.1" stroke-linejoin="round"/>' +
      '</svg>';

    function playDiamond(def, streak, pt) {
      var icy = ['#e8c877', '#f5fbff', '#c9a24b', '#ffffff', '#bfe6f4', '#e9f8ff', '#f3d98f'];
      var wrap = document.createElement('div');
      wrap.className = 'fx-festival fx-diamond';
      wrap.innerHTML =
        '<span class="fx-festival__veil"></span>' +
        '<span class="fx-festival__rays"></span>' +
        '<span class="fx-festival__ring"></span>' +
        '<span class="fx-festival__ring fx-festival__ring--2"></span>' +
        '<span class="fx-festival__ring fx-festival__ring--3"></span>' +
        '<span class="fx-diamond__gem">' + GEM_SVG + '</span>' +
        '<div class="fx-festival__burst"></div>' +
        '<div class="fx-festival__caption">' +
          '<span class="fx-festival__eyebrow">Финальный материал</span>' +
          '<strong>Diamond</strong>' +
          '<em>2000+ рейтинга · открыт навсегда</em>' +
        '</div>';
      layer.appendChild(wrap);

      var burst = wrap.querySelector('.fx-festival__burst');
      var cx = pt.w / 2;
      var cy = pt.h * 0.43;
      spawnParticles(burst, cx, cy, 30, {
        palette: icy, minDist: 60, maxDist: 250, minSize: 4, maxSize: 10,
        minDur: 1.4, maxDur: 2.5, stagger: 0.25
      });
      spawnTwinkles(burst, cx, cy, 20, 190, icy, 1.05);

      later(function () {
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      }, 3500);
    }

    /**
     * Запускает награду.
     * @param {object} def определение из core/achievements
     * @param {{streak?: number, anchor?: Element, calm?: boolean}} opts
     */
    function trigger(def, opts) {
      if (!def) return;
      opts = opts || {};
      var streak = opts.streak || def.at || 0;
      clear();
      if (opts.calm || prefersReduced()) {
        calm(def, streak);
        return;
      }
      var pt = anchorPoint(opts.anchor);
      switch (def.effect) {
        case 'flash': playFlash(def, streak, pt); break;
        case 'particles': playParticles(def, streak, pt); break;
        case 'knight': playKnight(def, streak, pt); break;
        case 'festival': playFestival(def, streak, pt); break;
        case 'levelup': playLevelUp(def, streak, pt); break;
        case 'diamond': playDiamond(def, streak, pt); break;
        default: playFlash(def, streak, pt);
      }
    }

    return { trigger: trigger, clear: clear };
  }

  return createRewards;
});
