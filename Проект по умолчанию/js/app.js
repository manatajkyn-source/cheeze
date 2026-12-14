/*
 * cheeze. app / веб-оболочка
 * Экраны: главное меню, игра (адаптивные задачи Lichess) и тренировка.
 * Вся шахматная и адаптивная логика — в core/; здесь только DOM, события
 * и связка со звуком, наградами и колесом прогресса.
 */
(function () {
  'use strict';

  var Core = window.CheezeCore;
  var Themes = Core.themes;
  var Rating = Core.rating;
  var GameSession = Core.gameSession;
  var Puzzles = Core.puzzles;
  var ProgressModel = Core.progress;
  var Achievements = Core.achievements;
  var Adaptive = Core.adaptive;
  var Selector = Core.selector;

  var STORAGE_KEY = 'cheeze.v1';
  var SCREENS = ['menu', 'play', 'training'];
  var HISTORY_SHOWN = 6;

  var $ = function (sel, rootEl) { return (rootEl || document).querySelector(sel); };
  var $$ = function (sel, rootEl) { return Array.prototype.slice.call((rootEl || document).querySelectorAll(sel)); };

  /* ======================================================================
     Хранилище и прогресс
     ====================================================================== */

  var Storage = {
    load: function () {
      try {
        var raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (err) {
        return null;
      }
    },
    save: function (data) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (err) { /* приватный режим */ }
    }
  };

  var progress = ProgressModel.normalize(Storage.load());

  function persist() {
    Storage.save(progress);
  }

  function applySettings() {
    document.body.classList.toggle('no-motion', !progress.settings.animations);
    document.body.classList.toggle('calm-effects', !progress.settings.effects);
  }

  /* ======================================================================
     Звук, награды, колесо
     ====================================================================== */

  var Sound = window.CheezeUI.createSound();
  var rewards = window.CheezeUI.createRewards($('#card'));
  var reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  function prefersReducedMotion() {
    return !!(reducedMotionQuery && reducedMotionQuery.matches);
  }

  /** Спокойный режим: reduced motion, выключенные анимации или интенсивные эффекты. */
  function effectsAreCalm() {
    return prefersReducedMotion() || !progress.settings.animations || !progress.settings.effects;
  }

  /** Колесо тоже замирает в спокойном режиме. */
  function wheelAnimationsOff() {
    return prefersReducedMotion() || !progress.settings.animations || !progress.settings.effects;
  }

  function playSound(kind) {
    if (!progress.settings.sound) return;
    try { Sound.play(kind); } catch (err) { /* звук не критичен */ }
  }

  function primeSound() {
    if (!progress.settings.sound) return;
    try { Sound.unlock(); } catch (err) { /* звук не критичен */ }
  }

  document.addEventListener('pointerdown', primeSound, { passive: true });
  document.addEventListener('keydown', primeSound);

  if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === 'function') {
    reducedMotionQuery.addEventListener('change', function () {
      if (prefersReducedMotion() && rewards) rewards.clear();
    });
  }

  function vibrate(pattern) {
    if (!progress.settings.haptics || !pattern || typeof navigator.vibrate !== 'function') return;
    try { navigator.vibrate(pattern); } catch (err) { /* вибрация не критична */ }
  }

  var liveRegion = $('#reward-live');

  function announce(text) {
    if (!liveRegion) return;
    liveRegion.textContent = '';
    setTimeout(function () { liveRegion.textContent = text; }, 30);
  }

  var homeWheel = window.CheezeUI.createProgressWheel($('#home-wheel'), {
    label: 'Колесо прогресса Cheeze', reducedMotion: wheelAnimationsOff
  });
  var sideWheel = window.CheezeUI.createProgressWheel($('#play-wheel'), {
    label: 'Колесо прогресса Cheeze', reducedMotion: wheelAnimationsOff
  });
  var miniWheel = window.CheezeUI.createProgressWheel($('#play-mini-wheel'), {
    label: 'Прогресс', reducedMotion: wheelAnimationsOff
  });
  var wheels = [homeWheel, sideWheel, miniWheel];

  function syncWheels(animate, rating) {
    var r = typeof rating === 'number' ? rating : progress.rating;
    wheels.forEach(function (wheel) {
      try { wheel.setRating(r, { animate: !!animate }); } catch (err) { /* колесо не критично */ }
    });
  }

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

  function mixHex(a, b, t) {
    var A = hexToRgb(a), B = hexToRgb(b);
    return '#' + [0, 1, 2].map(function (i) {
      return Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0');
    }).join('');
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ======================================================================
     Отрисовка прогресса (меню, колесо в игре, мини-чип)
     ====================================================================== */

  var deltaTimer = null;

  function paintProgressUI() {
    var r = progress.rating;
    var mat = Rating.materialFor(r);
    var next = Rating.nextMaterial(r);
    var frac = Rating.progressInLevel(r);
    var pct = Math.round(frac * 100);
    var stages = Rating.activeStages(r);
    var cal = Adaptive.calibrationInfo(progress);
    var barBg = 'linear-gradient(90deg, ' + mat.c2 + ', ' + mat.c0 + ')';
    var nextText = next
      ? 'до ' + next.name + ': ' + Rating.ratingToNextMaterial(r)
      : 'Diamond — финальный материал';
    var stagesText = stages + ' / 8 этапов · ' + pct + '%';

    /* Главное меню */
    var home = $('.screen--home');
    if (home) {
      home.style.setProperty('--mat-color', mixHex(mat.c0, mat.c1, 0.25));
      home.style.setProperty('--mat-glow', rgba(mat.glowCol, Math.max(0.14, mat.glowOp)));
    }
    var hm = $('[data-home-material]');
    if (hm) hm.textContent = mat.name;
    var hr = $('[data-home-range]');
    if (hr) hr.textContent = mat.range;
    var hrating = $('[data-home-rating]');
    if (hrating) hrating.textContent = r;
    var hbar = $('[data-home-bar]');
    if (hbar) {
      hbar.style.width = (frac * 100).toFixed(2) + '%';
      hbar.style.background = barBg;
    }
    var hstages = $('[data-home-stages]');
    if (hstages) hstages.textContent = stagesText;
    var hnext = $('[data-home-next]');
    if (hnext) hnext.textContent = nextText;
    var hsub = $('[data-home-subtitle]');
    if (hsub) {
      if (!cal.done) {
        hsub.textContent = cal.step > 0
          ? 'Калибровка: ' + cal.step + ' из ' + cal.total + ' пройдено — продолжим?'
          : 'Восемь задач откалибруют твой рейтинг.';
      } else {
        hsub.textContent = 'Задачи подбираются под твой рейтинг и слабые темы.';
      }
    }
    var hnote = $('[data-home-note]');
    if (hnote) {
      hnote.textContent = progress.attempts > 0
        ? 'Задачи Lichess · решено ' + progress.solved + ' · точность ' + ProgressModel.accuracy(progress) + '%'
        : 'Задачи Lichess · рейтинг растёт за верные решения';
    }

    /* Экран игры: боковое колесо и компактный чип */
    $$('[data-play-rating]').forEach(function (el) { el.textContent = r; });
    $$('[data-play-material]').forEach(function (el) { el.textContent = mat.name; });
    var pr = $('[data-play-range]');
    if (pr) pr.textContent = mat.range;
    var pbar = $('[data-play-bar]');
    if (pbar) {
      pbar.style.width = (frac * 100).toFixed(2) + '%';
      pbar.style.background = barBg;
    }
    var pstages = $('[data-play-stages]');
    if (pstages) pstages.textContent = stagesText;
    var pnext = $('[data-play-next-material]');
    if (pnext) pnext.textContent = nextText;
    var playScreen = $('.screen--play');
    if (playScreen) playScreen.style.setProperty('--mat-color', mixHex(mat.c0, mat.c1, 0.25));
    var pg = $('#play-wheel-glow');
    if (pg) pg.style.background = 'radial-gradient(circle at 50% 50%, ' + rgba(mat.glowCol, Math.max(0.14, mat.glowOp)) + ' 0%, transparent 62%)';
    var mg = $('#home-wheel-glow');
    if (mg) mg.style.background = 'radial-gradient(circle at 50% 50%, ' + rgba(mat.glowCol, Math.max(0.14, mat.glowOp)) + ' 0%, transparent 62%)';

    var streakEl = $('[data-play-streak]');
    if (streakEl) {
      if (progress.answerStreak > 0) {
        streakEl.hidden = false;
        streakEl.innerHTML = '<span>Серия</span><strong>' + progress.answerStreak + '</strong><em>лучшая ' + progress.bestAnswerStreak + '</em>';
      } else {
        streakEl.hidden = true;
      }
    }
  }

  function clearDelta() {
    var el = $('[data-play-delta]');
    if (!el) return;
    el.className = 'play-side__delta';
    el.textContent = '';
    clearTimeout(deltaTimer);
  }

  function showDelta(delta, rated) {
    var el = $('[data-play-delta]');
    if (!el) return;
    clearTimeout(deltaTimer);
    if (!rated) {
      el.textContent = 'тренировка';
      el.className = 'play-side__delta is-visible is-flat';
    } else {
      var text = delta > 0 ? '+' + delta : delta < 0 ? '−' + Math.abs(delta) : '±0';
      el.textContent = text;
      el.className = 'play-side__delta is-visible ' + (delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : 'is-flat');
    }
    deltaTimer = setTimeout(function () { el.classList.remove('is-visible'); }, 4200);
  }

  /* ======================================================================
     Модальные окна и тосты
     ====================================================================== */

  var modalReturnFocus = null;

  function openModal(title, html) {
    modalReturnFocus = document.activeElement;
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = html;
    $('#modal').hidden = false;
    var focusable = $('#modal').querySelector('button:not([disabled]):not([hidden])');
    if (focusable) {
      try { focusable.focus({ preventScroll: true }); } catch (err) { focusable.focus(); }
    }
  }

  function closeModal() {
    var modal = $('#modal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    if (playState && playState.pendingPromo) playState.pendingPromo = null;
    if (modalReturnFocus && document.contains(modalReturnFocus) && !modalReturnFocus.disabled) {
      try { modalReturnFocus.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }
    modalReturnFocus = null;
  }

  function anyModalOpen() {
    return !$('#modal').hidden;
  }

  var toastTimer = null;

  function toast(text, duration) {
    var el = $('#toast');
    el.textContent = text;
    el.hidden = false;
    requestAnimationFrame(function () { el.classList.add('is-visible'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('is-visible');
      setTimeout(function () { el.hidden = true; }, 260);
    }, duration || 2400);
  }

  function toggleRow(key, title, subtitle) {
    var on = !!progress.settings[key];
    return '' +
      '<div class="setting-row">' +
        '<div class="setting-info"><strong>' + title + '</strong><span>' + subtitle + '</span></div>' +
        '<button type="button" class="switch' + (on ? ' is-on' : '') + '" role="switch" ' +
          'aria-checked="' + on + '" aria-label="' + title + '" data-setting="' + key + '"></button>' +
      '</div>';
  }

  var resetArmed = false;
  var resetTimer = null;

  function handleReset(button) {
    if (!resetArmed) {
      resetArmed = true;
      button.textContent = 'Нажмите ещё раз, чтобы сбросить';
      clearTimeout(resetTimer);
      resetTimer = setTimeout(function () {
        resetArmed = false;
        if (document.contains(button)) button.textContent = 'Сбросить прогресс';
      }, 3200);
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    if (document.contains(button)) button.textContent = 'Сбросить прогресс';

    progress = ProgressModel.reset(progress);
    persist();
    applySettings();
    lastMistake = null;
    stopPlay();
    closeModal();
    clearDelta();
    syncWheels(false, progress.rating);
    paintProgressUI();
    show('menu');
    toast('Прогресс сброшен');
  }

  /* ======================================================================
     Настройки
     ====================================================================== */

  function openSettings() {
    var mat = Rating.materialFor(progress.rating);
    var html = '' +
      '<div class="modal-section">' +
        '<div class="modal-section-label">Звук и вид</div>' +
        toggleRow('sound', 'Звук', 'Деревянные ходы и мягкие аккорды наград') +
        toggleRow('animations', 'Анимации', 'Плавные переходы, колесо и эффекты') +
        toggleRow('lastMove', 'Последний ход', 'Подсвечивать ход соперника и последний ход') +
      '</div>' +
      '<div class="modal-section">' +
        '<div class="modal-section-label">Серии и награды</div>' +
        toggleRow('effects', 'Эффекты достижений', 'Вспышки, частицы и крупные анимации серий') +
        toggleRow('haptics', 'Тактильный отклик', 'Короткая вибрация на рубежах серии') +
        '<p class="modal-note">Рейтинг ' + progress.rating + ' · ' + mat.name + ' (' + mat.range + ') · решено ' +
          progress.solved + ' · точность ' + ProgressModel.accuracy(progress) + '%</p>' +
      '</div>' +
      '<div class="modal-section">' +
        '<div class="modal-section-label">Прогресс</div>' +
        '<p class="modal-note">Всё хранится локально в этом браузере, без аккаунта. Сброс вернёт рейтинг к Graphite и запустит калибровку заново.</p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn--danger" data-reset>Сбросить прогресс</button>' +
        '</div>' +
      '</div>';
    openModal('Настройки', html);
  }

  function toggleSetting(button) {
    var key = button.dataset.setting;
    progress = ProgressModel.setSetting(progress, key, !progress.settings[key]);
    persist();
    applySettings();
    button.classList.toggle('is-on', !!progress.settings[key]);
    button.setAttribute('aria-checked', String(!!progress.settings[key]));
    if (key === 'sound' && progress.settings.sound) playSound('move');
    if (key === 'haptics' && progress.settings.haptics) vibrate([12]);
    if (key === 'lastMove' && playState && playState.session) renderPlayBoard();
  }

  /* ======================================================================
     Профиль и статистика
     ====================================================================== */

  function themeRowsHtml(rows, emptyText) {
    if (!rows.length) return '<p class="profile-empty">' + emptyText + '</p>';
    return rows.map(function (row) {
      return '<div class="theme-row">' +
        '<span class="theme-row__name">' + escapeHtml(row.label) + '</span>' +
        '<em>' + row.accuracy + '% · ' + row.attempts + '</em>' +
        '<span class="theme-row__bar"><i style="width:' + row.accuracy + '%"></i></span>' +
      '</div>';
    }).join('');
  }

  function openProfile() {
    var p = progress;
    var mat = Rating.materialFor(p.rating);
    var cal = Adaptive.calibrationInfo(p);
    var weak = Adaptive.weakThemes(p, 3);
    var strong = Adaptive.strongThemes(p, 3);
    var history = p.history.slice(-HISTORY_SHOWN).reverse();

    var statsHtml = '' +
      '<div class="stats-grid">' +
        '<div class="stat"><strong>' + p.rating + '</strong><span>рейтинг</span></div>' +
        '<div class="stat"><strong>' + mat.name + '</strong><span>' + mat.range + '</span></div>' +
        '<div class="stat"><strong>' + p.solved + '</strong><span>решено задач</span></div>' +
        '<div class="stat"><strong>' + ProgressModel.accuracy(p) + '%</strong><span>точность · ' + p.correct + ' из ' + p.attempts + '</span></div>' +
        '<div class="stat"><strong>' + p.bestAnswerStreak + '</strong><span>лучшая серия</span></div>' +
        '<div class="stat"><strong>' + p.attempts + '</strong><span>всего попыток</span></div>' +
      '</div>';

    var calHtml = cal.done ? '' :
      '<p class="modal-note">Калибровка: ' + cal.step + ' из ' + cal.total + ' задач. После неё рейтинг и сложность станут стабильнее.</p>';

    var themesHtml = '' +
      '<div class="modal-section">' +
        '<div class="modal-section-label">Шахматные темы</div>' +
        '<div class="profile-themes">' +
          '<div class="profile-themes__col">' +
            '<div class="profile-themes__title">Сильные стороны</div>' +
            themeRowsHtml(strong, 'Пока мало данных — реши больше задач.') +
          '</div>' +
          '<div class="profile-themes__col">' +
            '<div class="profile-themes__title">Зоны роста</div>' +
            themeRowsHtml(weak, 'Ошибок пока нет — отличный старт.') +
          '</div>' +
        '</div>' +
      '</div>';

    var historyHtml = '<div class="modal-section"><div class="modal-section-label">Последние решения</div>';
    if (!history.length) {
      historyHtml += '<p class="profile-empty">История появится после первых задач.</p>';
    } else {
      historyHtml += '<ul class="history-list">' + history.map(function (h) {
        var labels = (h.themes || []).slice(0, 2).map(Themes.labelOf).join(' · ');
        var deltaText = h.mode === 'training' ? 'тренировка' : (h.delta > 0 ? '+' + h.delta : h.delta < 0 ? '−' + Math.abs(h.delta) : '±0');
        return '<li class="history-row ' + (h.correct ? 'is-ok' : 'is-bad') + '">' +
          '<span class="history-row__mark">' + (h.correct ? '✓' : '✕') + '</span>' +
          '<span class="history-row__main"><strong>Задача ' + h.rating + '</strong><span>' + escapeHtml(labels || 'Без темы') + '</span></span>' +
          '<em class="history-row__delta">' + deltaText + '</em>' +
        '</li>';
      }).join('') + '</ul>';
    }
    historyHtml += '</div>';

    var achHtml = '<div class="ach-list">' + Achievements.MILESTONES.map(function (item) {
      var count = p.achievements[item.id] || 0;
      return '<div class="ach-row' + (count ? ' is-earned' : '') + '">' +
        '<span class="ach-row__wheel"><svg class="icon" aria-hidden="true"><use href="#i-wheel" /></svg></span>' +
        '<span class="ach-row__text"><strong>' + item.at + (item.every ? '+' : '') + ' подряд · ' + item.title + '</strong>' +
        '<span>' + item.note + '</span></span>' +
        (count ? '<span class="ach-row__count">×' + count + '</span>' : '') +
      '</div>';
    }).join('') + '</div>';

    var html = '' + statsHtml + calHtml +
      '<div class="modal-note">Колесо прогресса: 250 рейтинга — новый материал, восемь элементов — восемь этапов текущего диапазона. Задачи — из открытой базы Lichess (CC0).</div>' +
      themesHtml + historyHtml +
      '<div class="modal-section"><div class="modal-section-label">Достижения за серии</div>' + achHtml + '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn--danger" data-reset>Сбросить прогресс</button>' +
      '</div>';
    openModal('Профиль', html);
  }

  function openExplanation() {
    var lm = lastMistake;
    if (!lm) return;
    var desc = lm.description || Themes.describe(lm.themes || []);
    var html = '' +
      '<div class="explain">' +
        '<p class="explain__verdict">' + (lm.chosenSan
          ? 'Ход <strong>' + escapeHtml(lm.chosenSan) + '</strong> не решает задачу.'
          : 'Задача осталась нерешённой.') + '</p>' +
        '<div class="explain-board-wrap"><div class="board" id="explain-board" aria-label="Позиция после правильной линии"></div></div>' +
        '<div class="explain__caption">Позиция после правильной линии</div>' +
        '<div class="explain__line"><span>Правильная линия</span><strong>' + escapeHtml(lm.solutionLine) + '</strong></div>' +
        (desc.labels.length ? '<div class="explain__themes">' + desc.labels.map(function (l) {
          return '<span class="theme-chip">' + escapeHtml(l) + '</span>';
        }).join('') + '</div>' : '') +
        (desc.text ? '<p class="explain__text">' + escapeHtml(desc.text) + '</p>' : '') +
        '<p class="explain__meta">' + (lm.mode === 'training'
          ? 'Тренировка · рейтинг не изменился'
          : 'Рейтинг: ' + (lm.delta > 0 ? '+' : '') + lm.delta) +
          ' · задача ' + lm.puzzleRating + '</p>' +
        '<div class="modal-actions"><button type="button" class="btn btn--primary" data-close-modal>Понятно</button></div>' +
      '</div>';
    openModal('Разбор ошибки', html);
    var el = $('#explain-board');
    if (el) {
      var board = window.CheezeUI.createBoard(el, {});
      board.render(lm.finalState, { orientation: lm.orientation, interactive: false, showLastMove: false });
    }
  }

  /* ======================================================================
     Роутер экранов
     ====================================================================== */

  var currentScreen = 'menu';

  function show(name, options) {
    options = options || {};
    if (SCREENS.indexOf(name) === -1) name = 'menu';
    if (name !== 'play' && currentScreen === 'play' && playState) stopPlay();
    if (name !== 'play') rewards.clear();
    currentScreen = name;

    $$('.screen').forEach(function (el) {
      el.classList.toggle('is-active', el.dataset.screen === name);
    });

    if (name === 'menu') paintProgressUI();
    if (name === 'training') renderTraining();

    if (options.hash !== false) {
      var target = '#' + name;
      if (location.hash !== target) history.pushState(null, '', target);
    }

    var scrollBody = $('.screen.is-active .training-body');
    if (scrollBody) scrollBody.scrollTop = 0;
  }

  window.addEventListener('popstate', function () {
    var name = location.hash.replace('#', '');
    if (SCREENS.indexOf(name) === -1) name = 'menu';
    if (name === 'play' && !playState) name = 'menu';
    if (name !== currentScreen) show(name, { hash: false });
  });

  /* ======================================================================
     Тренировка: настройки серии
     ====================================================================== */

  var DIFFICULTIES = [
    { id: 'auto', title: 'Авто', note: 'Под твой рейтинг', auto: true },
    { id: 'easy', title: 'Лёгкие', note: 'до 900', min: 300, max: 900 },
    { id: 'medium', title: 'Средние', note: '900–1400', min: 900, max: 1400 },
    { id: 'hard', title: 'Сложные', note: '1400–1900', min: 1400, max: 1900 },
    { id: 'expert', title: 'Очень сложные', note: '1900+', min: 1900, max: 2600 }
  ];
  var COUNTS = [5, 10, 20, 50];
  var trainingSetup = { category: 'all', difficulty: 'auto', count: 10 };

  function difficultyById(id) {
    for (var i = 0; i < DIFFICULTIES.length; i++) if (DIFFICULTIES[i].id === id) return DIFFICULTIES[i];
    return DIFFICULTIES[0];
  }

  function renderTraining() {
    var cats = $('#training-cats');
    if (cats) {
      cats.innerHTML = Themes.CATEGORIES.map(function (c) {
        var active = trainingSetup.category === c.id;
        return '<button type="button" class="train-opt' + (active ? ' is-active' : '') + '" ' +
          'data-train-cat="' + c.id + '" aria-pressed="' + active + '">' +
          '<strong>' + escapeHtml(c.title) + '</strong><span>' + escapeHtml(c.note) + '</span></button>';
      }).join('');
    }
    var diffs = $('#training-diffs');
    if (diffs) {
      diffs.innerHTML = DIFFICULTIES.map(function (d) {
        var active = trainingSetup.difficulty === d.id;
        return '<button type="button" class="train-opt' + (active ? ' is-active' : '') + '" ' +
          'data-train-diff="' + d.id + '" aria-pressed="' + active + '">' +
          '<strong>' + escapeHtml(d.title) + '</strong><span>' + escapeHtml(d.note) + '</span></button>';
      }).join('');
    }
    var counts = $('#training-counts');
    if (counts) {
      counts.innerHTML = COUNTS.map(function (n) {
        var active = trainingSetup.count === n;
        return '<button type="button" class="train-chip' + (active ? ' is-active' : '') + '" ' +
          'data-train-count="' + n + '" aria-pressed="' + active + '">' + n + '</button>';
      }).join('');
    }
  }

  /* ======================================================================
     Play: адаптивный цикл задач
     ====================================================================== */

  var playBoard = window.CheezeUI.createBoard($('#play-board'), {});
  var playState = null;
  var lastMistake = null;

  var repositoryPromise = null;

  /** Определяет репозиторий: локальный API с полной SQLite или статические паки. */
  function ensureRepository() {
    if (!repositoryPromise) {
      repositoryPromise = (function () {
        var api = Puzzles.createApiRepository({ baseUrl: '' });
        return api.health().then(function (health) {
          if (health && health.db) return api;
          return Puzzles.createPackRepository({ baseUrl: 'data/puzzles/' });
        });
      })().catch(function (err) {
        repositoryPromise = null;
        throw err;
      });
    }
    return repositoryPromise;
  }

  function safeSession(puzzle) {
    try {
      return GameSession.createSession(puzzle);
    } catch (err) {
      return null;
    }
  }

  /** Диапазоны рейтинга для запроса: основной и запасные (шире). */
  function buildRanges(cfg) {
    var ranges = [];
    if (cfg.mode === 'training') {
      var catThemes = Themes.categoryThemes(cfg.category);
      var diff = difficultyById(cfg.difficulty);
      if (diff.auto) {
        var tr = Adaptive.targetRange(progress, { window: 240 });
        ranges.push({ min: tr.min, max: tr.max, target: tr.target, spread: tr.window, themesAny: catThemes });
        ranges.push({ min: Math.max(300, tr.min - 180), max: Math.min(3000, tr.max + 180), target: tr.target, spread: tr.window + 180, themesAny: catThemes });
      } else {
        var mid = (diff.min + diff.max) / 2;
        var half = Math.max(120, (diff.max - diff.min) / 2);
        ranges.push({ min: diff.min, max: diff.max, target: mid, spread: half, themesAny: catThemes });
        ranges.push({ min: Math.max(300, diff.min - 150), max: Math.min(3000, diff.max + 150), target: mid, spread: half + 150, themesAny: catThemes });
      }
      ranges.push({ min: 300, max: 3000, target: ranges[0].target, spread: 900, themesAny: catThemes });
      return ranges;
    }

    var base = Adaptive.targetRange(progress);
    ranges.push({ min: base.min, max: base.max, target: base.target, spread: base.window, themesAny: [] });
    ranges.push({ min: Math.max(300, base.min - 160), max: Math.min(3000, base.max + 160), target: base.target, spread: base.window + 160, themesAny: [] });
    ranges.push({ min: 300, max: 3000, target: base.target, spread: 900, themesAny: [] });
    return ranges;
  }

  async function pickNextSession(S, myToken) {
    var repo = await ensureRepository();
    if (!playState || playState.token !== myToken) return null;
    var ranges = buildRanges(S.config);
    var recentIds = progress.history.slice(-12).map(function (h) { return h.id; });
    if (S.current) recentIds.push(S.current.id);
    var excludeIds = recentIds.slice(-30);
    var skip = {};
    var themeWeights = Adaptive.themeWeights(progress);
    var recentThemes = Adaptive.recentThemes(progress, 8);

    for (var r = 0; r < ranges.length; r++) {
      var range = ranges[r];
      var candidates = await repo.query({
        ratingMin: range.min,
        ratingMax: range.max,
        themesAny: range.themesAny || [],
        limit: 160,
        excludeIds: excludeIds
      });
      if (!playState || playState.token !== myToken) return null;
      candidates = candidates.filter(function (p) { return p && !skip[p.id]; });
      if (!candidates.length) continue;

      var ctx = {
        targetRating: range.target,
        spread: range.spread,
        themeWeights: themeWeights,
        recentThemes: recentThemes,
        seen: progress.seen,
        solved: progress.solvedIds,
        lastId: S.current ? S.current.id : null
      };

      for (var tries = 0; tries < 4; tries++) {
        var picked = Selector.pickPuzzle(candidates, ctx, null);
        if (!picked) break;
        var session = safeSession(picked.puzzle);
        if (session) return session;
        skip[picked.puzzle.id] = true;
        excludeIds.push(picked.puzzle.id);
        candidates = candidates.filter(function (p) { return p.id !== picked.puzzle.id; });
      }
    }
    throw new Error('Не нашлось подходящих задач для выбранных настроек. Попробуй изменить тему или сложность.');
  }

  function clearPlayTimers(S) {
    if (!S) return;
    (S.timers || []).forEach(clearTimeout);
    S.timers = [];
  }

  function playLater(S, fn, ms) {
    var token = S.token;
    var id = setTimeout(function () {
      if (!playState || playState.token !== token || playState !== S) return;
      fn();
    }, ms);
    S.timers.push(id);
    return id;
  }

  function stopPlay() {
    if (!playState) return;
    playState.token += 1;
    clearPlayTimers(playState);
    playState = null;
    rewards.clear();
  }

  function setOverlay(html) {
    var overlay = $('#play-overlay');
    var card = $('#play-overlay-card');
    if (!overlay || !card) return;
    if (!html) {
      overlay.hidden = true;
      card.innerHTML = '';
      return;
    }
    card.innerHTML = html;
    overlay.hidden = false;
  }

  function showLoadingOverlay() {
    setOverlay(
      '<div class="play-loading">' +
        '<span class="play-loading__ring" aria-hidden="true"></span>' +
        '<strong>Подбираем задачу…</strong>' +
        '<span>Адаптируем сложность под твой рейтинг</span>' +
      '</div>'
    );
  }

  function showPlayError(message) {
    var S = playState;
    if (S) {
      S.phase = 'error';
      S.advanceFn = null;
      clearPlayTimers(S);
    }
    $('[data-play-turn]').textContent = 'Задача не загружена';
    $('#play-feedback').hidden = true;
    setOverlay(
      '<div class="play-error">' +
        '<div class="eyebrow">Задачи Lichess</div>' +
        '<h3 class="result-title">Не удалось загрузить задачи</h3>' +
        '<p class="result-text">' + escapeHtml(message || 'Проверь подключение к базе задач.') + '</p>' +
        '<p class="result-text">Локальный сервер: <code>node tools/serve.js</code> или <code>powershell -ExecutionPolicy Bypass -File .\\serve.ps1</code>. Открывать файл напрямую как <code>file://</code> нельзя — браузер не даст загрузить базу.</p>' +
        '<div class="result-actions">' +
          '<button type="button" class="btn btn--primary" data-play-retry>Попробовать снова</button>' +
          '<button type="button" class="btn btn--ghost" data-nav="menu">В меню</button>' +
        '</div>' +
      '</div>'
    );
  }

  function renderPlayBoard() {
    var S = playState;
    if (!S || !S.session) return;
    var session = S.session;
    var st = S.useStart ? session.startState : session.state;
    playBoard.render(st, {
      orientation: session.orientation,
      selected: S.selected,
      moves: S.legalMoves,
      lastMove: S.useStart ? null : S.lastMove,
      checkColor: session.state.turn,
      showLastMove: progress.settings.lastMove,
      marks: S.useStart ? [] : S.marks,
      interactive: S.phase === 'user' && !S.useStart,
      onSquare: onPlaySquare
    });
  }

  function updatePlayHeader() {
    var S = playState;
    if (!S) return;
    var titleEl = $('[data-play-title]');
    var stepEl = $('[data-play-step]');
    if (S.mode === 'training') {
      var cat = Themes.categoryById(S.config.category);
      var shown = Math.min(S.answered + 1, S.config.count);
      if (titleEl) titleEl.textContent = 'Тренировка';
      if (stepEl) stepEl.textContent = 'Тренировка · ' + cat.title + ' · ' + shown + ' из ' + S.config.count;
      return;
    }
    var cal = Adaptive.calibrationInfo(progress);
    if (!cal.done) {
      if (titleEl) titleEl.textContent = 'Калибровка';
      if (stepEl) stepEl.textContent = 'Калибровка · ' + Math.min(cal.step + 1, cal.total) + ' из ' + cal.total;
    } else {
      if (titleEl) titleEl.textContent = 'Игра';
      if (stepEl) stepEl.textContent = 'Задача Lichess' + (S.current ? ' · ' + S.current.rating : '');
    }
  }

  function showFeedback(kind, title, text) {
    var fb = $('#play-feedback');
    if (!fb) return;
    fb.hidden = false;
    fb.className = 'play-feedback play-feedback--' + (kind || 'success');
    $('[data-feedback-title]').textContent = title;
    $('[data-feedback-text]').textContent = text;
    $('[data-feedback-icon]').innerHTML =
      '<svg class="icon" aria-hidden="true"><use href="#' + (kind === 'fail' ? 'i-close' : 'i-check') + '" /></svg>';
  }

  function startPlay(config) {
    config = config || { mode: 'play' };
    var cfg = config.mode === 'training'
      ? {
          mode: 'training',
          category: config.category || 'all',
          difficulty: config.difficulty || 'auto',
          count: Math.max(1, Math.round(Number(config.count) || 10))
        }
      : { mode: 'play' };

    if (playState) {
      playState.token += 1;
      clearPlayTimers(playState);
    }
    rewards.clear();
    playState = {
      token: 0,
      config: cfg,
      mode: cfg.mode,
      session: null,
      current: null,
      selected: null,
      legalMoves: [],
      marks: [],
      lastMove: null,
      useStart: false,
      phase: 'loading',
      answered: 0,
      correctCount: 0,
      timers: [],
      prefetchPromise: null,
      pendingPromo: null,
      advanceFn: null
    };
    show('play');
    $('#play-feedback').hidden = true;
    $('#play-explain').hidden = !lastMistake;
    $('#play-feedback [data-play-next]').hidden = true;
    clearDelta();
    paintProgressUI();
    loadNextPuzzle();
  }

  async function loadNextPuzzle() {
    var S = playState;
    if (!S) return;
    clearPlayTimers(S);
    var myToken = ++S.token;
    S.phase = 'loading';
    S.selected = null;
    S.legalMoves = [];
    S.marks = [];
    S.lastMove = null;
    S.useStart = false;
    S.pendingPromo = null;
    S.advanceFn = null;
    $('#play-feedback').hidden = true;
    $('#play-feedback [data-play-next]').hidden = true;
    $('#play-explain').hidden = !lastMistake;
    $('[data-play-turn]').textContent = 'Подбираем задачу…';
    updatePlayHeader();
    showLoadingOverlay();

    try {
      var session = null;
      if (S.prefetchPromise) {
        var pending = S.prefetchPromise;
        S.prefetchPromise = null;
        try { session = await pending; } catch (err) { session = null; }
      }
      if (!playState || playState.token !== myToken) return;
      if (!session) session = await pickNextSession(S, myToken);
      if (!playState || playState.token !== myToken) return;
      if (!session) {
        showPlayError('Не удалось подобрать задачу. Попробуй ещё раз.');
        return;
      }
      setupPuzzle(session, myToken);
    } catch (err) {
      if (!playState || playState.token !== myToken) return;
      showPlayError(err && err.message ? err.message : 'Не удалось загрузить задачи.');
    }
  }

  function setupPuzzle(session, myToken) {
    var S = playState;
    if (!S || S.token !== myToken) return;
    S.session = session;
    S.current = session.puzzle;
    S.phase = 'setup';
    S.selected = null;
    S.legalMoves = [];
    S.marks = [];
    S.lastMove = null;
    S.useStart = true;
    setOverlay(null);
    updatePlayHeader();
    $('[data-play-turn]').textContent = 'Ход соперника…';
    renderPlayBoard();

    var delay = prefersReducedMotion() || !progress.settings.animations ? 140 : 480;
    playLater(S, function () {
      S.useStart = false;
      S.phase = 'user';
      S.lastMove = session.setupMove;
      renderPlayBoard();
      $('[data-play-turn]').textContent = 'Ваш ход';
      playSound(session.setup.captured ? 'capture' : 'move');
    }, delay);
  }

  function onPlaySquare(sq) {
    var S = playState;
    if (!S || S.phase !== 'user' || !S.session) return;
    var session = S.session;
    var st = session.state;

    if (S.selected != null) {
      var candidates = S.legalMoves.filter(function (m) { return m.to === sq; });
      if (candidates.length) {
        if (candidates.length > 1 && candidates[0].promo) {
          openPromotion(candidates, session.state.turn);
          return;
        }
        attemptPlayMove(candidates[0]);
        return;
      }
      if (sq === S.selected) {
        S.selected = null;
        S.legalMoves = [];
        renderPlayBoard();
        return;
      }
    }

    var piece = st.board[sq];
    var pieceColor = piece ? (piece === piece.toUpperCase() ? 'w' : 'b') : null;
    if (piece && pieceColor === st.turn) {
      S.selected = sq;
      S.legalMoves = session.movesFrom(sq);
      renderPlayBoard();
    } else {
      S.selected = null;
      S.legalMoves = [];
      renderPlayBoard();
    }
  }

  function openPromotion(candidates, color) {
    var S = playState;
    if (!S) return;
    S.pendingPromo = { candidates: candidates, token: S.token };
    var names = { Q: 'Ферзь', R: 'Ладья', B: 'Слон', N: 'Конь' };
    var src = window.CheezeUI.createBoard.pieceSrc;
    var isBlack = color === 'b';
    var html = '<p class="modal-subtitle">Выбери фигуру для превращения пешки.</p>' +
      '<div class="promo-grid">' + candidates.map(function (m) {
        return '<button type="button" class="promo-option" data-promo-piece="' + m.promo + '">' +
          '<img class="promo-glyph" src="' + src(isBlack ? m.promo.toLowerCase() : m.promo) + '" alt="" draggable="false">' +
          '<span>' + names[m.promo] + '</span></button>';
      }).join('') + '</div>';
    openModal('Превращение пешки', html);
  }

  function choosePromotion(piece) {
    var S = playState;
    if (!S || !S.pendingPromo) return;
    var move = null;
    for (var i = 0; i < S.pendingPromo.candidates.length; i++) {
      if (S.pendingPromo.candidates[i].promo === piece) { move = S.pendingPromo.candidates[i]; break; }
    }
    S.pendingPromo = null;
    closeModal();
    if (move && S.phase === 'user') attemptPlayMove(move);
  }

  function attemptPlayMove(move) {
    var S = playState;
    if (!S || S.phase !== 'user' || !S.session) return;
    var session = S.session;
    var myToken = S.token;
    S.selected = null;
    S.legalMoves = [];
    S.marks = [];

    var res = session.attempt(move);
    if (!res.correct) {
      handleWrongAnswer(move, res, myToken);
      return;
    }

    S.phase = 'reply';
    S.lastMove = { from: res.move.from, to: res.move.to };
    renderPlayBoard();
    playSound(res.move.captured ? 'capture' : 'move');

    if (res.solved) {
      handleSolved(res, myToken);
      return;
    }

    var replyDelay = prefersReducedMotion() || !progress.settings.animations ? 200 : 470;
    playLater(S, function () {
      var rr = session.applyReply();
      if (!rr) return;
      if (rr.reply) {
        S.lastMove = rr.reply.lastMove;
        playSound(rr.reply.captured ? 'capture' : 'move');
      }
      renderPlayBoard();
      if (rr.solved) {
        handleSolved(rr, myToken, true);
        return;
      }
      var nextDelay = prefersReducedMotion() || !progress.settings.animations ? 120 : 320;
      playLater(S, function () {
        S.phase = 'user';
        $('[data-play-turn]').textContent = 'Ваш ход';
        renderPlayBoard();
      }, nextDelay);
    }, replyDelay);
  }

  function prefetchNext(S, myToken) {
    S.prefetchPromise = null;
    if (S.mode === 'training' && S.answered >= S.config.count) return;
    var p;
    try {
      p = pickNextSession(S, myToken);
    } catch (err) {
      return;
    }
    S.prefetchPromise = p.then(
      function (session) { return session; },
      function () { return null; }
    );
  }

  function advancePlayNow() {
    var S = playState;
    if (!S || !S.advanceFn) return;
    var fn = S.advanceFn;
    S.advanceFn = null;
    clearPlayTimers(S);
    fn();
  }

  function handleSolved(res, myToken) {
    var S = playState;
    if (!S) return;
    S.phase = 'solved';
    var puzzle = S.current;
    var rated = S.mode === 'play';
    S.answered += 1;
    S.correctCount += 1;

    var outcome = Adaptive.applyResult(progress, puzzle, true, { rated: rated, mode: S.mode });
    progress = outcome.progress;
    var unlocked = Achievements.forStreak(outcome.streak);
    unlocked.forEach(function (def) {
      progress = ProgressModel.recordMilestone(progress, def.id);
    });
    persist();

    var ev = outcome.ratingEvents;
    var matAfter = Rating.materialFor(progress.rating);
    var streakDef = unlocked.length ? unlocked[unlocked.length - 1] : null;
    var feedbackEl = $('#play-feedback');

    /* Колесо, рейтинг, статистика */
    syncWheels(rated, progress.rating);
    paintProgressUI();
    showDelta(outcome.rating.delta, rated);

    var bits = [];
    if (outcome.calibration.justFinished) bits.push('Калибровка завершена');
    if (rated && outcome.rating.delta > 0) bits.push('+' + outcome.rating.delta + ' рейтинга');
    else if (rated && outcome.rating.delta < 0) bits.push('рейтинг ' + outcome.rating.delta);
    if (outcome.streak >= 2) bits.push('серия ' + outcome.streak);
    if (S.mode === 'training') bits.unshift('Тренировка');
    var solvedText = bits.length ? bits.join(' · ') : 'Задача решена.';
    showFeedback('success', 'Верно!', solvedText);
    $('[data-play-turn]').textContent = 'Верно!';
    $('#play-feedback [data-play-next]').hidden = false;
    playSound('success');

    /* Визуальные награды: приоритет Diamond → новый материал → серия */
    var calm = effectsAreCalm();
    var bigEvent = false;
    var materialUp = rated && ev.materialChanged && ev.delta > 0;
    if (calm) {
      if (materialUp) {
        bigEvent = true;
        rewards.trigger({ effect: 'levelup', title: matAfter.name, note: matAfter.range, material: matAfter }, { calm: true });
      } else if (streakDef) {
        bigEvent = streakDef.at >= 5;
        rewards.trigger(streakDef, { streak: outcome.streak, calm: true, anchor: feedbackEl });
      }
    } else {
      if (rated && ev.diamondUnlocked) {
        bigEvent = true;
        rewards.trigger({ effect: 'diamond', title: 'Diamond', note: '2000+' }, { anchor: feedbackEl });
      } else if (materialUp) {
        bigEvent = true;
        rewards.trigger({ effect: 'levelup', title: matAfter.name, note: matAfter.range, material: matAfter }, { anchor: feedbackEl });
      } else if (streakDef) {
        bigEvent = streakDef.at >= 5;
        rewards.trigger(streakDef, { streak: outcome.streak, anchor: feedbackEl });
      }
    }

    /* Звук: success уже сыграл, добавляем главный акцент */
    if (rated && ev.diamondUnlocked) playSound('diamond');
    else if (materialUp) playSound('levelup');
    else if (streakDef) playSound(streakDef.sound);
    else if (rated && ev.stagesActivated.length) playSound('stage');

    /* Тактильный отклик */
    var haptic = null;
    if (rated && ev.diamondUnlocked) haptic = [16, 30, 16, 30, 44];
    else if (materialUp) haptic = [12, 26, 14];
    else if (streakDef && streakDef.haptic) haptic = streakDef.haptic;
    vibrate(haptic);

    var liveBits = ['Верно.'];
    if (rated) {
      liveBits.push((outcome.rating.delta > 0 ? '+' : '') + outcome.rating.delta + ' рейтинга.');
      if (materialUp) liveBits.push('Новый материал: ' + matAfter.name + '.');
    }
    if (streakDef) liveBits.push('Серия ' + outcome.streak + ' подряд: ' + streakDef.title + '.');
    if (outcome.calibration.justFinished) liveBits.push('Калибровка завершена.');
    announce(liveBits.join(' '));

    /* Автопереход к следующей задаче (можно пропустить кнопкой «Дальше» или пробелом) */
    var trainingDone = S.mode === 'training' && S.answered >= S.config.count;
    var delay = prefersReducedMotion() || !progress.settings.animations ? 750 : 1150;
    if (bigEvent) delay = prefersReducedMotion() ? 1000 : (rated && ev.diamondUnlocked ? 3200 : 2400);

    if (!trainingDone) prefetchNext(S, myToken);
    S.advanceFn = function () {
      if (trainingDone) showTrainingSummary();
      else loadNextPuzzle();
    };
    playLater(S, function () {
      if (S.advanceFn) {
        var fn = S.advanceFn;
        S.advanceFn = null;
        fn();
      }
    }, delay);
    updatePlayHeader();
  }

  function handleWrongAnswer(move, res, myToken) {
    var S = playState;
    if (!S) return;
    S.phase = 'wrong';
    S.selected = null;
    S.legalMoves = [];
    S.marks = [];
    S.answered += 1;

    var puzzle = S.current;
    var rated = S.mode === 'play';
    var chosenSan = res.attempted && res.attempted.san ? res.attempted.san : null;
    var outcome = Adaptive.applyResult(progress, puzzle, false, {
      rated: rated, mode: S.mode, chosen: chosenSan
    });
    progress = outcome.progress;
    persist();

    syncWheels(rated, progress.rating);
    paintProgressUI();
    showDelta(outcome.rating.delta, rated);

    lastMistake = {
      puzzle: puzzle,
      chosenSan: chosenSan,
      expectedSan: res.expected.san,
      solutionLine: S.session.solutionLine(),
      finalState: S.session.finalState,
      orientation: S.session.orientation,
      themes: puzzle.themes,
      puzzleRating: puzzle.rating,
      delta: outcome.rating.delta,
      mode: S.mode,
      description: Themes.describe(puzzle.themes)
    };
    $('#play-explain').hidden = false;

    if (move) S.marks.push({ from: move.from, to: move.to, kind: 'wrong' });
    S.marks.push({ from: res.expected.from, to: res.expected.to, kind: 'good' });
    renderPlayBoard();

    $('[data-play-turn]').textContent = 'Неверно';
    var explainText = 'Верно было: ' + res.expected.san + (chosenSan ? ' · ваш ход ' + chosenSan : '');
    showFeedback('fail', 'Неверно', explainText);
    $('#play-feedback [data-play-next]').hidden = true;
    playSound('fail');
    announce('Неверно. Верный ход: ' + res.expected.san + '.' +
      (rated ? ' Рейтинг ' + (outcome.rating.delta > 0 ? '+' : '') + outcome.rating.delta + '.' : ''));

    var trainingDone = S.mode === 'training' && S.answered >= S.config.count;
    if (!trainingDone) prefetchNext(S, myToken);
    var delay = prefersReducedMotion() || !progress.settings.animations ? 650 : 1050;
    S.advanceFn = function () {
      if (trainingDone) showTrainingSummary();
      else loadNextPuzzle();
    };
    updatePlayHeader();
    playLater(S, function () {
      if (S.advanceFn) {
        var fn = S.advanceFn;
        S.advanceFn = null;
        fn();
      }
    }, delay);
  }

  function showTrainingSummary() {
    var S = playState;
    if (!S) return;
    S.phase = 'done';
    S.advanceFn = null;
    clearPlayTimers(S);
    S.token += 1;
    var total = S.answered;
    var correct = S.correctCount;
    var pct = total ? Math.round((correct / total) * 100) : 0;
    var cat = Themes.categoryById(S.config.category);
    $('[data-play-turn]').textContent = 'Тренировка завершена';
    $('#play-feedback').hidden = true;
    $('#play-feedback [data-play-next]').hidden = true;
    $('#play-explain').hidden = !lastMistake;
    updatePlayHeader();
    setOverlay(
      '<div class="play-summary">' +
        '<div class="eyebrow">Тренировка · ' + escapeHtml(cat.title) + '</div>' +
        '<h3 class="result-title">' + correct + ' из ' + total + ' верно</h3>' +
        '<p class="result-text">Точность ' + pct + '%. Рейтинг в тренировке не изменился, статистика тем учтена.</p>' +
        '<div class="result-actions">' +
          '<button type="button" class="btn btn--primary" data-training-again>Ещё раз</button>' +
          '<button type="button" class="btn btn--ghost" data-action="training">Другая тренировка</button>' +
          '<button type="button" class="btn btn--ghost" data-nav="menu">В меню</button>' +
        '</div>' +
      '</div>'
    );
  }

  /* ======================================================================
     События
     ====================================================================== */

  document.addEventListener('click', function (event) {
    var target = event.target;

    var nav = target.closest('[data-nav]');
    if (nav) {
      var dest = nav.dataset.nav;
      if (anyModalOpen()) closeModal();
      if (dest !== 'play') show(dest);
      return;
    }

    var action = target.closest('[data-action]');
    if (action) {
      var act = action.dataset.action;
      if (act === 'play') startPlay({ mode: 'play' });
      else if (act === 'training') show('training');
      return;
    }

    if (target.closest('[data-close-modal]')) { closeModal(); return; }

    var openBtn = target.closest('[data-open-modal]');
    if (openBtn) {
      if (openBtn.dataset.openModal === 'settings') openSettings();
      else openProfile();
      return;
    }

    var setting = target.closest('[data-setting]');
    if (setting) { toggleSetting(setting); return; }

    var reset = target.closest('[data-reset]');
    if (reset) { handleReset(reset); return; }

    var trainCat = target.closest('[data-train-cat]');
    if (trainCat) { trainingSetup.category = trainCat.dataset.trainCat; renderTraining(); return; }
    var trainDiff = target.closest('[data-train-diff]');
    if (trainDiff) { trainingSetup.difficulty = trainDiff.dataset.trainDiff; renderTraining(); return; }
    var trainCount = target.closest('[data-train-count]');
    if (trainCount) { trainingSetup.count = Number(trainCount.dataset.trainCount) || 10; renderTraining(); return; }

    if (target.closest('[data-training-start]')) {
      startPlay({
        mode: 'training',
        category: trainingSetup.category,
        difficulty: trainingSetup.difficulty,
        count: trainingSetup.count
      });
      return;
    }

    if (target.closest('[data-training-again]')) {
      if (playState) {
        var oldCfg = playState.config;
        startPlay({
          mode: 'training',
          category: oldCfg.category,
          difficulty: oldCfg.difficulty,
          count: oldCfg.count
        });
      } else {
        show('training');
      }
      return;
    }

    if (target.closest('[data-play-retry]')) {
      if (playState) loadNextPuzzle();
      else startPlay({ mode: 'play' });
      return;
    }

    if (target.closest('[data-play-next]')) { advancePlayNow(); return; }

    if (target.closest('#play-explain')) { openExplanation(); return; }

    var promo = target.closest('[data-promo-piece]');
    if (promo) { choosePromotion(promo.dataset.promoPiece); return; }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      if (anyModalOpen()) {
        closeModal();
        event.preventDefault();
      }
      return;
    }

    if (anyModalOpen()) return;

    if (event.key === 'Enter' || event.key === ' ') {
      var active = document.activeElement;
      if (active && /^(BUTTON|A|INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
      if (currentScreen === 'menu') {
        event.preventDefault();
        startPlay({ mode: 'play' });
        return;
      }
      if (currentScreen === 'play' && playState && playState.advanceFn) {
        event.preventDefault();
        advancePlayNow();
      }
    }
  });

  /* ======================================================================
     Старт
     ====================================================================== */

  applySettings();
  persist();
  syncWheels(false, progress.rating);
  paintProgressUI();

  var initial = location.hash.replace('#', '');
  if (initial === 'training') show('training', { hash: false });
  else show('menu', { hash: false });

  // Фоновая проверка репозитория задач, чтобы первая задача загрузилась быстрее.
  setTimeout(function () {
    ensureRepository().then(function (repo) {
      if (repo && repo.kind === 'pack') {
        var base = Adaptive.targetRange(progress);
        return repo.warm({ ratingMin: base.min, ratingMax: base.max });
      }
      return null;
    }).catch(function () { /* ошибка покажется на экране игры */ });
  }, 700);

  // доступ для отладки и будущих платформенных оболочек
  window.cheeze = {
    get progress() { return progress; },
    get repository() { return repositoryPromise; },
    get play() { return playState; },
    get lastMistake() { return lastMistake; },
    core: Core,
    rewards: rewards,
    sound: Sound,
    wheels: wheels,
    startPlay: startPlay,
    stopPlay: stopPlay,
    advancePlayNow: advancePlayNow,
    openExplanation: openExplanation
  };
})();
